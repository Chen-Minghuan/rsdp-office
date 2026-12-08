package com.rsdp.officeproduct.importer.office.product;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.product.LocalProductModels.CatalogItem;
import com.rsdp.officeproduct.importer.service.CatalogSmartSearchService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class LocalCatalogSearchService {
    public static final String PREFIX = "local-";
    private static final Duration TTL = Duration.ofMinutes(30);
    private static final int QUERY_LIMIT = 256;
    private final LocalProductVectorIndex index;
    private final LocalProductEmbeddingClient embeddings;
    private final LocalCatalogReader catalog;
    private final LinkedHashMap<String, Query> queries = new LinkedHashMap<>();

    public CatalogSmartSearchService.Search start(OfficeUser user, String description, MultipartFile reference) {
        var principal = principal(user);
        String text = description == null ? "" : description.strip();
        if (text.length() > 120 || text.isEmpty() == (reference == null)) {
            throw new BusinessException("请选择文字描述或一张参考图，描述最多 120 字");
        }
        boolean hasVectors = index.ready() && catalog.hasIndexedImages(principal.scope(), null);
        String vector = reference == null ? textVector(text, hasVectors) : imageVector(reference, hasVectors);
        String searchId = PREFIX + UUID.randomUUID();
        Instant now = Instant.now();
        synchronized (queries) {
            queries.values().removeIf(query -> !query.expiresAt().isAfter(now));
            queries.put(searchId, new Query(principal, text, vector, now.plus(TTL)));
            if (queries.size() > QUERY_LIMIT) queries.pollFirstEntry();
        }
        return new CatalogSmartSearchService.Search(searchId, vector == null);
    }

    public List<CatalogItem> rank(OfficeUser user, String searchId, String category, String color, boolean eligible) {
        var principal = principal(user);
        Query query;
        synchronized (queries) {
            query = queries.get(searchId);
        }
        if (query == null || !query.principal().equals(principal) || !query.expiresAt().isAfter(Instant.now())) {
            throw new BusinessException(410, "本地商品搜款已失效，请重新提交描述或参考图");
        }
        if (!eligible) return List.of();
        if (query.vector() == null) return catalog.rows(principal.scope(), query.text(), category, color, 0, 60);
        return catalog.rankImages(principal.scope(), query.text(), query.vector(), category, color);
    }

    public CandidateScores scoreEligibleStyles(OfficeUser user, List<String> references, String text, MultipartFile reference) {
        if (references.isEmpty()) return new CandidateScores(List.of(), false);
        String workspace = principal(user).scope().workspaceId();
        if (workspace == null || workspace.isBlank()) throw new AccessDeniedException("款式推荐需要登录所属工作区");
        var ids = references.stream().filter(LocalProductReference::isLocal).map(LocalProductReference::productId).toList();
        if (ids.isEmpty()) return new CandidateScores(List.of(), false);
        boolean hasVectors = index.ready() && catalog.hasIndexedImages(workspace, ids);
        String vector = null;
        boolean unavailable = !index.ready();
        if (hasVectors) {
            try {
                vector = reference == null ? embeddings.text(text) : imageVector(reference, true);
            } catch (BusinessException error) {
                unavailable = true;
            }
        }
        var hits = vector == null && text.isBlank() ? List.<CatalogSmartSearchService.Hit>of()
            : catalog.scoreCandidates(workspace, ids, text, vector);
        return new CandidateScores(hits, unavailable);
    }

    public record CandidateScores(List<CatalogSmartSearchService.Hit> hits, boolean unavailable) {}

    private String textVector(String text, boolean hasVectors) {
        if (!hasVectors) return null;
        try {
            return embeddings.text(text);
        } catch (BusinessException error) {
            return null;
        }
    }

    private String imageVector(MultipartFile reference, boolean hasVectors) {
        if (!index.ready()) throw new BusinessException("本地商品参考图搜索暂不可用，可使用描述或名称搜索");
        if (!hasVectors) throw new BusinessException("当前工作区还没有可搜索的商品图片，请保存商品图片并等待索引完成");
        if (reference.isEmpty() || reference.getSize() > LocalProductEmbeddingClient.MAX_REFERENCE_BYTES) {
            throw new BusinessException("参考图须有效且不超过 10 MB");
        }
        try {
            return embeddings.image(reference.getBytes());
        } catch (IOException error) {
            throw new BusinessException("参考图读取失败，请重新选择");
        }
    }

    private Principal principal(OfficeUser user) {
        var scope = LocalCatalogReader.Scope.forUser(user);
        if (user == null || user.getUserId() == null || !scope.canRead()) {
            throw new AccessDeniedException("本地商品搜索需要登录所属工作区");
        }
        return new Principal(user.getUserId(), scope);
    }

    private record Query(Principal principal, String text, String vector, Instant expiresAt) {}
    private record Principal(String user, LocalCatalogReader.Scope scope) {}
}

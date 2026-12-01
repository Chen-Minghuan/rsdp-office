package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.dto.response.ProductListItemDto;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class CatalogSmartSearchService {
    private static final int MAX_IMAGE_BYTES = 10 * 1024 * 1024;
    private static final int RANK_BATCH = 500;
    private static final int MAX_VISUAL_MATCHES = 60;
    private final RsdpClient rsdp;

    public Search start(OfficeUser user, String description, MultipartFile image) {
        String text = description == null ? "" : description.strip();
        if (text.length() > 120 || text.isEmpty() == (image == null)) {
            throw new BusinessException("请选择文字描述或一张参考图，描述最多 120 字");
        }
        var form = new LinkedMultiValueMap<String, Object>();
        form.add("scope", scope(user));
        if (image == null) {
            form.add("description", text);
        } else {
            form.add("image", imagePart(image));
        }
        JsonNode data = rsdp.postCatalogSearch("queries", MediaType.MULTIPART_FORM_DATA, form);
        String id = data.path("searchId").asText();
        try {
            if (!UUID.fromString(id).toString().equals(id)) throw new IllegalArgumentException();
        } catch (IllegalArgumentException error) {
            throw new BusinessException("主库智能搜索返回异常，请重试");
        }
        return new Search(id, data.path("keywordOnly").asBoolean());
    }

    /** Preserves exact field matches and applies the semantic limit after Office filters. */
    public List<ProductListItemDto> rank(OfficeUser user, String searchId, List<ProductListItemDto> candidates) {
        Map<String, ProductListItemDto> byId = new LinkedHashMap<>();
        for (var row : candidates) byId.put(row.getRspuId(), row);
        List<Hit> all = scoreCandidates(user, searchId, List.copyOf(byId.keySet()));
        long fields = all.stream().filter(hit -> hit.lexicalRank() > 0).count();
        return all.stream().limit(fields + MAX_VISUAL_MATCHES).map(hit -> byId.get(hit.rspuId())).toList();
    }

    /** Scores eligible styles without imposing the product search page's result limit. */
    public List<Hit> scoreCandidates(OfficeUser user, String searchId, List<String> ids) {
        List<Hit> all = new ArrayList<>();
        String scope = scope(user);
        for (int offset = 0; offset < Math.max(ids.size(), 1); offset += RANK_BATCH) {
            var batch = ids.subList(offset, Math.min(ids.size(), offset + RANK_BATCH));
            var data = rsdp.postCatalogSearch("rank", MediaType.APPLICATION_JSON,
                Map.of("scope", scope, "searchId", searchId, "candidateIds", batch));
            if (!data.isArray()) throw new BusinessException("主库智能搜索返回异常，请重试");
            var requestedIds = new HashSet<>(batch);
            for (JsonNode hit : data) {
                String id = hit.path("rspuId").asText();
                int rank = hit.path("lexicalRank").asInt();
                Double distance = hit.path("distance").isNumber() ? hit.path("distance").doubleValue() : null;
                if (requestedIds.remove(id) && (rank > 0 || distance != null && Double.isFinite(distance))) {
                    all.add(new Hit(id, rank, distance));
                }
            }
        }
        all.sort(Comparator.comparingInt(Hit::lexicalRank).reversed()
            .thenComparing(Hit::distance, Comparator.nullsLast(Comparator.naturalOrder()))
            .thenComparing(Hit::rspuId));
        return all;
    }

    private HttpEntity<ByteArrayResource> imagePart(MultipartFile image) {
        if (image.isEmpty() || image.getSize() < 12 || image.getSize() > MAX_IMAGE_BYTES) {
            throw new BusinessException("参考图必须有效且不超过 10 MB");
        }
        byte[] bytes;
        try {
            bytes = image.getBytes();
        } catch (IOException error) {
            throw new BusinessException("参考图读取失败，请重新选择");
        }
        String extension = imageExtension(bytes);
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType("image/" + extension));
        return new HttpEntity<>(new ByteArrayResource(bytes) {
            @Override public String getFilename() {
                return "reference." + extension;
            }
        }, headers);
    }

    private String imageExtension(byte[] bytes) {
        if (bytes.length < 12 || bytes.length > MAX_IMAGE_BYTES) {
            throw new BusinessException("参考图必须有效且不超过 10 MB");
        }
        String header = HexFormat.of().formatHex(bytes, 0, 12);
        if (header.startsWith("ffd8ff")) return "jpeg";
        if (header.startsWith("89504e470d0a1a0a")) return "png";
        if (header.startsWith("52494646") && header.endsWith("57454250")) return "webp";
        throw new BusinessException("参考图格式须为 JPG、PNG 或 WebP");
    }

    private String scope(OfficeUser user) {
        String principal = user == null ? "local-dev" : user.getUserId() + "\n" + Objects.toString(user.getWorkspaceId(), "");
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(principal.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    public record Search(String searchId, boolean keywordOnly) {}
    public record Hit(String rspuId, int lexicalRank, Double distance) {}
}

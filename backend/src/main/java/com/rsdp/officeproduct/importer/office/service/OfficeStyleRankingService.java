package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.dto.ModuleRecommendationDto;
import com.rsdp.officeproduct.importer.office.dto.ModuleStyleRecommendationRequest.SeatStyle;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import com.rsdp.officeproduct.importer.office.product.LocalCatalogSearchService;
import com.rsdp.officeproduct.importer.office.product.LocalProductReference;
import com.rsdp.officeproduct.importer.service.CatalogSmartSearchService;
import com.rsdp.officeproduct.importer.service.CatalogSmartSearchService.Hit;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.dao.DataAccessException;
import org.springframework.web.multipart.MultipartFile;

import java.util.Comparator;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.stream.Stream;

@Slf4j
@Service
@RequiredArgsConstructor
public class OfficeStyleRankingService {

    private static final int RANK_OFFSET = 10;
    private static final Comparator<Hit> HIT_ORDER = Comparator.comparingInt(Hit::lexicalRank).reversed()
        .thenComparing(Hit::distance, Comparator.nullsLast(Comparator.naturalOrder()));
    private final CatalogSmartSearchService search;
    private final LocalCatalogSearchService localSearch;
    private final CurrentUserService users;

    /** Ranks the already eligible variants while retaining the rule order for tied or unscored entries. */
    public void rank(ModuleRecommendationDto result, SeatStyle seatStyle, String description, MultipartFile image) {
        List<ModuleRecommendationDto.Candidate> candidates = result.getCandidates();
        List<String> ids = candidates.stream().map(OfficeStyleRankingService::styleId).filter(Objects::nonNull)
            .distinct().toList();
        if (ids.isEmpty()) return;

        String cardLabel = seatStyle == null ? "" : label(seatStyle);
        boolean preferenceMatched = false;
        if (seatStyle != null) {
            for (var candidate : candidates) {
                if (matchesSeat(candidate.getProduct(), seatStyle)) {
                    candidate.setPreferenceMatch(cardLabel);
                    preferenceMatched = true;
                }
            }
        }
        String text = Stream.of(cardLabel, description).filter(s -> !s.isBlank()).reduce((a, b) -> a + "，" + b).orElse("");
        Map<String, Double> scores = new HashMap<>();
        var user = users.currentUser();
        var localIds = ids.stream().filter(LocalProductReference::isLocal).toList();
        var sharedIds = ids.stream().filter(id -> !LocalProductReference.isLocal(id)).toList();
        SourceRank textRank;
        SourceRank imageRank;
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var textHits = scoreSignal(executor, user, sharedIds, localIds, text, null);
            var imageHits = scoreSignal(executor, user, sharedIds, localIds, "", image);
            textRank = addScores(textHits.join(), scores);
            imageRank = addScores(imageHits.join(), scores);
        }
        boolean applied = preferenceMatched || !scores.isEmpty();
        if (applied) {
            result.setCandidates(candidates.stream()
                .sorted(Comparator.<ModuleRecommendationDto.Candidate, Boolean>comparing(
                        candidate -> candidate.getPreferenceMatch() != null).reversed()
                    .thenComparing(Comparator.comparingDouble((ModuleRecommendationDto.Candidate candidate) ->
                        scores.getOrDefault(styleId(candidate), 0.0)).reversed()))
                .toList());
        }
        result.setStyleRanking(new ModuleRecommendationDto.StyleRanking(applied, preferenceMatched,
            textRank.scored(), imageRank.scored(), textRank.unavailable(), imageRank.unavailable()));
    }

    private CompletableFuture<ModelHits> scoreSignal(Executor executor, OfficeUser user, List<String> sharedIds,
                                                     List<String> localIds, String text, MultipartFile image) {
        if (text.isBlank() && image == null) return CompletableFuture.completedFuture(ModelHits.empty());
        var shared = sharedIds.isEmpty() ? CompletableFuture.completedFuture(ModelHits.empty())
            : CompletableFuture.supplyAsync(() -> sharedHits(user, sharedIds, text, image), executor);
        var local = localIds.isEmpty() ? CompletableFuture.completedFuture(ModelHits.empty())
            : CompletableFuture.supplyAsync(() -> localHits(user, localIds, text, image), executor);
        return shared.thenCombine(local, (publicResult, localResult) -> {
            var hits = new ArrayList<>(publicResult.hits());
            hits.addAll(localResult.hits());
            hits.sort(HIT_ORDER);
            return new ModelHits(hits, publicResult.unavailable() || localResult.unavailable());
        });
    }

    private ModelHits sharedHits(OfficeUser user, List<String> ids, String text, MultipartFile image) {
        try {
            var query = search.start(user, text, image);
            return new ModelHits(search.scoreCandidates(user, query.searchId(), ids), query.keywordOnly());
        } catch (BusinessException | AccessDeniedException error) {
            log.info("RSDP 款式相似度暂不可用，来源={}", image == null ? "text" : "image");
            return new ModelHits(List.of(), true);
        }
    }

    private ModelHits localHits(OfficeUser user, List<String> ids, String text, MultipartFile image) {
        try {
            var result = localSearch.scoreEligibleStyles(user, ids, text, image);
            return new ModelHits(result.hits(), result.unavailable());
        } catch (BusinessException | AccessDeniedException | DataAccessException error) {
            log.info("Office 本地款式相似度暂不可用，来源={}", image == null ? "text" : "image");
            return new ModelHits(List.of(), true);
        }
    }

    private SourceRank addScores(ModelHits result, Map<String, Double> scores) {
        // Compare both catalogs within each modality, then fuse global ranks across modalities.
        List<Hit> hits = result.hits();
        int rank = 0;
        for (int index = 0; index < hits.size(); index++) {
            var hit = hits.get(index);
            if (index == 0 || HIT_ORDER.compare(hit, hits.get(index - 1)) != 0) rank = index + 1;
            scores.merge(hit.rspuId(), 1.0 / (RANK_OFFSET + rank), Double::sum);
        }
        return new SourceRank(hits.stream().anyMatch(hit -> hit.distance() != null), result.unavailable());
    }

    private static String styleId(ModuleRecommendationDto.Candidate candidate) {
        return candidate.getProduct().getRspuId();
    }

    private String label(SeatStyle style) {
        return switch (style) {
            case MESH_BACK -> "网背座椅";
            case MOLDED_SHELL -> "塑壳座椅";
            case UPHOLSTERED -> "软包座椅";
        };
    }

    private boolean matchesSeat(OfficeProductDto product, SeatStyle seatStyle) {
        List<String> terms = switch (seatStyle) {
            case MESH_BACK -> List.of("网背", "网布靠背", "网面靠背", "mesh back");
            case MOLDED_SHELL -> List.of("塑壳", "塑胶壳", "塑料壳", "pp壳", "plastic shell");
            case UPHOLSTERED -> List.of("软包", "布艺坐垫", "皮面坐垫", "upholstered");
        };
        String localMaterial = LocalProductReference.isLocal(product.getRspuId()) ? product.getDesc() : null;
        return Stream.concat(Stream.of(product.getName(), product.getVariantName(), localMaterial),
                product.getCategoryPath() == null ? Stream.empty() : product.getCategoryPath().stream())
            .filter(Objects::nonNull).map(value -> value.toLowerCase(Locale.ROOT))
            .anyMatch(value -> terms.stream().anyMatch(value::contains));
    }

    private record SourceRank(boolean scored, boolean unavailable) {}

    private record ModelHits(List<Hit> hits, boolean unavailable) {
        private static ModelHits empty() { return new ModelHits(List.of(), false); }
    }
}

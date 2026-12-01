package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.ModuleRecommendationDto;
import com.rsdp.officeproduct.importer.office.dto.ModuleStyleRecommendationRequest.SeatStyle;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import com.rsdp.officeproduct.importer.office.product.LocalCatalogSearchService;
import com.rsdp.officeproduct.importer.office.product.LocalProductReference;
import com.rsdp.officeproduct.importer.service.CatalogSmartSearchService;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class OfficeStyleRankingServiceTest {
    private final CatalogSmartSearchService search = mock(CatalogSmartSearchService.class);
    private final LocalCatalogSearchService local = mock(LocalCatalogSearchService.class);
    private final OfficeStyleRankingService ranking = new OfficeStyleRankingService(search, local, mock(CurrentUserService.class));

    @Test
    void combinesBothSignalsAndKeepsEveryEligibleVariant() {
        var image = new MockMultipartFile("image", "chair.png", "image/png", new byte[]{1});
        var mesh = sku("A", "A1", "网背访客椅");
        var shell = sku("B", "B1", "塑壳会议椅");
        var shellVariant = sku("B", "B2", "塑壳会议椅");
        var shellAlt = sku("C", "C1", "塑胶壳座椅");
        var noVector = sku("D", "D1", "洽谈椅");
        var result = new ModuleRecommendationDto();
        result.setCandidates(List.of(mesh, shell, shellVariant, shellAlt, noVector));
        var ids = List.of("A", "B", "C", "D");
        when(search.start(null, "塑壳座椅，圆润靠背", null)).thenReturn(new CatalogSmartSearchService.Search("text", false));
        when(search.start(null, "", image)).thenReturn(new CatalogSmartSearchService.Search("photo", false));
        when(search.scoreCandidates(null, "text", ids)).thenReturn(List.of(hit("A", .1), hit("B", .2), hit("C", .3)));
        when(search.scoreCandidates(null, "photo", ids)).thenReturn(List.of(hit("B", .1), hit("C", .2), hit("A", .3)));

        ranking.rank(result, SeatStyle.MOLDED_SHELL, "圆润靠背", image);

        assertThat(result.getCandidates()).containsExactly(shell, shellVariant, shellAlt, mesh, noVector);
        assertThat(shell.getPreferenceMatch()).isEqualTo("塑壳座椅");
        assertThat(mesh.getPreferenceMatch()).isNull();
        assertThat(result.getStyleRanking().imageRanked()).isTrue();
        assertThat(result.getStyleRanking().textRanked()).isTrue();
    }

    @Test
    void ordersLocalAndSharedInOneDomainPerSignalAndNeverSendsLocalIdsToRsdp() {
        String localId = LocalProductReference.reference("P1");
        var localSku = sku(localId, "LOCAL-SKU", "本地软包椅");
        var first = sku("R1", "RSKU1", "会议椅");
        var second = sku("R2", "RSKU2", "访客椅");
        var data = new ModuleRecommendationDto();
        data.setCandidates(List.of(first, second, localSku));
        var image = new MockMultipartFile("image", "reference.png", "image/png", new byte[]{1});
        when(search.start(null, "浅木椅", null)).thenReturn(new CatalogSmartSearchService.Search("T", false));
        when(search.start(null, "", image)).thenReturn(new CatalogSmartSearchService.Search("I", false));
        when(search.scoreCandidates(null, "T", List.of("R1", "R2"))).thenReturn(List.of(hit("R1", .2), hit("R2", .4)));
        when(search.scoreCandidates(null, "I", List.of("R1", "R2"))).thenReturn(List.of(hit("R1", .2), hit("R2", .4)));
        when(local.scoreEligibleStyles(null, List.of(localId), "浅木椅", null))
            .thenReturn(new LocalCatalogSearchService.CandidateScores(List.of(hit(localId, .3)), false));
        when(local.scoreEligibleStyles(null, List.of(localId), "", image))
            .thenReturn(new LocalCatalogSearchService.CandidateScores(List.of(hit(localId, .1)), false));

        ranking.rank(data, null, "浅木椅", image);

        assertThat(data.getCandidates()).containsExactly(first, localSku, second);
        verify(search).scoreCandidates(null, "T", List.of("R1", "R2"));
        verify(local).scoreEligibleStyles(null, List.of(localId), "", image);
    }

    @Test
    void unavailableModelKeepsRuleOrderAndReportsTheMissingSignal() {
        var result = new ModuleRecommendationDto();
        var first = sku("A", "A1", "会议桌一");
        var second = sku("B", "B1", "会议桌二");
        result.setCandidates(List.of(first, second));
        when(search.start(isNull(), eq("浅木"), isNull())).thenThrow(new BusinessException("timeout"));

        ranking.rank(result, null, "浅木", null);

        assertThat(result.getCandidates()).containsExactly(first, second);
        assertThat(result.getStyleRanking().applied()).isFalse();
        assertThat(result.getStyleRanking().textUnavailable()).isTrue();
    }

    @Test
    void noCandidatesMakesNoModelCalls() {
        var result = new ModuleRecommendationDto();
        result.setCandidates(List.of());
        ranking.rank(result, null, "浅木", null);
        verifyNoInteractions(search);
    }

    private ModuleRecommendationDto.Candidate sku(String styleId, String variantId, String name) {
        var product = new OfficeProductDto();
        product.setRspuId(styleId);
        product.setId(variantId);
        product.setName(name);
        var candidate = new ModuleRecommendationDto.Candidate();
        candidate.setProduct(product);
        return candidate;
    }

    private CatalogSmartSearchService.Hit hit(String id, double distance) {
        return new CatalogSmartSearchService.Hit(id, 0, distance);
    }
}

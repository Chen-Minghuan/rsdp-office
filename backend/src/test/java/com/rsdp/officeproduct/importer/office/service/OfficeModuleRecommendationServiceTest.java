package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.*;
import com.rsdp.officeproduct.importer.office.entity.OfficeCart;
import com.rsdp.officeproduct.importer.office.mapper.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import java.math.BigDecimal;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class OfficeModuleRecommendationServiceTest {
    private final ObjectMapper json = new ObjectMapper().findAndRegisterModules();
    private OfficeService office;
    private OfficeCartMapper carts;
    private OfficeStyleRankingService styles;
    private OfficeModuleRecommendationService service;
    private CanvasDto canvas;
    @BeforeEach void setup() throws Exception {
        office = mock(OfficeService.class); carts = mock(OfficeCartMapper.class);
        styles = mock(OfficeStyleRankingService.class);
        service = new OfficeModuleRecommendationService(office, mock(OfficeWorkspaceLockMapper.class), carts, json, styles,
            mock(org.springframework.context.ApplicationEventPublisher.class));
        canvas = new CanvasDto(); canvas.setRevision(7); canvas.setMode("design"); canvas.setDesignZoneId("Z"); canvas.setFiles(List.of());
        canvas.setObjects(json.readValue("""
            [{"id":"Z","kind":"zone","reviewUnit":"mm","name":"办公区","polygon":[[0,0],[6000,0],[6000,4000],[0,4000]],
              "reviewConfirmation":{"status":"CONFIRMED"}},
             {"id":"A","kind":"furniture","zoneId":"Z","w":1200,"h":600,"x":300,"y":300,"rotation":0,"furnitureTemplateId":"desk-straight","layoutConfirmed":true},
             {"id":"B","kind":"furniture","zoneId":"Z","w":1200,"h":600,"x":2000,"y":300,"rotation":90,"furnitureTemplateId":"desk-straight","layoutConfirmed":true},
             {"id":"OTHER","kind":"furniture","zoneId":"OTHER-ZONE","w":1200,"h":600,"productId":"KEEP","layoutConfirmed":true}]
            """, new com.fasterxml.jackson.core.type.TypeReference<List<Object>>() {}));
        when(office.getCanvas("P")).thenReturn(canvas);
        when(office.listOfficeProducts()).thenReturn(List.of(sku("FIT", "1200", "600"), sku("SMALL", "700", "300"), sku("TOO-WIDE", "1200.01", "600"), new OfficeProductDto()));
    }
    private OfficeProductDto sku(String id, String width, String depth) {
        var p = new OfficeProductDto(); p.setId(id); p.setVariantId(id); p.setRspuId("MASTER"); p.setName("办公桌"); p.setWidthMm(new BigDecimal(width)); p.setDepthMm(new BigDecimal(depth)); p.setPrice(BigDecimal.TEN); return p;
    }
    private ModuleRecommendationRequest request() {
        var request = new ModuleRecommendationRequest(); request.setZoneId("Z"); request.setModuleId("A"); request.setCanvasRevision(7); request.setRspuId("MASTER"); request.setProductId("FIT"); return request;
    }
    @Test void formalSelectionIndependentlyRequiresConfirmedReviewAndLayout() {
        canvas.setProjectId("P");
        canvas.setSchemeToken("CURRENT");
        ((Map<String, Object>) canvas.getObjects().getFirst()).put("reviewConfirmation", Map.of("status", "STALE"));
        var item = new OfficeProductBundleDtos.Item("MASTER", "FIT", 1);
        var apply = new OfficeProductBundleDtos.Apply("Z", 7, "CURRENT", false, List.of(item));
        var reviewError = assertThrows(BusinessException.class, () -> service.select("P", request()));
        assertTrue(reviewError.getMessage().contains("尚未完成复核确认"));
        assertThrows(BusinessException.class, () -> service.applyRoomProducts("P", apply));
        verify(office, never()).saveCanvas(any());
        verify(office, never()).replaceSchemeCanvas(any());

        ((Map<String, Object>) canvas.getObjects().getFirst()).put("reviewConfirmation", Map.of("status", "CONFIRMED"));
        ((Map<String, Object>) canvas.getObjects().get(1)).put("layoutConfirmed", false);
        var layoutError = assertThrows(BusinessException.class, () -> service.select("P", request()));
        assertTrue(layoutError.getMessage().contains("全部排版"));
        assertThrows(BusinessException.class, () -> service.applyRoomProducts("P", apply));
        verify(office, never()).saveCanvas(any());
        verify(office, never()).replaceSchemeCanvas(any());
    }

    @Test void returnsRealSkuMatchesInFitOrderAndReportsMissingDimensions() {
        var result = service.recommend("P", request());
        assertEquals(List.of("FIT", "SMALL"), result.getCandidates().stream().map(item -> item.getProduct().getId()).toList());
        assertEquals(4, result.getEligibleVariantCount());
        assertEquals(1, result.getMissingDimensions()); assertEquals(2, result.getSameModuleCount());
        verifyNoInteractions(carts);
    }

    @Test void styleRankingStartsAfterCurrentCatalogAndLayoutGates() {
        var fit = sku("FIT", "1200", "600");
        var chair = sku("CHAIR", "500", "500");
        chair.setName("访客椅");
        var local = sku("OFFICE-LOCAL-L1", "1050", "580"); local.setRspuId("OFFICE-LOCAL-P1");
        var tooWideLocal = sku("OFFICE-LOCAL-L2", "1200.01", "580"); tooWideLocal.setRspuId("OFFICE-LOCAL-P1");
        when(office.refreshOfficeProducts()).thenReturn(List.of(chair, fit, local, tooWideLocal, sku("WIDE", "1300", "600")));
        var layout = request();
        layout.setAllowRotation(false);
        canvas.setSchemeToken("ACTIVE-A");
        var input = new ModuleStyleRecommendationRequest(layout, null, "浅木色");

        assertThrows(BusinessException.class, () -> service.recommendStyles("P", input, null));
        verify(office, never()).refreshOfficeProducts();
        verifyNoInteractions(styles);

        layout.setSchemeToken("ACTIVE-A");
        var result = service.recommendStyles("P", input, null);
        assertEquals(List.of("FIT", "OFFICE-LOCAL-L1"), result.getCandidates().stream().map(c -> c.getProduct().getId()).toList());
        verify(styles).rank(result, null, "浅木色", null);
        verifyNoInteractions(carts);
    }

    @Test void localSelectionStoresNamespacedSkuAndRejectsUnavailableVariants() {
        var candidate = sku("OFFICE-LOCAL-L1", "1150", "600");
        candidate.setRspuId("OFFICE-LOCAL-P1");
        candidate.setVariantId("L1");
        var input = request(); input.setRspuId(null); input.setProductId(candidate.getId());
        when(office.listOfficeProducts()).thenReturn(List.of(candidate));
        assertThrows(BusinessException.class, () -> service.select("P", input));
        verifyNoInteractions(carts);
        when(office.currentLocalProductVariant(candidate.getId())).thenReturn(candidate);
        candidate.setPrice(null);
        when(office.saveCanvas(any())).thenAnswer(call -> {
            SaveCanvasRequest save = call.getArgument(0);
            var next = new CanvasDto(); next.setObjects(save.getObjects()); return next;
        });
        var selection = service.select("P", input);
        var snapshot = json.valueToTree(selection.getCanvas().getObjects()).get(1).path("productSelection").path("product");
        assertEquals("OFFICE-LOCAL-L1", selection.getCartItems().getFirst().getProductId());
        assertEquals("OFFICE-LOCAL-P1", snapshot.path("rspuId").asText());
        assertEquals("L1", snapshot.path("variantId").asText());
    }

    @Test void discardsStyleResponseIfTheLayoutChangesDuringRanking() {
        var input = new ModuleStyleRecommendationRequest(request(), null, "浅木色");
        when(office.refreshOfficeProducts()).thenReturn(List.of(sku("FIT", "1200", "600")));
        doAnswer(call -> { canvas.setRevision(8); return null; }).when(styles).rank(any(), isNull(), eq("浅木色"), isNull());

        assertThrows(BusinessException.class, () -> service.recommendStyles("P", input, null));
        verifyNoInteractions(carts);
    }

    @Test void recommendsAndBindsLocalProductsWithoutAReferencePrice() {
        var local = sku("OFFICE-LOCAL-V", "1200", "600");
        local.setRspuId("OFFICE-LOCAL-P");
        local.setName("MODEL-A");
        local.setCategoryPath(List.of("DK"));
        local.setPrice(BigDecimal.ZERO);
        var wrongCategory = sku("OFFICE-LOCAL-CHAIR", "1200", "600");
        wrongCategory.setRspuId("OFFICE-LOCAL-P2");
        wrongCategory.setCategoryPath(List.of("FS"));
        var oversize = sku("OFFICE-LOCAL-OVERSIZE", "1300", "600");
        when(office.listOfficeProducts()).thenReturn(List.of(local, wrongCategory, oversize));
        var request = request();
        request.setProductId(local.getId());
        request.setRspuId(local.getRspuId());
        assertEquals(List.of(local), service.recommend("P", request).getCandidates().stream().map(item -> item.getProduct()).toList());

        when(office.currentLocalProductVariant(local.getId())).thenReturn(local);
        var response = service.select("P", request);
        assertEquals(local.getId(), response.getCartItems().getFirst().getProductId());
        assertEquals(BigDecimal.ZERO, response.getMatch().getProduct().getPrice());
        verify(office, times(1)).listOfficeProducts();
        verify(office, never()).currentProductVariant(anyString(), anyString());
        verify(carts).insert(any(OfficeCart.class));

        local.setWidthMm(BigDecimal.valueOf(1300));
        assertThrows(BusinessException.class, () -> service.select("P", request));
        verify(carts, times(1)).insert(any(OfficeCart.class));
    }

    @Test void staffDeskNamesInBroadOfficeCategoryStillRequireAFittingVariant() {
        var single = sku("OFFICE-LOCAL-SINGLE", "1200", "600");
        var doubleDesk = sku("OFFICE-LOCAL-DOUBLE", "1200", "1200");
        var chair = sku("OFFICE-LOCAL-CHAIR", "1200", "600");
        single.setName("1.2米单人位员工台左");
        doubleDesk.setName("1.2米双人位职员台");
        chair.setName("职员椅");
        for (var item : List.of(single, doubleDesk, chair)) {
            item.setRspuId(item.getId() + "-MASTER");
            item.setCategoryPath(List.of("OF"));
        }
        when(office.listOfficeProducts()).thenReturn(List.of(doubleDesk, chair, single));
        assertEquals(List.of(single), service.recommend("P", request()).getCandidates().stream()
            .map(candidate -> candidate.getProduct()).toList());
    }

    @Test void fourDeskModuleMatchesFourPersonStaffTaiOnly() {
        var module = (Map<String,Object>) canvas.getObjects().get(1);
        module.put("furnitureTemplateId", "desk-four-open");
        module.put("w", 2800);
        module.put("h", 1200);
        ((Map<String,Object>) canvas.getObjects().get(2)).put("x", 4000);
        var four = sku("FOUR", "2800", "1200");
        four.setName("2.8米四人位职员台");
        four.setCategoryPath(List.of("办公家具"));
        var meeting = sku("MEET", "2800", "1200");
        meeting.setName("2.8米会议桌");
        meeting.setCategoryPath(List.of("办公家具"));
        var two = sku("TWO", "1400", "1200");
        two.setName("1.4米双人位职员台");
        two.setCategoryPath(List.of("办公家具"));
        when(office.listOfficeProducts()).thenReturn(List.of(meeting, two, four));
        assertEquals(List.of("FOUR"), service.recommend("P", request()).getCandidates().stream()
            .map(candidate -> candidate.getProduct().getId()).toList());
    }

    @Test void pairDeskModuleMatchesDoubleStaffTaiOnly() {
        var module = (Map<String,Object>) canvas.getObjects().get(1);
        module.put("furnitureTemplateId", "desk-pair");
        module.put("w", 1200);
        module.put("h", 1200);
        ((Map<String,Object>) canvas.getObjects().get(2)).put("x", 4000);
        var doubleDesk = sku("DOUBLE", "1200", "1200");
        doubleDesk.setName("1.2米双人位职员台");
        doubleDesk.setCategoryPath(List.of("办公家具"));
        var meeting = sku("MEET", "1200", "1200");
        meeting.setName("1.2米会议桌");
        meeting.setCategoryPath(List.of("办公家具"));
        when(office.listOfficeProducts()).thenReturn(List.of(meeting, doubleDesk));
        assertEquals(List.of("DOUBLE"), service.recommend("P", request()).getCandidates().stream()
            .map(candidate -> candidate.getProduct().getId()).toList());
    }

    @Test void lPairDeskModuleRecognizesOfficeDeskCategoryAndMatchesSize() {
        var module = (Map<String,Object>) canvas.getObjects().get(1);
        module.put("furnitureTemplateId", "desk-l-pair-desk-only");
        module.put("w", 1400);
        module.put("h", 2800);
        ((Map<String,Object>) canvas.getObjects().get(2)).put("x", 4000);
        var lPair = sku("LPAIR", "1400", "2800");
        lPair.setName("1.4米职员台");
        lPair.setCategoryPath(List.of("办公家具"));
        when(office.listOfficeProducts()).thenReturn(List.of(lPair));
        var result = service.recommend("P", request());
        assertEquals("办公桌", result.getTargetCategory());
        assertEquals(List.of("LPAIR"), result.getCandidates().stream()
            .map(candidate -> candidate.getProduct().getId()).toList());
    }

    @Test void arcLDeskSharesLDeskSelectionModuleAndCategory() {
        var arc = (Map<String,Object>) canvas.getObjects().get(1);
        arc.put("furnitureTemplateId", "desk-screen-l");
        arc.put("w", 1400);
        arc.put("h", 1400);
        var l = (Map<String,Object>) canvas.getObjects().get(2);
        l.put("furnitureTemplateId", "desk-l");
        l.put("w", 1400);
        l.put("h", 1400);
        l.put("x", 3000);
        l.put("rotation", 0);
        var result = service.recommend("P", request());
        assertEquals(2, result.getSameModuleCount());
        assertEquals("办公桌", result.getTargetCategory());
        assertEquals("desk-l", OfficeFurnitureRelevance.selectionTemplateId("desk-screen-l"));
        assertEquals("desk-l-desk-only", OfficeFurnitureRelevance.selectionTemplateId("desk-screen-l-desk-only"));
    }

    @Test void executiveModuleRecognizesFittingExecutiveTaiInBroadOfficeCategory() {
        var module = (Map<String,Object>) canvas.getObjects().get(1);
        module.put("furnitureTemplateId", "desk-executive");
        module.put("y", 2000);
        module.put("w", 2600);
        module.put("h", 1600);
        var fit = sku("E26", "2600", "1600");
        fit.setName("2.6米高管台右");
        var wide = sku("E28", "2800", "1600");
        wide.setName("2.8米高管台");
        var chair = sku("C1", "600", "600");
        chair.setName("高管椅");
        for (var item : List.of(fit, wide, chair)) item.setCategoryPath(List.of("办公家具"));
        when(office.listOfficeProducts()).thenReturn(List.of(wide, chair, fit));

        assertEquals(List.of(fit), service.recommend("P", request()).getCandidates().stream()
            .map(candidate -> candidate.getProduct()).toList());
    }

    @Test void ranksCoffeeTablesBeforeSimilarFurnitureAndTagsAndRejectsIncompatibleFurniture() {
        var module = (Map<String,Object>) canvas.getObjects().get(1);
        module.put("furnitureTemplateId", "UMOD-COFFEE");
        module.put("label", "客区定制款");
        module.put("moduleSnapshot", Map.of("glyphTemplateId", "coffee-round"));
        module.put("w", 462.65);
        module.put("h", 530.45);

        var declared = sku("CLASSIFIED", "430", "465");
        declared.setName("WG-1");
        declared.setCategoryPath(List.of("家具", "桌类", "茶几"));
        var named = sku("NAMED", "400", "400");
        named.setName("小圆茶几");
        named.setCategoryPath(List.of("办公家具"));
        var edge = sku("EDGE", "460", "525");
        edge.setName("沙发边几");
        var tagged = sku("TAGGED", "460", "525");
        tagged.setName("WG-2");
        tagged.setFurnitureTags(List.of("双层茶几", "圆形台面"));
        var chair = sku("CHAIR", "530", "450");
        chair.setName("明月主椅 WG-25332");
        chair.setCategoryPath(List.of("家具", "座椅", "休闲椅", "单椅"));
        chair.setFurnitureTags(List.of("搭配茶几", "FS-板面壳体靠背"));
        var oversize = sku("OVERSIZE", "462.66", "500");
        oversize.setName("圆形茶几");
        var unknown = sku("UNKNOWN", "462.65", "530.45");
        unknown.setName("WG-3");
        when(office.listOfficeProducts()).thenReturn(List.of(chair, tagged, oversize, unknown, edge, named, declared));
        var request = request();
        request.setAllowRotation(true);

        var result = service.recommend("P", request);
        assertEquals("茶几", result.getTargetCategory());
        assertEquals(List.of("CLASSIFIED", "NAMED", "EDGE", "TAGGED"), result.getCandidates().stream().map(c -> c.getProduct().getId()).toList());
        assertTrue(result.getCandidates().get(2).getFitRatio().compareTo(result.getCandidates().get(0).getFitRatio()) > 0);
        assertTrue(result.getCandidates().get(3).getMatchReason().contains("六维标签"));

        request.setProductId("CHAIR");
        assertThrows(BusinessException.class, () -> service.select("P", request));
        verifyNoInteractions(carts);
    }

    @Test void legacyModuleUsesItsLabelAndUnknownTypeDoesNotUseSizeAlone() {
        var module = (Map<String,Object>) canvas.getObjects().get(1);
        module.remove("furnitureTemplateId");
        module.put("label", "原图补录茶几");
        var variant = sku("V", "700", "500");
        variant.setName("WG");
        variant.setVariantName("方茶几");
        when(office.listOfficeProducts()).thenReturn(List.of(variant));
        assertEquals("V", service.recommend("P", request()).getCandidates().get(0).getProduct().getId());
        module.put("label", "其他家具");
        var result = service.recommend("P", request());
        assertNull(result.getTargetCategory());
        assertTrue(result.getCandidates().isEmpty());
    }
    @Test void enforcesAllConfirmedCurrentRevisionAndOwnedModule() {
        var stale = request(); stale.setCanvasRevision(6); assertThrows(BusinessException.class, () -> service.recommend("P", stale));
        var other = request(); other.setModuleId("OTHER"); assertThrows(BusinessException.class, () -> service.recommend("P", other));
        ((Map<String,Object>) canvas.getObjects().get(2)).put("layoutConfirmed", false);
        assertThrows(BusinessException.class, () -> service.recommend("P", request())); verifyNoInteractions(carts);
    }
    @Test void selectionRechecksAvailabilityAndSizeBeforeAnyWrites() {
        var request = request(); request.setProductId("TOO-WIDE");
        assertThrows(BusinessException.class, () -> service.select("P", request));
        when(office.listOfficeProducts()).thenReturn(List.of());
        assertEquals(0, service.recommend("P", request()).getEligibleVariantCount());
        assertThrows(BusinessException.class, () -> service.select("P", request()));
        verify(carts, never()).insert(any(OfficeCart.class)); verify(office, never()).saveCanvas(any());
    }
    @Test void rejectsSelectionWhenMainCatalogNoLongerOffersTheCachedVariant() {
        assertThrows(BusinessException.class, () -> service.select("P", request()));
        verifyNoInteractions(carts);
        verify(office).currentProductVariant("MASTER", "FIT");
    }

    @Test void selectionDoesNotRequireARecommendedCandidate() {
        var input = request();
        input.setProductId("UNLISTED");
        when(office.currentProductVariant("MASTER", "UNLISTED")).thenReturn(sku("UNLISTED", "1200", "600"));

        var response = service.select("P", input);

        assertEquals("UNLISTED", response.getCartItems().getFirst().getProductId());
        verify(office, never()).listOfficeProducts();
        verify(carts).insert(any(OfficeCart.class));
    }

    @Test void legacySelectionResolvesPublicVariantAndRechecksItsCurrentAvailability() {
        var input = request();
        input.setRspuId(null);
        when(office.currentProductVariant("MASTER", "FIT")).thenReturn(sku("FIT", "1200", "600")).thenReturn(null);

        assertEquals("FIT", service.select("P", input).getCartItems().getFirst().getProductId());
        assertThrows(BusinessException.class, () -> service.select("P", input));

        verify(office, times(2)).listOfficeProducts();
        verify(office, times(2)).currentProductVariant("MASTER", "FIT");
        verify(carts, times(1)).insert(any(OfficeCart.class));
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {" "})
    void rejectsMissingVariantAsBusinessErrorBeforeCatalogLookup(String variantId) {
        var input = request();
        input.setProductId(variantId);

        assertEquals(400, assertThrows(BusinessException.class, () -> service.select("P", input)).getCode());
        verify(office, never()).listOfficeProducts();
        verify(office, never()).currentProductVariant(any(), any());
        verifyNoInteractions(carts);
    }

    @Test void rejectsBlankPublicMasterIdWithoutUsingLegacyFallback() {
        var input = request();
        input.setRspuId(" ");

        assertEquals(400, assertThrows(BusinessException.class, () -> service.select("P", input)).getCode());
        verify(office, never()).listOfficeProducts();
        verify(office, never()).currentProductVariant(any(), any());
        verifyNoInteractions(carts);
    }

    @Test void rejectsUnqualifiedVariantForLocalMaster() {
        var input = request();
        input.setRspuId("OFFICE-LOCAL-P1");

        assertThrows(BusinessException.class, () -> service.select("P", input));
        verify(office, never()).currentProductVariant(any(), any());
        verifyNoInteractions(carts);
    }

    @Test void rejectsLocalVariantFromAnotherMaster() {
        var local = sku("OFFICE-LOCAL-L1", "1200", "600");
        local.setRspuId("OFFICE-LOCAL-P1");
        var input = request();
        input.setProductId(local.getId());
        input.setRspuId("OFFICE-LOCAL-P2");
        when(office.currentLocalProductVariant(local.getId())).thenReturn(local);

        assertThrows(BusinessException.class, () -> service.select("P", input));
        verifyNoInteractions(carts);
    }

    @Test void appliesBundleOnlyWhenAllRequestedVariantsFitWithoutOverwritingAnExistingSelection() {
        canvas.setProjectId("P");
        canvas.setSchemeToken("CURRENT");
        canvas.setObjects(new ArrayList<>(canvas.getObjects().subList(0, 3)));
        ((Map<String,Object>) canvas.getObjects().getFirst()).put("reviewConfirmation", Map.of("status", "CONFIRMED"));
        var existing = (Map<String,Object>) canvas.getObjects().get(2);
        existing.put("productId", "KEEP");
        existing.put("productSelection", Map.of("product", Map.of("id", "KEEP")));
        when(office.currentProductVariant("MASTER", "FIT")).thenReturn(sku("FIT", "1200", "600"));
        var item = new OfficeProductBundleDtos.Item("MASTER", "FIT", 1);
        var expired = new OfficeProductBundleDtos.Apply("Z", 7, "OLD", false, List.of(item));
        var excessive = new OfficeProductBundleDtos.Apply("Z", 7, "CURRENT", false, List.of(new OfficeProductBundleDtos.Item("MASTER", "FIT", 2)));
        assertThrows(BusinessException.class, () -> service.applyRoomProducts("P", expired));
        assertThrows(BusinessException.class, () -> service.applyRoomProducts("P", excessive));
        verifyNoInteractions(carts);

        service.applyRoomProducts("P", new OfficeProductBundleDtos.Apply("Z", 7, "CURRENT", false, List.of(item)));
        var saved = org.mockito.ArgumentCaptor.forClass(SaveCanvasRequest.class);
        verify(office).replaceSchemeCanvas(saved.capture());
        var objects = json.valueToTree(saved.getValue().getObjects());
        assertEquals("FIT", objects.get(1).path("productId").asText());
        assertEquals("KEEP", objects.get(2).path("productId").asText());
        assertEquals(1200, objects.get(1).path("w").asInt());
        verify(carts, times(1)).insert(any(OfficeCart.class));
    }

    @Test void previewProductTargetsReturnsEveryFitWithRecommendationRangesWithoutWriting() {
        canvas.setProjectId("P");
        canvas.setSchemeToken("CURRENT");
        canvas.setObjects(new ArrayList<>(canvas.getObjects().subList(0, 3)));
        ((Map<String,Object>) canvas.getObjects().getFirst()).put("reviewConfirmation", Map.of("status", "CONFIRMED"));
        when(office.currentProductVariant("MASTER", "FIT")).thenReturn(sku("FIT", "1200", "600"));
        var request = new OfficeSchemeDtos.TargetPreviewRequest("Z", 7, "CURRENT", "MASTER", "FIT", List.of());

        var preview = service.previewProductTargets("P", request);

        assertEquals(7, preview.revision());
        assertEquals("FIT", preview.variantId());
        assertEquals(0, preview.productWidthMm().compareTo(new BigDecimal("1200")));
        assertEquals(List.of("A", "B"), preview.targets().stream().map(OfficeSchemeDtos.ProductTarget::moduleId).toList());
        assertTrue(preview.targets().stream().allMatch(OfficeSchemeDtos.ProductTarget::compatible));
        var first = preview.targets().getFirst();
        var second = preview.targets().get(1);
        assertFalse(first.groupKey().isBlank());
        assertEquals(first.groupKey(), second.groupKey(), "同模板同尺寸同高度家具应返回同一分组键");
        assertEquals(0, first.minWidthMm().compareTo(new BigDecimal("700")));
        assertEquals(0, first.maxWidthMm().compareTo(new BigDecimal("1200")));
        assertEquals(0, first.minDepthMm().compareTo(new BigDecimal("100")));
        assertEquals(0, first.maxDepthMm().compareTo(new BigDecimal("600")));
        verifyNoInteractions(carts);
        verify(office, never()).saveCanvas(any());
        verify(office, never()).replaceSchemeCanvas(any());
    }

    @Test void previewProductTargetsLimitsToRequestedFurnitureAndExplainsMismatch() {
        canvas.setProjectId("P");
        canvas.setSchemeToken("CURRENT");
        canvas.setObjects(new ArrayList<>(canvas.getObjects().subList(0, 3)));
        ((Map<String,Object>) canvas.getObjects().getFirst()).put("reviewConfirmation", Map.of("status", "CONFIRMED"));
        when(office.currentProductVariant("MASTER", "TOO-WIDE")).thenReturn(sku("TOO-WIDE", "1200.01", "600"));
        var request = new OfficeSchemeDtos.TargetPreviewRequest("Z", 7, "CURRENT", "MASTER", "TOO-WIDE", List.of("B"));

        var preview = service.previewProductTargets("P", request);

        assertEquals(1, preview.targets().size());
        var target = preview.targets().getFirst();
        assertEquals("B", target.moduleId());
        assertFalse(target.compatible());
        assertTrue(target.reason().contains("尺寸"));
        assertEquals(0, target.maxWidthMm().compareTo(new BigDecimal("1200")));
        verifyNoInteractions(carts);
        verify(office, never()).saveCanvas(any());
        verify(office, never()).replaceSchemeCanvas(any());
    }

    @Test void previewTargetGroupKeyReflectsBackendSameModuleRule() {
        canvas.setProjectId("P");
        canvas.setSchemeToken("CURRENT");
        canvas.setObjects(new ArrayList<>(canvas.getObjects().subList(0, 3)));
        ((Map<String,Object>) canvas.getObjects().getFirst()).put("reviewConfirmation", Map.of("status", "CONFIRMED"));
        ((Map<String,Object>) canvas.getObjects().get(2)).put("heightMm", 750);
        when(office.currentProductVariant("MASTER", "FIT")).thenReturn(sku("FIT", "1200", "600"));
        var request = new OfficeSchemeDtos.TargetPreviewRequest("Z", 7, "CURRENT", "MASTER", "FIT", List.of());

        var preview = service.previewProductTargets("P", request);

        var a = preview.targets().stream().filter(item -> item.moduleId().equals("A")).findFirst().orElseThrow();
        var b = preview.targets().stream().filter(item -> item.moduleId().equals("B")).findFirst().orElseThrow();
        assertNotEquals(a.groupKey(), b.groupKey(), "高度不同的家具不得归为同一分组");
    }

    @Test void unavailableLocalTargetPreviewDoesNotFallBackToMainCatalog() {
        canvas.setProjectId("P");
        canvas.setSchemeToken("CURRENT");
        canvas.setObjects(new ArrayList<>(canvas.getObjects().subList(0, 3)));
        ((Map<String,Object>) canvas.getObjects().getFirst()).put("reviewConfirmation", Map.of("status", "CONFIRMED"));
        var request = new OfficeSchemeDtos.TargetPreviewRequest("Z", 7, "CURRENT", "OFFICE-LOCAL-P1", "OFFICE-LOCAL-L1", List.of("A"));

        assertThrows(BusinessException.class, () -> service.previewProductTargets("P", request));

        verify(office, never()).currentProductVariant(anyString(), anyString());
        verifyNoInteractions(carts);
    }

    @Test void previewProductsReturnsApplicableItemsAndExclusionsWithoutWriting() {
        canvas.setProjectId("P");
        canvas.setSchemeToken("CURRENT");
        canvas.setObjects(new ArrayList<>(canvas.getObjects().subList(0, 3)));
        ((Map<String,Object>) canvas.getObjects().getFirst()).put("reviewConfirmation", Map.of("status", "CONFIRMED"));
        var existing = (Map<String,Object>) canvas.getObjects().get(2);
        existing.put("productId", "KEEP");
        existing.put("productSelection", Map.of("product", Map.of("id", "KEEP")));
        when(office.currentProductVariant("MASTER", "FIT")).thenReturn(sku("FIT", "1200", "600"));
        when(office.currentProductVariant("MASTER", "TOO-WIDE")).thenReturn(sku("TOO-WIDE", "1200.01", "600"));
        var request = new OfficeProductBundleDtos.Apply("Z", 7, "CURRENT", false, List.of(
            new OfficeProductBundleDtos.Item("MASTER", "FIT", 2),
            new OfficeProductBundleDtos.Item("MASTER", "TOO-WIDE", 1)));

        var preview = service.previewRoomProducts("P", request);

        assertEquals(7, preview.revision());
        assertEquals(1, preview.items().size());
        assertEquals(1, preview.items().getFirst().quantity());
        assertEquals(1, preview.assignments().size());
        assertEquals("A", preview.assignments().getFirst().moduleId());
        assertEquals(2, preview.excluded().size());
        assertTrue(preview.excluded().stream().allMatch(item -> item.quantity() == 1 && !item.reason().isBlank()));
        verifyNoInteractions(carts);
        verify(office, never()).replaceSchemeCanvas(any());
    }

      @Test void bindsSameModulesWithoutMovingOrResizingAndKeepsOtherRooms() {
        when(office.currentProductVariant("MASTER", "FIT")).thenReturn(sku("FIT", "1200", "600"));
        var request = request(); request.setApplyToSameModules(true);
        var before = json.valueToTree(canvas.getObjects());
        when(office.saveCanvas(any())).thenAnswer(call -> {
            SaveCanvasRequest save = call.getArgument(0); var dto = new CanvasDto(); dto.setObjects(save.getObjects()); dto.setRevision(save.getRevision()); return dto;
        });
        var response = service.select("P", request);
        assertEquals(2, response.getCartItems().size()); assertEquals(8, response.getCanvas().getRevision());
        var after = json.valueToTree(response.getCanvas().getObjects());
        for (int index = 1; index <= 2; index++) {
            assertEquals("FIT", after.get(index).path("productId").asText());
            for (String key : List.of("x","y","w","h","rotation","layoutConfirmed")) assertEquals(before.get(index).get(key), after.get(index).get(key));
            assertEquals("MASTER", after.get(index).path("productSelection").path("product").path("rspuId").asText());
        }
        assertEquals(before.get(3), after.get(3));
        verify(carts, times(2)).insert(any(OfficeCart.class));
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void roomSelectionKeepsUnpricedLocalVariantsInTheDraft(boolean automatic) {
        canvas.setProjectId("P");
        canvas.setSchemeToken("CURRENT");
        canvas.setObjects(new ArrayList<>(canvas.getObjects().subList(0, 3)));
        ((Map<String,Object>) canvas.getObjects().getFirst()).put("reviewConfirmation", Map.of("status", "CONFIRMED"));
        var local = sku("V1", "1200", "600");
        local.setRspuId("OFFICE-LOCAL-P1");
        local.setPrice(BigDecimal.ZERO);
        when(office.listOfficeProducts()).thenReturn(List.of(local));
        when(office.currentProductVariant(local.getRspuId(), local.getId())).thenReturn(local);
        var item = new OfficeProductBundleDtos.Item(local.getRspuId(), local.getId(), 1);

        service.applyRoomProducts("P", new OfficeProductBundleDtos.Apply("Z", 7, "CURRENT", automatic,
            automatic ? List.of() : List.of(item)));

        var saved = org.mockito.ArgumentCaptor.forClass(SaveCanvasRequest.class);
        verify(office).replaceSchemeCanvas(saved.capture());
        var objects = json.valueToTree(saved.getValue().getObjects());
        assertEquals("V1", objects.get(1).path("productId").asText());
        assertEquals(1200, objects.get(1).path("w").asInt());
        assertEquals(0, objects.get(1).path("productSelection").path("product").path("price").asInt());
        assertEquals(automatic ? "V1" : "", objects.get(2).path("productId").asText());
        verify(carts, times(automatic ? 2 : 1)).insert(any(OfficeCart.class));
    }
    @Test void targetIdsLimitBulkSelectionToRequestedModules() {
        when(office.currentProductVariant("MASTER", "FIT")).thenReturn(sku("FIT", "1200", "600"));
        when(office.saveCanvas(any())).thenAnswer(call -> {
            SaveCanvasRequest save = call.getArgument(0); var dto = new CanvasDto(); dto.setObjects(save.getObjects()); dto.setRevision(save.getRevision()); return dto;
        });
        var request = request(); request.setApplyToSameModules(true); request.setTargetIds(List.of("B"));
        var response = service.select("P", request);
        assertEquals(1, response.getCartItems().size());
        var after = json.valueToTree(response.getCanvas().getObjects());
        assertTrue(after.get(1).path("productId").asText().isEmpty());
        assertEquals("FIT", after.get(2).path("productId").asText());
        verify(carts, times(1)).insert(any(OfficeCart.class));
    }

    @Test void targetIdsOutsideSameModuleGroupAreRejected() {
        when(office.currentProductVariant("MASTER", "FIT")).thenReturn(sku("FIT", "1200", "600"));
        var request = request(); request.setApplyToSameModules(true); request.setTargetIds(List.of("OTHER"));
        assertThrows(BusinessException.class, () -> service.select("P", request));
        verify(carts, never()).insert(any(OfficeCart.class));
    }

    @Test void selectingAgainUpdatesTheBoundLineInsteadOfAddingQuantity() {
        when(office.currentProductVariant("MASTER", "FIT")).thenReturn(sku("FIT", "1200", "600"));
        var line = new OfficeCart();
        line.setProjectId("P");
        when(carts.selectById(anyString())).thenReturn(line);
        when(office.saveCanvas(any())).thenReturn(canvas);
        service.select("P", request());
        verify(carts).updateById(line); verify(carts, never()).insert(any(OfficeCart.class)); assertEquals(1, line.getQty());
    }
    @Test void matchingPriceUnknownStillShowsFootprintButCannotEnterPlan() {
        var product = sku("FIT", "1200", "600"); product.setPrice(BigDecimal.ZERO);
        when(office.listOfficeProducts()).thenReturn(List.of(product));
        when(office.currentProductVariant("MASTER", "FIT")).thenReturn(product);
        assertEquals(1, service.recommend("P", request()).getCandidates().size());
        assertThrows(BusinessException.class, () -> service.select("P", request())); verifyNoInteractions(carts);
    }
}

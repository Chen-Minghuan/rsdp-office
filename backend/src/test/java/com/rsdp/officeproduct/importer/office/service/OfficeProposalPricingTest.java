package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeCanvas;
import com.rsdp.officeproduct.importer.office.entity.OfficeCart;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProposalConfirmationMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeRoomSchemeMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.office.product.LocalOfficeProductCatalog;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import com.rsdp.officeproduct.importer.service.VisionImagePreparer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class OfficeProposalPricingTest {
    private static final String FLOOR = "FLOOR";
    private static final String ZONE = "ZONE";
    private static final String VARIANT = "VARIANT";
    private static final String PUBLIC = "RSPU-PUBLIC";
    private static final String LOCAL = "OFFICE-LOCAL-PRODUCT";

    private final ObjectMapper json = new ObjectMapper();
    private final OfficeCanvas canvas = new OfficeCanvas();
    private final OfficeCanvasMapper canvases = mock(OfficeCanvasMapper.class);
    private final OfficeCartMapper carts = mock(OfficeCartMapper.class);
    private final OfficeProjectAccessService access = mock(OfficeProjectAccessService.class);
    private final OfficeWorkspaceLockMapper locks = mock(OfficeWorkspaceLockMapper.class);
    private final OfficeProposalConfirmationMapper confirmations = mock(OfficeProposalConfirmationMapper.class);
    private final RsdpCatalogGateway gateway = mock(RsdpCatalogGateway.class);
    private final SharedCatalogService visibility = mock(SharedCatalogService.class);
    private final LocalOfficeProductCatalog locals = mock(LocalOfficeProductCatalog.class);
    private final OfficeCatalogLinks links = mock(OfficeCatalogLinks.class);
    private final OfficeProjectService projects = mock(OfficeProjectService.class);
    private final OfficeService office = new OfficeService(locks, projects, access, canvases, carts,
        gateway, visibility, links, json, locals, mock(SpaceStructureCanvasSynchronizer.class));
    private final OfficeProposalConfirmationService proposals = new OfficeProposalConfirmationService(office, access, locks,
        confirmations, mock(OfficeRoomSchemeMapper.class), json);
    private final OfficeProposalConfirmationService.Request request = new OfficeProposalConfirmationService.Request(7, "TOKEN");

    @BeforeEach
    void savedFloor() {
        canvas.setRevision(7);
        canvas.setSchemeToken("TOKEN");
        when(canvases.selectList(any())).thenReturn(List.of(canvas));
        var line = new OfficeCart();
        line.setLineId("LINE");
        line.setZoneId(ZONE);
        line.setProductId(VARIANT);
        line.setQty(1);
        when(carts.selectList(any())).thenReturn(List.of(line));
        when(links.usesOfficePrices()).thenReturn(true);
        when(visibility.resolveViewMode()).thenReturn("full");
    }

    @Test
    void authenticatedCanvasOmitsLegacyAmountsAndPricingParameters() {
        when(access.enforcementEnabled()).thenReturn(true);
        bind(PUBLIC, 750);
        canvas.setObjectsJson(canvas.getObjectsJson().replace("\"price\":750",
            "\"price\":750,\"factoryPrice\":500,\"coefficient\":1.5,\"effectiveCoefficient\":1.5"));
        JsonNode objects = json.valueToTree(office.getCanvas(FLOOR).getObjects());
        var product = objects.get(1).path("productSelection").path("product");
        assertEquals(VARIANT, product.path("id").asText());
        for (String field : List.of("price", "factoryPrice", "coefficient", "effectiveCoefficient")) {
            assertFalse(product.has(field), field);
        }
    }

    @Test
    void keepsSnapshotPriceForDisplayButConfirmsWithLivePrice() {
        bind(PUBLIC, 750);
        var publicVariant = variant(PUBLIC, 1350);
        when(gateway.currentVariant("full", PUBLIC, VARIANT)).thenReturn(publicVariant);

        JsonNode objects = json.valueToTree(office.getCanvas(FLOOR).getObjects());
        assertEquals(750, objects.get(1).path("productSelection").path("product").path("price").asInt());
        assertTrue(proposals.confirm(FLOOR, request).current());
        verify(gateway).currentVariant("full", PUBLIC, VARIANT);

        when(gateway.currentVariant("full", PUBLIC, VARIANT)).thenReturn(null);
        assertThrows(BusinessException.class, () -> proposals.confirm(FLOOR, request));
    }

    @Test
    void localVariantRemainsConfirmedWhenItsMissingReferencePriceIsFilled() {
        String localId = "OFFICE-LOCAL-" + VARIANT;
        bind(LOCAL, 0);
        canvas.setObjectsJson(canvas.getObjectsJson().replace("\"" + VARIANT + "\"", "\"" + localId + "\""));
        var line = carts.selectList(null).getFirst();
        line.setProductId(localId);
        var localVariant = variant(LOCAL, 0);
        localVariant.setId(localId);
        when(locals.variant(LOCAL, localId)).thenReturn(localVariant);
        when(locals.byVariantReferences(Set.of(localId))).thenReturn(Map.of(localId, localVariant));
        var catalog = new QuotationCatalog(gateway, locals, links, visibility, mock(OfficePricingService.class));

        var initial = proposals.confirm(FLOOR, request);
        var saved = savedConfirmation();
        when(confirmations.latest(FLOOR)).thenReturn(saved);
        assertTrue(catalog.budgetPrices("full", Set.of(localId)).isEmpty());

        localVariant.setPrice(new BigDecimal("980.00"));
        assertEquals(initial, proposals.latest(FLOOR));
        assertEquals(initial, proposals.confirm(FLOOR, request));
        assertEquals(new BigDecimal("980.00"), catalog.budgetPrices("full", Set.of(localId)).get(localId));
        verify(confirmations, times(1)).insert(any());
    }

    @Test
    void keepsOldConfirmationCurrentAcrossPriceProjectionAndStillChecksLayout() throws Exception {
        bind(PUBLIC, 750);
        var publicVariant = variant(PUBLIC, 1350);
        when(gateway.currentVariant("full", PUBLIC, VARIANT)).thenReturn(publicVariant);
        proposals.confirm(FLOOR, request);
        var normalized = savedConfirmation();
        JsonNode oldSnapshot = json.readTree(normalized.snapshotJson());
        var oldScene = oldSnapshot.path("rooms").path(ZONE).path("scene");
        var oldProduct = (ObjectNode) oldScene.path("furniture").get(0).path("productSelection").path("product");
        oldProduct.put("price", 750);
        String raw = json.writeValueAsString(RenderPreviewScene.canonical(oldSnapshot));
        var legacy = new OfficeProposalConfirmationMapper.Row("PROP-LEGACY", FLOOR, 7,
            VisionImagePreparer.sha256(raw.getBytes(StandardCharsets.UTF_8)), raw, normalized.confirmedBy(), normalized.confirmedAt(), false);
        when(confirmations.latest(FLOOR)).thenReturn(legacy);

        var current = proposals.latest(FLOOR);
        assertTrue(current.current());
        assertEquals(legacy.confirmationId(), current.confirmationId());
        var scene = proposals.requireRenderScene(FLOOR, ZONE, legacy.confirmationId());
        assertFalse(scene.path("furniture").get(0).path("productSelection").path("product").has("price"));
        assertEquals(current, proposals.confirm(FLOOR, request));
        verify(confirmations, times(1)).insert(any());

        canvas.setObjectsJson(canvas.getObjectsJson().replace("\"x\":1000", "\"x\":1200"));
        assertFalse(proposals.latest(FLOOR).current());
    }

    @Test
    void savesCustomerCommentInProposalSnapshotButNotRenderScene() throws Exception {
        bind(PUBLIC, 750);
        when(gateway.currentVariant("full", PUBLIC, VARIANT)).thenReturn(variant(PUBLIC, 750));
        JsonNode objects = json.readTree(canvas.getObjectsJson());
        ObjectNode zone = (ObjectNode) objects.get(0);
        ObjectNode comment = zone.putObject("customerComment").put("version", 1);
        comment.putArray("blocks")
            .addObject().put("type", "product").put("mentionId", "MENTION-1")
            .put("productId", VARIANT).put("productName", "单人位职员桌");
        canvas.setObjectsJson(json.writeValueAsString(objects));

        proposals.confirm(FLOOR, request);
        var saved = savedConfirmation();
        JsonNode snapshot = json.readTree(saved.snapshotJson());
        JsonNode savedComment = snapshot.path("rooms").path(ZONE).path("customerComment");
        assertTrue(savedComment.path("blocks").isArray() && savedComment.path("blocks").size() == 1,
            "方案快照应保存结构化客户批注");
        assertEquals("MENTION-1", savedComment.path("blocks").get(0).path("mentionId").asText());
        assertEquals(VARIANT, savedComment.path("blocks").get(0).path("productId").asText());

        when(confirmations.latest(FLOOR)).thenReturn(saved);
        JsonNode renderScene = proposals.requireRenderScene(FLOOR, ZONE, saved.confirmationId());
        assertFalse(renderScene.path("zone").has("customerComment"), "客户批注不得进入效果图生成场景");
    }

    @Test
    void csvReportsPriceLookupFailureInsteadOfExportingAnApparentZeroTotal() {
        bind(PUBLIC, 750);
        when(gateway.listOfficeProducts("full")).thenThrow(new BusinessException("公共商品目录暂不可用"));
        when(gateway.currentVariant("full", PUBLIC, VARIANT)).thenThrow(new BusinessException("供应商请求超时"));

        assertTrue(assertThrows(BusinessException.class, () -> office.proposalCsvPreview(FLOOR)).getMessage().contains("请稍后重试"));
        assertThrows(BusinessException.class, () -> office.proposalCsv(FLOOR));

        doReturn(variant(PUBLIC, 1350)).when(gateway).currentVariant("full", PUBLIC, VARIANT);
        when(projects.floorProducts(eq(FLOOR), anyList(), eq(false))).thenAnswer(call -> call.getArgument(1));
        assertEquals(BigDecimal.valueOf(1350), office.proposalCsvPreview(FLOOR).total());
        assertTrue(office.proposalCsv(FLOOR).contains(",1,1350,1350\r\n"));
    }

    private OfficeProposalConfirmationMapper.Row savedConfirmation() {
        var stored = ArgumentCaptor.forClass(OfficeProposalConfirmationMapper.Row.class);
        verify(confirmations).insert(stored.capture());
        return stored.getValue();
    }

    private void bind(String rspuId, int capturedPrice) {
        canvas.setObjectsJson("""
            [{"id":"ZONE","kind":"zone","name":"测试空间","reviewUnit":"mm",
              "polygon":[[0,0],[6000,0],[6000,4000],[0,4000]],"reviewConfirmation":{"status":"CONFIRMED"}},
             {"id":"FURNITURE","kind":"furniture","zoneId":"ZONE","x":1000,"y":1000,"w":1200,"h":600,
              "rotation":0,"layoutConfirmed":true,"productId":"VARIANT",
              "productSelection":{"cartLineId":"LINE","product":{"id":"VARIANT","rspuId":"%s","price":%d,
              "widthMm":1200,"depthMm":600,"heightMm":750}}}]
            """.formatted(rspuId, capturedPrice));
    }

    @Test
    void budgetPricesResolveLocalReferencePriceForAuditedProjectWorkspace() {
        String localId = "OFFICE-LOCAL-" + VARIANT;
        var localVariant = variant(LOCAL, 0);
        localVariant.setId(localId);
        localVariant.setPrice(new BigDecimal("980.00"));
        when(locals.byVariantReferences(Set.of(localId))).thenReturn(Map.of());
        when(locals.byVariantReferences("W2", Set.of(localId))).thenReturn(Map.of(localId, localVariant));
        when(visibility.projectViewMode("W2")).thenReturn("full");
        var catalog = new QuotationCatalog(gateway, locals, links, visibility, mock(OfficePricingService.class));

        assertEquals(new BigDecimal("980.00"), catalog.budgetPricesForProject("W2", Set.of(localId)).get(localId));
        assertTrue(catalog.budgetPrices("full", Set.of(localId)).isEmpty());
    }

    private OfficeProductDto variant(String rspuId, int price) {
        var variant = new OfficeProductDto();
        variant.setId(VARIANT);
        variant.setRspuId(rspuId);
        variant.setWidthMm(BigDecimal.valueOf(1200));
        variant.setDepthMm(BigDecimal.valueOf(600));
        variant.setHeightMm(BigDecimal.valueOf(750));
        variant.setPrice(BigDecimal.valueOf(price));
        return variant;
    }
}

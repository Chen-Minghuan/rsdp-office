package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.product.LocalOfficeProductCatalog;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.ConfirmProjectQuotationRequest;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import com.rsdp.officeproduct.importer.office.dto.ProjectQuotationLatestDto;
import com.rsdp.officeproduct.importer.office.dto.ProjectQuotationMatchDto;
import com.rsdp.officeproduct.importer.office.dto.ProjectQuotationPreviewDto;
import com.rsdp.officeproduct.importer.office.dto.ProjectQuotationRecordDto;
import com.rsdp.officeproduct.importer.office.dto.QuotationLineDto;
import com.rsdp.officeproduct.importer.office.dto.QuotationSpaceDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeCanvas;
import com.rsdp.officeproduct.importer.office.entity.OfficeCart;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.entity.OfficeQuotation;
import com.rsdp.officeproduct.importer.office.entity.OfficeQuotationLine;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeQuotationLineMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeQuotationMapper;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * 项目报价试算：口径换算、清单优先、缺出厂价单列与参数校验。
 */
class ProjectQuotationServiceTest {

    private final LocalOfficeProductCatalog localProducts = mock(LocalOfficeProductCatalog.class);
    private final OfficePricingService pricing = mock(OfficePricingService.class);
    private final OfficeCatalogLinks links = mock(OfficeCatalogLinks.class);
    private final SharedCatalogService visibility = mock(SharedCatalogService.class);
    private static final String PROJECT_ID = "PROJ-1";
    private static final String FLOOR_ID = "FLOOR-1";

    private final com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper floorLocks = mock(com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper.class);
    private final ObjectMapper json = new ObjectMapper();
    private final OfficeProjectAccessService accessService = mock(OfficeProjectAccessService.class);
    private final OfficeDesignProjectMapper projectMapper = mock(OfficeDesignProjectMapper.class);
    private final OfficeDesignFloorMapper floorMapper = mock(OfficeDesignFloorMapper.class);
    private final OfficeCanvasMapper canvasMapper = mock(OfficeCanvasMapper.class);
    private final OfficeCartMapper cartMapper = mock(OfficeCartMapper.class);
    private final OfficeQuotationMapper quotationMapper = mock(OfficeQuotationMapper.class);
    private final OfficeQuotationLineMapper quotationLineMapper = mock(OfficeQuotationLineMapper.class);
    private final RsdpCatalogGateway catalogGateway = mock(RsdpCatalogGateway.class);
    private final OfficeAuditService auditService = mock(OfficeAuditService.class);
    private final OfficeProposalConfirmationService proposalConfirmations = mock(OfficeProposalConfirmationService.class);

    @Test
    void coefficientQuotesCartLinesAndUnassignedFurniture() {
        stubScenario(true);

        ProjectQuotationPreviewDto preview = service().preview(PROJECT_ID, "COEFFICIENT", new BigDecimal("1.25"));

        assertEquals(1, preview.getFloors().size());
        assertEquals(2, preview.getFloors().get(0).getSpaces().size());
        QuotationSpaceDto cartSpace = preview.getFloors().get(0).getSpaces().get(0);
        assertEquals("开放办公区", cartSpace.getZoneName());
        QuotationLineDto deskLine = cartSpace.getLines().get(0);
        assertAmount("194", deskLine.getFactoryPrice());
        assertAmount("242.50", deskLine.getUnitPrice());
        assertAmount("485.00", deskLine.getSubtotal());
        assertNull(deskLine.getIssue());

        QuotationSpaceDto furnitureSpace = preview.getFloors().get(0).getSpaces().get(1);
        assertEquals("会议室", furnitureSpace.getZoneName());
        QuotationLineDto chairLine = furnitureSpace.getLines().get(0);
        assertEquals(2, chairLine.getQty());
        assertAmount("125.00", chairLine.getUnitPrice());

        assertEquals(2, preview.getTotals().getLineCount());
        assertEquals(0, preview.getTotals().getMissingFactoryPriceLines());
        assertAmount("588", preview.getTotals().getFactoryTotal());
        assertAmount("735", preview.getTotals().getDealTotal());
    }

    @Test
    void quotesLocalReferencePriceDirectlyAndRechecksItBeforeConfirmation() {
        stubScenario(true);
        var local = product("V-DESK", "OFFICE-LOCAL-P1", "本地办公桌", "标准款");
        local.setPrice(new BigDecimal("1280.00"));
        when(localProducts.byVariantReferences(any())).thenReturn(Map.of(local.getId(), local));
        var service = service();
        for (String mode : List.of("COEFFICIENT", "MARGIN")) {
            var preview = service.preview(PROJECT_ID, mode, null);
            var line = preview.getFloors().getFirst().getSpaces().getFirst().getLines().getFirst();
            assertNull(line.getFactoryPrice());
            assertAmount("1280.00", line.getUnitPrice());
            assertAmount("2560.00", line.getSubtotal());
        }
        verify(catalogGateway, never()).getFactoryPrices("RSPU-DESK");
        verify(catalogGateway, never()).getFactoryPrices("OFFICE-LOCAL-P1");
        var line = confirmLine("V-DESK", 2, "1300");
        line.setExpectedLocalReferencePrice(new BigDecimal("1280.00"));
        var draft = request("COEFFICIENT", "1.25", "0", "0", List.of(line));
        var record = service.confirm(PROJECT_ID, draft);
        assertAmount("1300", record.getLines().getFirst().getUnitPrice());
        assertNull(record.getLines().getFirst().getFactoryPrice());
        local.setPrice(new BigDecimal("1400.00"));
        assertThrows(BusinessException.class, () -> service.confirm(PROJECT_ID, draft));
        assertAmount("1300", record.getLines().getFirst().getUnitPrice());

        local.setPrice(BigDecimal.ZERO);
        assertNull(service.previewConfirmation(PROJECT_ID, draft).getLines().getFirst().getUnitPrice());
        assertThrows(BusinessException.class, () -> service.draftForExport(PROJECT_ID, draft));
        assertThrows(BusinessException.class, () -> service.confirm(PROJECT_ID, draft));
        verify(quotationMapper, times(1)).insert(any(com.rsdp.officeproduct.importer.office.entity.OfficeQuotation.class));
    }

    @Test
    void coveredPublicReferenceCannotFetchPricesOrCreateANewQuotation() {
        stubScenario(true);
        when(links.hiddenRspuIds()).thenReturn(Set.of("RSPU-DESK"));
        var service = service();
        var draft = request("COEFFICIENT", "1.25", "0", "0", List.of(confirmLine("V-DESK", 1, null)));
        assertNull(service.previewConfirmation(PROJECT_ID, draft).getLines().getFirst().getUnitPrice());
        assertThrows(BusinessException.class, () -> service.draftForExport(PROJECT_ID, draft));
        assertThrows(BusinessException.class, () -> service.confirm(PROJECT_ID, draft));
        var budget = new QuotationCatalog(catalogGateway, localProducts, links, visibility, mock(OfficePricingService.class));
        assertEquals(Map.of(), budget.budgetPrices("full", Set.of("V-DESK")));
        verify(catalogGateway, never()).retailPrices(anyString(), any());
        verify(catalogGateway, never()).currentRetailPrices(anyString(), any());
        verify(catalogGateway, never()).getFactoryPrices(anyString());
        verify(quotationMapper, never()).insert(any(com.rsdp.officeproduct.importer.office.entity.OfficeQuotation.class));
    }

    @Test
    void authenticatedOfficeQuotesMultiplyVisibleVariantSalePriceAndRecheckIt() {
        stubScenario(true);
        when(links.usesOfficePrices()).thenReturn(true);
        when(visibility.resolveViewMode()).thenReturn("full");
        var catalogPrice = Map.of("V-DESK", new BigDecimal("1280.00"));
        when(catalogGateway.currentRetailPrices("full", Set.of("V-DESK", "V-CHAIR"))).thenReturn(catalogPrice);
        when(catalogGateway.currentRetailPrices("full", Set.of("V-DESK"))).thenReturn(catalogPrice);
        when(catalogGateway.retailPrices("full", Set.of("V-DESK"))).thenReturn(Map.of("V-DESK", new BigDecimal("1280.00")));
        var service = service();
        var line = service.preview(PROJECT_ID, "COEFFICIENT", new BigDecimal("1.25"))
            .getFloors().getFirst().getSpaces().getFirst().getLines().getFirst();
        assertNull(line.getFactoryPrice());
        assertAmount("1600.00", line.getUnitPrice());
        assertAmount("1280.00", service.preview(PROJECT_ID, null, null)
            .getFloors().getFirst().getSpaces().getFirst().getLines().getFirst().getUnitPrice());
        var budget = new QuotationCatalog(catalogGateway, localProducts, links, visibility, mock(OfficePricingService.class));
        assertAmount("1280.00", budget.budgetPrices("full", Set.of("V-DESK")).get("V-DESK"));
        assertEquals(Map.of(), budget.budgetPrices("none", Set.of("V-DESK")));
        var quoteLine = confirmLine("V-DESK", 1, "1300");
        quoteLine.setExpectedDisplayPrice(new BigDecimal("1600.00"));
        var draft = request("COEFFICIENT", "1.25", "0", "0", List.of(quoteLine));
        assertAmount("1300", service.confirm(PROJECT_ID, draft).getLines().getFirst().getUnitPrice());
        when(catalogGateway.currentRetailPrices("full", Set.of("V-DESK"))).thenReturn(Map.of("V-DESK", new BigDecimal("1380.00")));
        assertThrows(BusinessException.class, () -> service.draftForExport(PROJECT_ID, draft));
        when(catalogGateway.currentRetailPrices("full", Set.of("V-DESK"))).thenReturn(Map.of());
        assertThrows(BusinessException.class, () -> service.confirm(PROJECT_ID, draft));
        var local = product("OFFICE-LOCAL-V-LOCAL", "OFFICE-LOCAL-P3", "本地椅", "标准款");
        local.setPrice(new BigDecimal("850.00"));
        when(localProducts.byVariantReferences(any())).thenReturn(Map.of(local.getId(), local));
        when(links.hiddenRspuIds()).thenThrow(new BusinessException(503, "公共同款关系暂不可核对"));
        assertEquals(Map.of("OFFICE-LOCAL-V-LOCAL", new BigDecimal("850.00")), budget.budgetPrices("full", Set.of("OFFICE-LOCAL-V-LOCAL", "V-DESK")));
        verify(catalogGateway, never()).getFactoryPrices(anyString());
        verify(catalogGateway, times(1)).retailPrices("full", Set.of("V-DESK"));
    }

    @Test
    void marginModeDividesByOneMinusMargin() {
        stubScenario(true);

        ProjectQuotationPreviewDto preview = service().preview(PROJECT_ID, "MARGIN", new BigDecimal("0.35"));

        assertAmount("298.5", preview.getFloors().get(0).getSpaces().get(0).getLines().get(0).getUnitPrice());
        assertAmount("597.0", preview.getFloors().get(0).getSpaces().get(0).getLines().get(0).getSubtotal());
    }

    @Test
    void previewDraftAndConfirmEachReadCurrentFactoryPrices() {
        stubScenario(true);
        ProjectQuotationService service = service();
        ConfirmProjectQuotationRequest request = request("MARGIN", "0.35", "1.05", "0.04",
            List.of(confirmLine("V-DESK", 2, null)));

        ProjectQuotationPreviewDto preview = service.preview(PROJECT_ID, "margin", new BigDecimal("0.35"));
        ProjectQuotationRecordDto draft = service.draftForExport(PROJECT_ID, request);
        ProjectQuotationRecordDto confirmed = service.confirm(PROJECT_ID, request);

        QuotationLineDto desk = preview.getFloors().getFirst().getSpaces().getFirst().getLines().getFirst();
        assertAmount("298.5", desk.getUnitPrice());
        assertEquals(desk.getUnitPrice(), draft.getLines().getFirst().getUnitPrice());
        assertEquals(draft.getLines(), confirmed.getLines());
        assertEquals(draft.getTotalAmount(), confirmed.getTotalAmount());
        assertAmount("598.1", confirmed.getTotalAmount());
        verify(catalogGateway, times(3)).getFactoryPrices("RSPU-DESK");
    }

    @Test
    void rejectsParametersThatRoundToAnInvalidBoundary() {
        assertThrows(BusinessException.class, () -> QuotationPricing.of("COEFFICIENT", new BigDecimal("0.00004"), true));
        assertThrows(BusinessException.class, () -> QuotationPricing.of("MARGIN", new BigDecimal("0.99995"), false));
        assertAmount("0.0001", QuotationPricing.of("COEFFICIENT", new BigDecimal("0.00005"), true).value());
        assertAmount("0.9999", QuotationPricing.of("MARGIN", new BigDecimal("0.99994"), false).value());
    }

    @Test
    void previewKeepsCanvasSpaceIdsContainingDelimiters() {
        stubScenario(true);
        OfficeCanvas canvas = new OfficeCanvas();
        canvas.setObjectsJson("""
            [{"kind":"furniture","id":"F-1","productId":"V-CHAIR","zoneId":"Z|2"},
             {"kind":"zone","id":"Z|2","name":"会议室"}]
            """);
        when(canvasMapper.selectOne(any())).thenReturn(canvas);

        ProjectQuotationPreviewDto preview = service().preview(PROJECT_ID, "COEFFICIENT", null);

        QuotationSpaceDto space = preview.getFloors().getFirst().getSpaces().getLast();
        assertEquals("Z|2", space.getZoneId());
        assertEquals("会议室", space.getZoneName());
        assertAmount("120", space.getLines().getFirst().getUnitPrice());
    }

    @Test
    void lineWithoutFactoryPriceIsReportedAndExcludedFromTotals() {
        stubScenario(false);

        ProjectQuotationPreviewDto preview = service().preview(PROJECT_ID, "COEFFICIENT", new BigDecimal("1.20"));

        QuotationLineDto deskLine = preview.getFloors().get(0).getSpaces().get(0).getLines().get(0);
        assertNotNull(deskLine.getIssue());
        assertNull(deskLine.getUnitPrice());
        assertNull(deskLine.getSubtotal());
        assertEquals(2, preview.getTotals().getLineCount());
        assertEquals(2, preview.getTotals().getMissingFactoryPriceLines());
        assertAmount("0", preview.getTotals().getDealTotal());
    }

    @Test
    void rejectsOutOfRangeMargin() {
        stubScenario(true);

        assertThrows(BusinessException.class, () -> service().preview(PROJECT_ID, "MARGIN", BigDecimal.ONE));
        assertThrows(BusinessException.class, () -> service().preview(PROJECT_ID, "MARGIN", new BigDecimal("-0.1")));
    }

    @Test
    void confirmStoresServerComputedTotalsAndSupersedesPreviousVersion() {
        stubScenario(true);
        when(quotationMapper.selectOne(any())).thenReturn(null);

        ProjectQuotationRecordDto stored = service().confirm(PROJECT_ID, request("COEFFICIENT", "1.25",
            "100", "50", List.of(confirmLine("V-DESK", 2, "300"))));

        ArgumentCaptor<OfficeQuotation> header = ArgumentCaptor.forClass(OfficeQuotation.class);
        verify(quotationMapper).insert(header.capture());
        assertEquals("CONFIRMED", header.getValue().getStatus());
        assertEquals(1, header.getValue().getRevision());
        assertEquals("报价测试项目", header.getValue().getProjectName());
        assertAmount("750", header.getValue().getTotalAmount());
        assertNotNull(header.getValue().getFeesJson());
        verify(quotationMapper).update(any(OfficeQuotation.class), any());
        verify(quotationLineMapper).insert(any(OfficeQuotationLine.class));
        assertAmount("600", stored.getGoodsTotal());
        assertAmount("100", stored.getServiceFee());
        assertAmount("750", stored.getTotalAmount());
        assertEquals(1, stored.getLineCount());
        assertEquals("CONFIRMED", stored.getStatus());
    }

    @Test
    void confirmRejectsEmptyLinesAndNegativeFees() {
        stubScenario(true);
        assertThrows(BusinessException.class, () -> service().confirm(PROJECT_ID,
            request("COEFFICIENT", "1.2", "0", "0", List.of())));
        assertThrows(BusinessException.class, () -> service().confirm(PROJECT_ID,
            request("COEFFICIENT", "1.2", "-1", "0", List.of(confirmLine("V-DESK", 1, "100")))));
        assertThrows(BusinessException.class, () -> service().confirm(PROJECT_ID,
            request("MARGIN", "1.5", "0", "0", List.of(confirmLine("V-DESK", 1, "100")))));
        ConfirmProjectQuotationRequest blankFeeName = request("COEFFICIENT", "1.2", "0", "0",
            List.of(confirmLine("V-DESK", 1, "100")));
        blankFeeName.getFees().add(fee(" ", "1"));
        assertThrows(BusinessException.class, () -> service().confirm(PROJECT_ID, blankFeeName));
    }

    @Test
    void confirmRejectsFloorWithoutProposalConfirmation() {
        stubScenario(true);
        when(proposalConfirmations.latest(FLOOR_ID)).thenReturn(null);

        BusinessException error = assertThrows(BusinessException.class, () -> service().confirm(PROJECT_ID,
            request("COEFFICIENT", "1.25", "100", "50", List.of(confirmLine("V-DESK", 2, "300")))));

        assertEquals(true, error.getMessage().contains("1F"));
        assertEquals(true, error.getMessage().contains("确认"));
        verify(quotationMapper, never()).insert(any(OfficeQuotation.class));
    }

    @Test
    void confirmRejectsStaleProposalConfirmation() {
        stubScenario(true);
        when(proposalConfirmations.latest(FLOOR_ID))
            .thenReturn(new OfficeProposalConfirmationService.Status("PROP-T", 1, java.time.LocalDateTime.now(), false));

        assertThrows(BusinessException.class, () -> service().confirm(PROJECT_ID,
            request("COEFFICIENT", "1.25", "100", "50", List.of(confirmLine("V-DESK", 2, "300")))));
        verify(quotationMapper, never()).insert(any(OfficeQuotation.class));
    }

    @Test
    void previewConfirmationSkipsProposalGate() {
        stubScenario(true);

        ProjectQuotationRecordDto draft = service().previewConfirmation(PROJECT_ID,
            request("COEFFICIENT", "1.25", "100", "50", List.of(confirmLine("V-DESK", 2, "300"))));

        assertEquals("DRAFT", draft.getStatus());
        verify(proposalConfirmations, never()).latest(anyString());
    }

    @Test
    void unavailableFactoryPriceBlocksDraftAndConfirmationEvenWithManualPrice() {
        stubScenario(true);
        var service = service();
        var request = request("COEFFICIENT", "1.2", "0", "0", List.of(confirmLine("V-DESK", 1, "300")));
        var preview = service.preview(PROJECT_ID, "COEFFICIENT", new BigDecimal("1.2"));
        assertEquals(0, preview.getTotals().getMissingFactoryPriceLines());

        when(catalogGateway.getFactoryPrices("RSPU-DESK")).thenReturn(Map.of("", BigDecimal.TEN));
        assertThrows(BusinessException.class, () -> service.draftForExport(PROJECT_ID, request));
        assertThrows(BusinessException.class, () -> service.confirm(PROJECT_ID, request));
        verify(quotationMapper, never()).insert(any(OfficeQuotation.class));
    }

    @Test
    void confirmStoresMultipleFeesAndLatestRestoresThem() throws Exception {
        when(accessService.can(PROJECT_ID, OfficeProjectPermission.MARGIN_READ)).thenReturn(true);
        stubScenario(true);
        when(quotationMapper.selectOne(any())).thenReturn(null);
        ConfirmProjectQuotationRequest request = request("COEFFICIENT", "1.25", "100", "50",
            List.of(confirmLine("V-DESK", 2, "300")));
        request.getFees().add(fee("额外服务费", "20.125"));
        request.getFees().add(fee("加急费", "30"));
        ProjectQuotationService service = service();

        ProjectQuotationRecordDto stored = service.confirm(PROJECT_ID, request);

        assertAmount("800.13", stored.getTotalAmount());
        assertEquals(4, stored.getFees().size());
        assertEquals("额外服务费", stored.getFees().get(2).getName());
        assertAmount("20.13", stored.getFees().get(2).getAmount());
        assertAmount("100", stored.getServiceFee());
        assertAmount("50", stored.getLogisticsFee());
        ArgumentCaptor<OfficeQuotation> header = ArgumentCaptor.forClass(OfficeQuotation.class);
        ArgumentCaptor<OfficeQuotationLine> line = ArgumentCaptor.forClass(OfficeQuotationLine.class);
        verify(quotationMapper).insert(header.capture());
        verify(quotationLineMapper).insert(line.capture());
        var fees = json.readTree(header.getValue().getFeesJson());
        assertEquals(true, fees.isArray());
        assertEquals(4, fees.size());
        when(quotationMapper.selectOne(any())).thenReturn(header.getValue());
        when(quotationLineMapper.findByQuotationId(stored.getQuotationId())).thenReturn(List.of(line.getValue()));
        assertEquals(stored, service.latest(PROJECT_ID));

        when(links.hiddenRspuIds()).thenReturn(Set.of("RSPU-DESK"));
        ProjectQuotationRecordDto historical = service.latest(PROJECT_ID);
        assertNull(historical.getLines().getFirst().getFactoryPrice());
        assertAmount("300", historical.getLines().getFirst().getUnitPrice());
        assertAmount("194", line.getValue().getFactoryPrice());

        when(accessService.can(PROJECT_ID, OfficeProjectPermission.MARGIN_READ)).thenReturn(false);
        ProjectQuotationRecordDto restricted = service.latestForExport(PROJECT_ID);
        assertNull(restricted.getPricingMode());
        assertNull(restricted.getPricingValue());
        assertNull(restricted.getMissingPriceLines());
        assertNull(restricted.getLines().getFirst().getFactoryPrice());
        assertAmount("300", restricted.getLines().getFirst().getUnitPrice());
        assertAmount("800.13", restricted.getTotalAmount());
        verify(accessService).requirePermission(PROJECT_ID, OfficeProjectPermission.EXPORT_QUOTE);
        when(quotationMapper.selectById(stored.getQuotationId())).thenReturn(header.getValue());
        assertEquals(restricted, service.forExportById(PROJECT_ID, stored.getQuotationId()));
    }

    @Test
    void confirmedGoodsProfitIsIndependentOfCostFieldsAndOnlyReturnedToGrantedLeader() {
        when(links.usesOfficePrices()).thenReturn(true);
        OfficeQuotation quote = new OfficeQuotation();
        quote.setProjectId(PROJECT_ID);
        quote.setQuotationId("QT-MARGIN");
        quote.setStatus("CONFIRMED");
        quote.setFeesJson("[{\"name\":\"服务费\",\"amount\":50}]");
        quote.setPricingMode("COEFFICIENT");
        quote.setPricingValue(new BigDecimal("1.45"));
        OfficeQuotationLine line = new OfficeQuotationLine();
        line.setQty(2);
        line.setFactoryPrice(new BigDecimal("888"));
        line.setUnitPrice(new BigDecimal("1287.60"));
        when(quotationMapper.selectOne(any())).thenReturn(quote);
        when(quotationMapper.selectById(quote.getQuotationId())).thenReturn(quote);
        when(quotationLineMapper.findByQuotationId(quote.getQuotationId())).thenReturn(List.of(line));
        when(accessService.canViewQuotationProfit(PROJECT_ID)).thenReturn(true);
        ProjectQuotationService service = service();

        var visible = service.latest(PROJECT_ID);
        assertAmount("799.20", visible.getGoodsGrossProfit());
        assertAmount("50", visible.getServiceFee());
        assertNull(visible.getPricingMode());
        assertNull(visible.getPricingValue());
        assertNull(visible.getLines().getFirst().getFactoryPrice());
        assertNull(service.latestForExport(PROJECT_ID).getGoodsGrossProfit());
        assertNull(service.forExportById(PROJECT_ID, quote.getQuotationId()).getGoodsGrossProfit());

        line.setUnitPrice(line.getFactoryPrice());
        assertAmount("0", service.latest(PROJECT_ID).getGoodsGrossProfit());
        line.setFactoryPrice(null);
        assertNull(service.latest(PROJECT_ID).getGoodsGrossProfit());
        line.setFactoryPrice(new BigDecimal("888"));
        when(accessService.canViewQuotationProfit(PROJECT_ID)).thenReturn(false);
        assertNull(service.latest(PROJECT_ID).getGoodsGrossProfit());
    }

    @Test
    void previewConfirmationUsesSameTotalsWithoutPersistence() {
        stubScenario(true);
        ConfirmProjectQuotationRequest request = request("COEFFICIENT", "1.25", "100", "50",
            List.of(confirmLine("V-DESK", 2, "300")));

        ProjectQuotationRecordDto draft = service().previewConfirmation(PROJECT_ID, request);

        assertEquals("DRAFT", draft.getStatus());
        assertNull(draft.getQuotationId());
        assertAmount("750", draft.getTotalAmount());
        assertEquals(2, draft.getFees().size());
        verify(quotationMapper, never()).insert(any(OfficeQuotation.class));
        verifyNoInteractions(auditService);
    }

    @Test
    void latestAnyReturnsMostRecentRecordRegardlessOfStatus() {
        OfficeQuotation superseded = new OfficeQuotation();
        superseded.setQuotationId("QT-OLD");
        superseded.setStatus("SUPERSEDED");
        superseded.setRevision(3);
        superseded.setCreatedAt(LocalDateTime.of(2026, 11, 20, 10, 30));
        when(quotationMapper.selectOne(any())).thenReturn(superseded);

        ProjectQuotationLatestDto latest = service().latestAny(PROJECT_ID);

        assertEquals("QT-OLD", latest.getQuotationId());
        assertEquals("SUPERSEDED", latest.getStatus());
        assertEquals(3, latest.getRevision());
        assertEquals(LocalDateTime.of(2026, 11, 20, 10, 30), latest.getCreatedAt());
        verify(accessService).requirePermission(PROJECT_ID, OfficeProjectPermission.QUOTE_READ);
    }

    @Test
    void latestAnyReturnsNullWithoutRecords() {
        when(quotationMapper.selectOne(any())).thenReturn(null);

        assertNull(service().latestAny(PROJECT_ID));
    }

    @Test
    void confirmedMatchReturnsFalseWithoutConfirmedRecord() {
        stubScenario(true);
        when(quotationMapper.selectOne(any())).thenReturn(null);

        ProjectQuotationMatchDto match = service().confirmedMatch(PROJECT_ID,
            request("COEFFICIENT", "1.25", "0", "0", List.of(confirmLine("V-DESK", 2, "300"))));

        assertFalse(match.isMatched());
        assertNull(match.getQuotationId());
        assertNull(match.getRevision());
        assertNull(match.getCreatedAt());
        verify(quotationLineMapper, never()).findByQuotationId(anyString());
    }

    @Test
    void confirmedMatchReturnsExistingRevisionForSameDraft() {
        stubScenario(true);
        ProjectQuotationService service = service();
        ConfirmProjectQuotationRequest request = request("COEFFICIENT", "1.25", "100", "50",
            List.of(confirmLine("V-DESK", 2, "300")));
        Stored stored = confirmAndCapture(service, request);
        stubStored(stored);

        ProjectQuotationMatchDto match = service.confirmedMatch(PROJECT_ID, request);

        assertTrue(match.isMatched());
        assertEquals(stored.quotation().getQuotationId(), match.getQuotationId());
        assertEquals(stored.quotation().getRevision(), match.getRevision());
        assertEquals(stored.quotation().getCreatedAt(), match.getCreatedAt());
    }

    @Test
    void confirmedMatchReturnsFalseWhenProposalSourcesDiffer() {
        stubScenario(true);
        ProjectQuotationService service = service();
        ConfirmProjectQuotationRequest request = request("COEFFICIENT", "1.25", "100", "50",
            List.of(confirmLine("V-DESK", 2, "300")));
        Stored stored = confirmAndCapture(service, request);
        stored.quotation().setProposalConfirmationsJson("{\"FLOOR-1\":\"PROP-OLD\"}");
        stubStored(stored);

        assertFalse(service.confirmedMatch(PROJECT_ID, request).isMatched());
    }

    @Test
    void confirmedMatchRejectsStaleAndReplacedProposalEvenIfDraftMatchesTheStoredQuote() {
        stubScenario(true);
        ProjectQuotationService service = service();
        ConfirmProjectQuotationRequest request = request("COEFFICIENT", "1.25", "100", "50",
            List.of(confirmLine("V-DESK", 2, "300")));
        stubStored(confirmAndCapture(service, request));

        when(proposalConfirmations.latest(FLOOR_ID)).thenReturn(
            new OfficeProposalConfirmationService.Status("PROP-T", 1, LocalDateTime.now(), false));
        var stale = service.confirmedMatch(PROJECT_ID, request);
        assertFalse(stale.isMatched());
        assertNull(stale.getQuotationId());
        assertTrue(stale.getProposalError().contains("已失效"));

        when(proposalConfirmations.latest(FLOOR_ID)).thenReturn(
            new OfficeProposalConfirmationService.Status("PROP-NEW", 2, LocalDateTime.now(), true));
        var replaced = service.confirmedMatch(PROJECT_ID, request);
        assertFalse(replaced.isMatched());
        assertNull(replaced.getQuotationId());
        assertTrue(replaced.getProposalError().contains("方案已变化"));
    }

    @Test
    void confirmedMatchIgnoresProposalSourcesForFloorsWithoutLines() {
        stubScenario(true);
        ProjectQuotationService service = service();
        ConfirmProjectQuotationRequest request = request("COEFFICIENT", "1.25", "100", "50",
            List.of(confirmLine("V-DESK", 2, "300")));
        Stored stored = confirmAndCapture(service, request);
        request.setProposalConfirmationIds(Map.of(FLOOR_ID, "PROP-T", "FLOOR-EMPTY", "PROP-EMPTY"));
        stubStored(stored);

        assertTrue(service.confirmedMatch(PROJECT_ID, request).isMatched());
    }

    @Test
    void confirmedMatchReturnsFalseWhenQuotedFloorSourceIsMissing() {
        stubScenario(true);
        ProjectQuotationService service = service();
        ConfirmProjectQuotationRequest request = request("COEFFICIENT", "1.25", "100", "50",
            List.of(confirmLine("V-DESK", 2, "300")));
        Stored stored = confirmAndCapture(service, request);
        stored.quotation().setProposalConfirmationsJson("{}");
        request.setProposalConfirmationIds(Map.of());
        stubStored(stored);

        assertFalse(service.confirmedMatch(PROJECT_ID, request).isMatched());
        request.setProposalConfirmationIds(null);
        assertFalse(service.confirmedMatch(PROJECT_ID, request).isMatched());
    }

    @Test
    void confirmedMatchReturnsFalseWhenVisibleFieldDiffers() {
        stubScenario(true);
        ProjectQuotationService service = service();
        ConfirmProjectQuotationRequest request = request("COEFFICIENT", "1.25", "100", "50",
            List.of(confirmLine("V-DESK", 2, "300")));
        Stored stored = confirmAndCapture(service, request);
        stored.line().setUnitPrice(new BigDecimal("301"));
        stubStored(stored);

        assertFalse(service.confirmedMatch(PROJECT_ID, request).isMatched());
    }

    @Test
    void confirmedMatchTreatsStoredLineReadFailureAsUnmatched() {
        stubScenario(true);
        OfficeQuotation quotation = new OfficeQuotation();
        quotation.setQuotationId("QT-1");
        quotation.setStatus("CONFIRMED");
        quotation.setRevision(1);
        when(quotationMapper.selectOne(any())).thenReturn(quotation);
        when(quotationLineMapper.findByQuotationId("QT-1")).thenThrow(new IllegalStateException("database unavailable"));

        ProjectQuotationMatchDto match = service().confirmedMatch(PROJECT_ID,
            request("COEFFICIENT", "1.25", "100", "50", List.of(confirmLine("V-DESK", 2, "300"))));

        assertFalse(match.isMatched());
        assertNull(match.getRevision());
        assertNull(match.getCreatedAt());
    }

    @Test
    void officePriceConfirmationHidesCostBasisOnInitialAndRepeatedResponses() {
        stubScenario(true);
        when(links.usesOfficePrices()).thenReturn(true);
        when(visibility.resolveViewMode()).thenReturn("full");
        when(catalogGateway.currentRetailPrices("full", Set.of("V-DESK")))
            .thenReturn(Map.of("V-DESK", new BigDecimal("1280.00")));
        ProjectQuotationService service = service();
        var quoteLine = confirmLine("V-DESK", 2, "1300");
        quoteLine.setExpectedDisplayPrice(new BigDecimal("1600.00"));
        ConfirmProjectQuotationRequest request = request("COEFFICIENT", "1.25", "100", "50", List.of(quoteLine));

        ProjectQuotationRecordDto first = service.confirm(PROJECT_ID, request);
        ArgumentCaptor<OfficeQuotation> header = ArgumentCaptor.forClass(OfficeQuotation.class);
        ArgumentCaptor<OfficeQuotationLine> line = ArgumentCaptor.forClass(OfficeQuotationLine.class);
        verify(quotationMapper).insert(header.capture());
        verify(quotationLineMapper).insert(line.capture());
        Stored stored = new Stored(header.getValue(), line.getValue());

        assertOfficeCostBasisHidden(first);
        assertEquals(1, first.getRevision());
        assertAmount("1300", first.getLines().getFirst().getUnitPrice());
        assertAmount("2600", first.getLines().getFirst().getSubtotal());
        assertAmount("2750", first.getTotalAmount());
        assertEquals("COEFFICIENT", stored.quotation().getPricingMode());
        assertAmount("1.25", stored.quotation().getPricingValue());
        stubStored(stored);
        clearInvocations(quotationMapper, quotationLineMapper, auditService);

        ProjectQuotationRecordDto repeated = service.confirm(PROJECT_ID, request);

        assertOfficeCostBasisHidden(repeated);
        assertEquals(first.getQuotationId(), repeated.getQuotationId());
        assertEquals(first.getRevision(), repeated.getRevision());
        assertEquals(first.getCreatedAt(), repeated.getCreatedAt());
        assertEquals(stored.quotation().getQuotationId(), repeated.getQuotationId());
        assertEquals(stored.quotation().getRevision(), repeated.getRevision());
        verify(quotationMapper, never()).insert(any(OfficeQuotation.class));
        verify(quotationMapper, never()).update(any(OfficeQuotation.class), any());
        verify(quotationLineMapper, never()).insert(any(OfficeQuotationLine.class));
        verifyNoInteractions(auditService);
    }

    @Test
    void confirmReturnsExistingVersionForSameDraftAndSources() {
        stubScenario(true);
        ProjectQuotationService service = service();
        ConfirmProjectQuotationRequest request = request("COEFFICIENT", "1.25", "100", "50",
            List.of(confirmLine("V-DESK", 2, "300")));
        Stored stored = confirmAndCapture(service, request);
        stubStored(stored);
        clearInvocations(quotationMapper, quotationLineMapper, auditService);

        ProjectQuotationRecordDto repeated = service.confirm(PROJECT_ID, request);

        assertEquals(stored.quotation().getQuotationId(), repeated.getQuotationId());
        assertEquals(stored.quotation().getRevision(), repeated.getRevision());
        assertEquals(stored.quotation().getCreatedAt(), repeated.getCreatedAt());
        verify(quotationMapper, never()).insert(any(OfficeQuotation.class));
        verify(quotationMapper, never()).update(any(OfficeQuotation.class), any());
        verifyNoInteractions(auditService);
    }

    @Test
    void preciseCoefficientSurvivesPersistedScaleOnRepeatConfirm() {
        stubScenario(true);
        ProjectQuotationService service = service();
        ConfirmProjectQuotationRequest request = request("COEFFICIENT", "1.23456", "100", "50",
            List.of(confirmLine("V-DESK", 2, "300")));
        Stored stored = confirmAndCapture(service, request);
        // 落库列 numeric(12,4)：插入前已规范化，回读与草稿重建口径一致。
        assertAmount("1.2346", stored.quotation().getPricingValue());
        stored.quotation().setPricingValue(new BigDecimal("1.2346"));
        stubStored(stored);
        clearInvocations(quotationMapper, quotationLineMapper, auditService);

        ProjectQuotationRecordDto repeated = service.confirm(PROJECT_ID, request);

        assertEquals(stored.quotation().getQuotationId(), repeated.getQuotationId());
        assertEquals(stored.quotation().getRevision(), repeated.getRevision());
        assertEquals(stored.quotation().getCreatedAt(), repeated.getCreatedAt());
        verify(quotationMapper, never()).insert(any(OfficeQuotation.class));
        verify(quotationMapper, never()).update(any(OfficeQuotation.class), any());
        verifyNoInteractions(auditService);
    }

    @Test
    void confirmCreatesNewRevisionWhenProposalSourcesDiffer() {
        stubScenario(true);
        ProjectQuotationService service = service();
        ConfirmProjectQuotationRequest request = request("COEFFICIENT", "1.25", "100", "50",
            List.of(confirmLine("V-DESK", 2, "300")));
        Stored stored = confirmAndCapture(service, request);
        stored.quotation().setProposalConfirmationsJson("{\"FLOOR-1\":\"PROP-OLD\"}");
        stubStored(stored);
        clearInvocations(quotationMapper, quotationLineMapper, auditService);

        ProjectQuotationRecordDto storedAgain = service.confirm(PROJECT_ID, request);

        assertEquals(2, storedAgain.getRevision());
        verify(quotationMapper).insert(any(OfficeQuotation.class));
        verify(quotationMapper).update(any(OfficeQuotation.class), any());
        verify(auditService).record(anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void confirmCreatesNewRevisionWhenVisibleDataDiffers() {
        stubScenario(true);
        ProjectQuotationService service = service();
        ConfirmProjectQuotationRequest request = request("COEFFICIENT", "1.25", "100", "50",
            List.of(confirmLine("V-DESK", 2, "300")));
        Stored stored = confirmAndCapture(service, request);
        stored.line().setQty(3);
        stubStored(stored);
        clearInvocations(quotationMapper, quotationLineMapper, auditService);

        ProjectQuotationRecordDto storedAgain = service.confirm(PROJECT_ID, request);

        assertEquals(2, storedAgain.getRevision());
        verify(quotationMapper).insert(any(OfficeQuotation.class));
    }

    @Test
    void confirmIgnoresSupersededRecordWhenMatching() {
        stubScenario(true);
        OfficeQuotation superseded = new OfficeQuotation();
        superseded.setQuotationId("QT-OLD");
        superseded.setStatus("SUPERSEDED");
        superseded.setRevision(3);
        when(quotationMapper.selectOne(any())).thenReturn(null, superseded);

        service().confirm(PROJECT_ID, request("COEFFICIENT", "1.25", "100", "50",
            List.of(confirmLine("V-DESK", 2, "300"))));

        ArgumentCaptor<OfficeQuotation> header = ArgumentCaptor.forClass(OfficeQuotation.class);
        verify(quotationMapper).insert(header.capture());
        assertEquals(4, header.getValue().getRevision());
        assertEquals("CONFIRMED", header.getValue().getStatus());
    }

    @Test
    void confirmFallsBackWhenStoredFeesJsonIsUnreadable() {
        stubScenario(true);
        ProjectQuotationService service = service();
        ConfirmProjectQuotationRequest request = request("COEFFICIENT", "1.25", "100", "50",
            List.of(confirmLine("V-DESK", 2, "300")));
        Stored stored = confirmAndCapture(service, request);
        stored.quotation().setFeesJson("{bad json");
        stubStored(stored);
        clearInvocations(quotationMapper, quotationLineMapper, auditService);

        ProjectQuotationRecordDto storedAgain = service.confirm(PROJECT_ID, request);

        assertEquals(2, storedAgain.getRevision());
        verify(quotationMapper).insert(any(OfficeQuotation.class));
    }

    private Stored confirmAndCapture(ProjectQuotationService service, ConfirmProjectQuotationRequest request) {
        when(quotationMapper.selectOne(any())).thenReturn(null);
        service.confirm(PROJECT_ID, request);
        ArgumentCaptor<OfficeQuotation> header = ArgumentCaptor.forClass(OfficeQuotation.class);
        ArgumentCaptor<OfficeQuotationLine> line = ArgumentCaptor.forClass(OfficeQuotationLine.class);
        verify(quotationMapper).insert(header.capture());
        verify(quotationLineMapper).insert(line.capture());
        return new Stored(header.getValue(), line.getValue());
    }

    private void stubStored(Stored stored) {
        when(quotationMapper.selectOne(any())).thenReturn(stored.quotation());
        when(quotationLineMapper.findByQuotationId(stored.quotation().getQuotationId()))
            .thenReturn(List.of(stored.line()));
    }

    private record Stored(OfficeQuotation quotation, OfficeQuotationLine line) {
    }

    private ConfirmProjectQuotationRequest request(String mode, String value, String serviceFee, String logisticsFee,
                                                    List<ConfirmProjectQuotationRequest.Line> lines) {
        ConfirmProjectQuotationRequest request = new ConfirmProjectQuotationRequest();
        request.setPricingMode(mode);
        request.setPricingValue(new BigDecimal(value));
        request.setFees(new ArrayList<>(List.of(fee("服务费", serviceFee), fee("物流搬运安装费", logisticsFee))));
        request.setLines(lines);
        request.setProposalConfirmationIds(Map.of(FLOOR_ID, "PROP-T"));
        return request;
    }

    private ConfirmProjectQuotationRequest.Fee fee(String name, String amount) {
        ConfirmProjectQuotationRequest.Fee fee = new ConfirmProjectQuotationRequest.Fee();
        fee.setName(name);
        fee.setAmount(new BigDecimal(amount));
        return fee;
    }

    private ConfirmProjectQuotationRequest.Line confirmLine(String productId, int qty, String unitPrice) {
        ConfirmProjectQuotationRequest.Line line = new ConfirmProjectQuotationRequest.Line();
        line.setFloorId(FLOOR_ID);
        line.setZoneId("Z1");
        line.setZoneName("开放办公区");
        line.setProductId(productId);
        line.setQty(qty);
        line.setUnitPrice(unitPrice == null ? null : new BigDecimal(unitPrice));
        return line;
    }

    @Test
    void dealerPreviewAndConfirmationUseTheEffectiveCoefficientAndRejectTampering() {
        stubScenario(true);
        when(links.usesOfficePrices()).thenReturn(true);
        when(visibility.resolveViewMode()).thenReturn("full");
        var rule = new OfficePricingService.Rule(PROJECT_ID, "WS-1", new BigDecimal("1.275"), QuotationPricing.Mode.COEFFICIENT);
        when(pricing.rules(any())).thenReturn(Map.of(PROJECT_ID, rule));
        var desk = product("V-DESK", "OFFICE-LOCAL-DESK", "录入的桌", "常规");
        desk.setPrice(new BigDecimal("888.00"));
        when(localProducts.byVariantReferences(any())).thenReturn(Map.of("V-DESK", desk));
        when(localProducts.factoryPrices(anyString(), any())).thenReturn(Map.of("V-DESK", new BigDecimal("123.45")));
        var service = service();
        var preview = service.preview(PROJECT_ID, "MARGIN", new BigDecimal("0.1"));
        assertTrue(preview.isManagedPricing());
        assertEquals("COEFFICIENT", preview.getPricingMode());
        assertAmount("1.275", preview.getPricingValue());
        var spaces = preview.getFloors().getFirst().getSpaces();
        var line = spaces.getFirst().getLines().getFirst();
        assertAmount("123.45", line.getFactoryPrice());
        assertAmount("157.40", line.getUnitPrice());
        assertAmount("314.80", line.getSubtotal());
        assertAmount("127.50", spaces.getLast().getLines().getFirst().getUnitPrice());
        var input = confirmLine("V-DESK", 2, "157.40");
        input.setExpectedLocalReferencePrice(new BigDecimal("157.40"));
        var draft = request("COEFFICIENT", "1.275", "0", "0", List.of(input));
        input.setUnitPrice(new BigDecimal("1"));
        assertThrows(BusinessException.class, () -> service.confirm(PROJECT_ID, draft));
        assertThrows(BusinessException.class, () -> service.draftForExport(PROJECT_ID, draft));
        input.setUnitPrice(new BigDecimal("157.40"));
        draft.setPricingMode("MARGIN");
        assertThrows(BusinessException.class, () -> service.confirm(PROJECT_ID, draft));
        draft.setPricingMode("COEFFICIENT");
        draft.setPricingValue(new BigDecimal("1.25"));
        assertThrows(BusinessException.class, () -> service.confirm(PROJECT_ID, draft));
        draft.setPricingValue(new BigDecimal("1.275"));
        var stored = confirmAndCapture(service, draft);
        assertAmount("123.45", stored.line().getFactoryPrice());
        assertAmount("157.40", stored.line().getUnitPrice());
        assertAmount("1.275", stored.quotation().getPricingValue());
        when(localProducts.factoryPrices(anyString(), any())).thenReturn(Map.of("V-DESK", new BigDecimal("130")));
        assertThrows(BusinessException.class, () -> service.confirm(PROJECT_ID, draft));
        when(localProducts.factoryPrices(anyString(), any())).thenReturn(Map.of());
        assertThrows(BusinessException.class, () -> service.confirm(PROJECT_ID, draft));
        assertNull(service.preview(PROJECT_ID, "COEFFICIENT", null).getFloors().getFirst()
            .getSpaces().getFirst().getLines().getFirst().getUnitPrice());
    }

    @Test
    void dealerMarginPricesUseCentsAcrossCatalogBudgetDraftAndConfirmation() {
        stubScenario(true);
        when(links.usesOfficePrices()).thenReturn(true);
        when(visibility.resolveViewMode()).thenReturn("full");
        var rule = new OfficePricingService.Rule(PROJECT_ID, "WS-1", new BigDecimal("0.20"), QuotationPricing.Mode.MARGIN);
        when(pricing.rules(any())).thenReturn(Map.of(PROJECT_ID, rule));
        var desk = product("V-DESK", "OFFICE-LOCAL-DESK", "桌", "常规");
        when(localProducts.byVariantReferences(any())).thenReturn(Map.of("V-DESK", desk));
        when(localProducts.factoryPrices(anyString(), any())).thenReturn(Map.of("V-DESK", new BigDecimal("123.45")));
        var catalog = new QuotationCatalog(catalogGateway, localProducts, links, visibility, pricing);
        assertAmount("154.31", catalog.projectBudgetPrices("full", Set.of(PROJECT_ID), Set.of("V-DESK"))
            .apply(PROJECT_ID, "V-DESK"));
        assertAmount("154.31", catalog.forFloor(FLOOR_ID, PROJECT_ID, List.of(desk), false, true).getFirst().getPrice());
        var service = service();
        var preview = service.preview(PROJECT_ID, "COEFFICIENT", new BigDecimal("1.5"));
        assertEquals("MARGIN", preview.getPricingMode());
        assertAmount("0.2", preview.getPricingValue());
        var spaces = preview.getFloors().getFirst().getSpaces();
        assertAmount("154.31", spaces.getFirst().getLines().getFirst().getUnitPrice());
        assertAmount("308.62", spaces.getFirst().getLines().getFirst().getSubtotal());
        assertAmount("125.00", spaces.getLast().getLines().getFirst().getUnitPrice());
        var draft = request("COEFFICIENT", "0.20", "0", "0", List.of(confirmLine("V-DESK", 2, "154.31")));
        assertEquals(409, assertThrows(BusinessException.class, () -> service.confirm(PROJECT_ID, draft)).getCode());
        assertThrows(BusinessException.class, () -> service.draftForExport(PROJECT_ID, draft));
        draft.setPricingMode("MARGIN");
        var exported = service.draftForExport(PROJECT_ID, draft);
        assertNull(exported.getPricingMode());
        assertAmount("308.62", exported.getTotalAmount());
        var stored = confirmAndCapture(service, draft);
        assertEquals("MARGIN", stored.quotation().getPricingMode());
        assertAmount("0.2", stored.quotation().getPricingValue());
        assertAmount("154.31", stored.line().getUnitPrice());
        assertAmount("308.62", stored.quotation().getTotalAmount());
    }

    @Test
    void subCentProjectPricesStayPendingInBudgetsAndQuotes() {
        var rule = new OfficePricingService.Rule(PROJECT_ID, "WS-1", new BigDecimal("0.0001"), QuotationPricing.Mode.COEFFICIENT);
        var cost = new BigDecimal("10");
        assertNull(rule.unitPrice(cost));
        stubScenario(true);
        when(links.usesOfficePrices()).thenReturn(true);
        when(visibility.resolveViewMode()).thenReturn("full");
        when(pricing.rules(any())).thenReturn(Map.of(PROJECT_ID, rule));
        var desk = product("V-DESK", "OFFICE-LOCAL-DESK", "桌", "常规");
        when(localProducts.byVariantReferences(any())).thenReturn(Map.of("V-DESK", desk));
        when(localProducts.factoryPrices(anyString(), any())).thenReturn(Map.of("V-DESK", cost));
        var service = service();
        var line = service.preview(PROJECT_ID, null, null).getFloors().getFirst().getSpaces().getFirst().getLines().getFirst();
        assertNull(line.getUnitPrice());
        assertTrue(line.getIssue().contains("舍入后为零"));
        var draft = request("COEFFICIENT", "0.0001", "0", "0", List.of(confirmLine("V-DESK", 2, "0")));
        assertThrows(BusinessException.class, () -> service.confirm(PROJECT_ID, draft));
    }

    @Test
    void sameSharedProductHasSeparateProjectPricesAndSalesOnlyReceiveSelectedFactoryPrices() {
        var a = new OfficePricingService.Rule("A", "WS-A", new BigDecimal("1.5"), QuotationPricing.Mode.COEFFICIENT);
        var b = new OfficePricingService.Rule("B", "WS-B", new BigDecimal("2.25"), QuotationPricing.Mode.COEFFICIENT);
        when(pricing.rules(any())).thenReturn(Map.of("A", a, "B", b));
        String id = "OFFICE-LOCAL-V1";
        var desk = product(id, "OFFICE-LOCAL-DESK", "桌", "常规");
        desk.setPrice(new BigDecimal("800"));
        when(localProducts.byVariantReferences(any())).thenReturn(Map.of(id, desk));
        when(localProducts.factoryPrices(anyString(), any())).thenReturn(Map.of(id, new BigDecimal("120")));
        var catalog = new QuotationCatalog(catalogGateway, localProducts, links, visibility, pricing);
        var prices = catalog.projectBudgetPrices("none", List.of("A","B"), Set.of(id));
        assertAmount("180", prices.apply("A", id));
        assertAmount("270", prices.apply("B", id));
        var internal = catalog.forFloor("F1", "A", List.of(desk), false, false);
        assertAmount("180", internal.getFirst().getPrice());
        assertTrue(catalog.forFloor("F1", "A", List.of(desk), true, false).isEmpty());
        when(pricing.selectedIds("F1")).thenReturn(Set.of(id));
        when(localProducts.selectedForWorkspace("WS-A", Set.of(id))).thenReturn(List.of(desk));
        var external = catalog.forFloor("F1", "A", List.of(), true, false);
        assertAmount("120", external.getFirst().getPrice());
        assertAmount("800", desk.getPrice());
        assertAmount("270", catalog.forFloor("F2", "B", List.of(desk), false, false).getFirst().getPrice());
        assertFalse(json.valueToTree(external).get(0).has("pricingValue"));
        assertFalse(json.valueToTree(internal).get(0).has("factoryPrice"));
    }

    @Test
    void publicQuoteLookupIsSharedOnlyWithinOneCalculationAndRecoversAfterFailure() {
        var rule = new OfficePricingService.Rule("P", "DEALER", new BigDecimal("1.45"), QuotationPricing.Mode.COEFFICIENT);
        when(pricing.rules(any())).thenReturn(Map.of("P", rule));
        var ids = Set.of("V", "V2");
        var variants = Map.of("V", product("V", "R", "桌", "标准"), "V2", product("V2", "R", "桌", "加长"));
        when(catalogGateway.quotationProducts(ids)).thenReturn(variants);
        when(pricing.selectedIds("F")).thenReturn(ids);
        when(catalogGateway.getFactoryPrices("R"))
            .thenReturn(Map.of("V", new BigDecimal("888"), "V2", new BigDecimal("920")))
            .thenThrow(new BusinessException("上游报价暂不可读"))
            .thenReturn(Map.of("V2", new BigDecimal("900"), "", BigDecimal.ONE));
        var catalog = new QuotationCatalog(catalogGateway, localProducts, links, visibility, pricing);
        var budget = catalog.projectBudgetPrices("full", List.of("P"), ids);
        assertAmount("1287.60", budget.apply("P", "V"));
        assertAmount("1334.00", budget.apply("P", "V2"));
        verify(catalogGateway).getFactoryPrices("R");

        var floor = catalog.forFloor("F", "P", List.copyOf(variants.values()), false, false);
        assertEquals(2, floor.size());
        floor.forEach(product -> assertNull(product.getPrice()));
        var recovered = catalog.projectBudgetPrices("full", List.of("P"), ids);
        assertNull(recovered.apply("P", "V"));
        assertAmount("1305.00", recovered.apply("P", "V2"));
        verify(catalogGateway, times(3)).getFactoryPrices("R");
    }

    @Test
    void selectedCatalogUsesOnlyFloorIdsAndLimitsConcurrentStyleReads() {
        var rule = new OfficePricingService.Rule("P", "WS", new BigDecimal("1.5"), QuotationPricing.Mode.COEFFICIENT);
        when(pricing.rules(Set.of("P"))).thenReturn(Map.of("P", rule));
        var variants = IntStream.range(0, 12).boxed().collect(Collectors.toMap(index -> "V" + index,
            index -> product("V" + index, "R" + index, "桌", "标准")));
        variants.put("V12", product("V12", "R0", "桌", "加长"));
        var local = product("OFFICE-LOCAL-V", "OFFICE-LOCAL-P", "本地桌", "标准");
        var ids = new java.util.HashSet<>(variants.keySet());
        ids.add(local.getId());
        when(pricing.selectedIds("F")).thenReturn(ids);
        when(localProducts.byVariantReferences(ids)).thenReturn(Map.of(local.getId(), local));
        when(localProducts.factoryPrices(eq("WS"), any())).thenReturn(Map.of(local.getId(), BigDecimal.TEN));
        when(visibility.resolveViewMode()).thenReturn("full");
        when(catalogGateway.selectedProducts(eq("full"), eq(variants.keySet()), eq(Set.of()), eq(false), any())).thenReturn(variants);
        var active = new AtomicInteger();
        var peak = new AtomicInteger();
        var started = new CountDownLatch(8);
        when(catalogGateway.getFactoryPrices(anyString())).thenAnswer(call -> {
            peak.accumulateAndGet(active.incrementAndGet(), Math::max);
            try {
                assertTrue(Thread.currentThread().isVirtual());
                started.countDown();
                assertTrue(started.await(3, TimeUnit.SECONDS));
                String style = call.getArgument(0);
                if (style.equals("R1")) throw new BusinessException("单款不可用");
                return Map.of("V" + style.substring(1), BigDecimal.TEN, "V12", BigDecimal.ONE);
            } finally {
                active.decrementAndGet();
            }
        });
        var catalog = new QuotationCatalog(catalogGateway, localProducts, links, visibility, pricing);
        var rows = catalog.selectedForFloor("F", "P", false).stream().collect(Collectors.toMap(OfficeProductDto::getId, row -> row));
        assertEquals(ids, rows.keySet());
        assertEquals(8, peak.get());
        assertAmount("15", rows.get(local.getId()).getPrice());
        assertAmount("15", rows.get("V0").getPrice());
        assertAmount("1.50", rows.get("V12").getPrice());
        assertNull(rows.get("V1").getPrice());
        verify(catalogGateway, times(12)).getFactoryPrices(anyString());
        verify(catalogGateway, never()).listOfficeProducts(anyString());
        verify(localProducts, never()).list();
    }

    @Test
    void selectedCatalogWithoutProjectRuleUsesScopedRetailAndExcludesHiddenProducts() {
        var catalog = new QuotationCatalog(catalogGateway, localProducts, links, visibility, pricing);
        when(pricing.selectedIds("F")).thenReturn(Set.of("V", "H"));
        when(visibility.resolveViewMode()).thenReturn("none", "full");
        assertTrue(catalog.selectedForFloor("F", "P", false).isEmpty());
        verifyNoInteractions(catalogGateway);
        when(links.hiddenRspuIds()).thenReturn(Set.of("HIDDEN"));
        var desk = product("V", "R", "桌", "标准");
        desk.setPrice(BigDecimal.TEN);
        when(catalogGateway.selectedProducts(eq("full"), eq(Set.of("V", "H")), eq(Set.of("HIDDEN")), eq(true), any())).thenReturn(Map.of("V", desk));
        var rows = catalog.selectedForFloor("F", "P", false);
        assertEquals(1, rows.size());
        assertAmount("10", rows.getFirst().getPrice());
        assertFalse(rows.getFirst().isProjectPriced());
        assertTrue(catalog.selectedForFloor("F", "P", true).isEmpty());
        verify(catalogGateway, never()).getFactoryPrices(anyString());
    }

    @Test
    void externalPublicCostsRequireSelectedVariantAndCurrentDealerCatalogAccess() {
        var rule = new OfficePricingService.Rule("P", "DEALER", new BigDecimal("1.45"), QuotationPricing.Mode.COEFFICIENT);
        when(pricing.rules(Set.of("P"))).thenReturn(Map.of("P", rule));
        when(pricing.selectedIds("F")).thenReturn(Set.of("V"));
        var desk = product("V", "R", "桌", "标准");
        var unselected = product("V2", "R", "桌", "加长");
        desk.setPrice(new BigDecimal("2250"));
        var catalog = new QuotationCatalog(catalogGateway, localProducts, links, visibility, pricing);
        var factoryRows = List.of(desk, unselected);

        when(visibility.externalProjectViewMode("DEALER")).thenReturn("none");
        assertTrue(catalog.forFloor("F", "P", factoryRows, true, false).isEmpty());
        verifyNoInteractions(catalogGateway);
        when(visibility.externalProjectViewMode("DEALER")).thenReturn("full");
        when(catalogGateway.quotationProducts(Set.of("V"))).thenReturn(Map.of("V", desk));
        when(links.hiddenForProject("DEALER")).thenReturn(Set.of("R"));
        assertTrue(catalog.forFloor("F", "P", factoryRows, true, false).isEmpty());
        verify(catalogGateway, never()).getFactoryPrices(anyString());

        when(links.hiddenForProject("DEALER")).thenReturn(Set.of());
        when(catalogGateway.getFactoryPrices("R")).thenReturn(Map.of("V", new BigDecimal("888"), "V2", new BigDecimal("999")));
        var visible = catalog.forFloor("F", "P", List.of(), true, false);
        assertEquals(1, visible.size());
        assertAmount("888", visible.getFirst().getPrice());
        when(catalogGateway.selectedProducts(eq("full"), eq(Set.of("V")), eq(Set.of()), eq(false), any())).thenReturn(Map.of("V", desk));
        assertAmount("888", catalog.selectedForFloor("F", "P", true).getFirst().getPrice());
        assertAmount("2250", desk.getPrice());
        verify(visibility, never()).resolveViewMode();
        verify(links, never()).hiddenRspuIds();
    }

    private ProjectQuotationService service() {
        QuotationCatalog catalog = new QuotationCatalog(catalogGateway, localProducts, links, visibility, pricing);
        return new ProjectQuotationService(accessService, projectMapper, quotationMapper, quotationLineMapper,
            auditService, new ProjectQuotationPreviewBuilder(floorMapper, canvasMapper, cartMapper, catalog, json),
            new ProjectQuotationDraftBuilder(floorMapper, catalog), new QuotationRecordAssembler(json),
            proposalConfirmations, floorMapper, floorLocks, links);
    }

    /** 一间楼层：清单里 2 张办公桌（空间 Z1），画布里 2 把会议椅（空间 Z2）。 */
    private void stubScenario(boolean withFactoryPrice) {
        OfficeDesignProject project = new OfficeDesignProject();
        project.setProjectId(PROJECT_ID);
        project.setName("报价测试项目");
        project.setWorkspaceId("WS-1");
        when(projectMapper.selectById(PROJECT_ID)).thenReturn(project);
        when(projectMapper.selectOne(any())).thenReturn(project);

        OfficeDesignFloor floor = new OfficeDesignFloor();
        floor.setFloorId(FLOOR_ID);
        floor.setProjectId(PROJECT_ID);
        floor.setName("1F");
        when(floorMapper.selectList(org.mockito.ArgumentMatchers.any())).thenReturn(List.of(floor));

        OfficeCart cartLine = new OfficeCart();
        cartLine.setLineId("LINE-1");
        cartLine.setProjectId(FLOOR_ID);
        cartLine.setZoneId("Z1");
        cartLine.setZoneName("开放办公区");
        cartLine.setProductId("V-DESK");
        cartLine.setQty(2);
        when(cartMapper.selectList(org.mockito.ArgumentMatchers.any())).thenReturn(List.of(cartLine));

        OfficeCanvas canvas = new OfficeCanvas();
        canvas.setProjectId(FLOOR_ID);
        canvas.setObjectsJson("""
            [{"kind":"zone","id":"Z1","name":"开放办公区"},
             {"kind":"zone","id":"Z2","name":"会议室"},
             {"kind":"furniture","id":"F-1","productId":"V-CHAIR","zoneId":"Z2"},
             {"kind":"furniture","id":"F-2","productId":"V-CHAIR","zoneId":"Z2"}]
            """);
        when(canvasMapper.selectOne(org.mockito.ArgumentMatchers.any())).thenReturn(canvas);

        when(catalogGateway.quotationProducts(org.mockito.ArgumentMatchers.anySet())).thenReturn(Map.of(
            "V-DESK", product("V-DESK", "RSPU-DESK", "办公桌", "标准款"),
            "V-CHAIR", product("V-CHAIR", "RSPU-CHAIR", "会议椅", "标准款")));
        when(catalogGateway.getFactoryPrices("RSPU-DESK"))
            .thenReturn(withFactoryPrice ? Map.of("V-DESK", new BigDecimal("194")) : Map.of());
        when(catalogGateway.getFactoryPrices("RSPU-CHAIR"))
            .thenReturn(withFactoryPrice ? Map.of("V-CHAIR", new BigDecimal("100")) : Map.of());

        when(proposalConfirmations.latest(FLOOR_ID))
            .thenReturn(new OfficeProposalConfirmationService.Status("PROP-T", 1, java.time.LocalDateTime.now(), true));
    }

    private OfficeProductDto product(String variantId, String rspuId, String name, String variant) {
        OfficeProductDto product = new OfficeProductDto();
        product.setId(variantId);
        product.setVariantId(variantId);
        product.setRspuId(rspuId);
        product.setName(name);
        product.setVariant(variant);
        product.setPrice(new BigDecimal("588"));
        return product;
    }

    private void assertOfficeCostBasisHidden(ProjectQuotationRecordDto record) {
        assertNull(record.getPricingMode());
        assertNull(record.getPricingValue());
        assertNull(record.getLines().getFirst().getFactoryPrice());
        assertEquals(1, record.getLineCount());
        assertEquals(0, record.getMissingPriceLines());
    }

    private void assertAmount(String expected, BigDecimal actual) {
        assertNotNull(actual);
        assertEquals(0, new BigDecimal(expected).compareTo(actual), "期望 " + expected + "，实际 " + actual);
    }
    @Test void previewBindsRowsAndConfirmationWhileHoldingFloorLock() {
        stubScenario(true);
        var result = service().preview(PROJECT_ID, "COEFFICIENT", new BigDecimal("1.25"));
        assertEquals(Map.of(FLOOR_ID, "PROP-T"), result.getProposalConfirmationIds());
        var order = org.mockito.Mockito.inOrder(floorLocks, canvasMapper, proposalConfirmations);
        order.verify(floorLocks).lockWorkspace(FLOOR_ID);
        order.verify(canvasMapper).selectOne(any());
        order.verify(proposalConfirmations).latest(FLOOR_ID);
    }
    @Test void confirmRejectsDraftAfterDifferentProposalConfirmed() {
        stubScenario(true);
        var frozen = request("COEFFICIENT", "1.25", "0", "0", List.of(confirmLine("V-DESK", 2, "300")));
        service().previewConfirmation(PROJECT_ID, frozen);
        when(proposalConfirmations.latest(FLOOR_ID)).thenReturn(
            new OfficeProposalConfirmationService.Status("PROP-NEW", 9, LocalDateTime.now(), true));
        assertThrows(BusinessException.class, () -> service().confirm(PROJECT_ID, frozen));
        verify(quotationMapper, never()).insert(any(OfficeQuotation.class));
    }
    @Test void confirmRejectsMissingSourceAndLocksBeforeCheckingAndWriting() {
        stubScenario(true);
        var frozen = request("COEFFICIENT", "1.25", "0", "0", List.of(confirmLine("V-DESK", 2, "300")));
        frozen.setProposalConfirmationIds(Map.of());
        assertThrows(BusinessException.class, () -> service().confirm(PROJECT_ID, frozen));
        frozen.setProposalConfirmationIds(Map.of(FLOOR_ID, "PROP-T"));
        service().confirm(PROJECT_ID, frozen);
        var order = org.mockito.Mockito.inOrder(floorLocks, proposalConfirmations, quotationMapper);
        order.verify(floorLocks).lockWorkspace(FLOOR_ID);
        order.verify(proposalConfirmations).latest(FLOOR_ID);
        order.verify(floorLocks).lockWorkspace(FLOOR_ID);
        order.verify(proposalConfirmations).latest(FLOOR_ID);
        order.verify(quotationMapper).insert(org.mockito.ArgumentMatchers.argThat((OfficeQuotation q) -> q.getProposalConfirmationsJson().contains("PROP-T")));
    }
    @Test void floorLocksHaveStableOrderForMultiFloorQuotation() {
        stubScenario(true);
        var z = new OfficeDesignFloor(); z.setFloorId("Z");
        var a = new OfficeDesignFloor(); a.setFloorId("A");
        when(floorMapper.selectList(any())).thenReturn(List.of(z, a));
        // Missing source rows can fail later; all floor locks must already be held in the same order.
        try { service().confirm(PROJECT_ID, request("COEFFICIENT", "1.25", "0", "0", List.of(confirmLine("V-DESK", 2, "300")))); }
        catch (BusinessException expected) { }
        var order = org.mockito.Mockito.inOrder(floorLocks);
        order.verify(floorLocks).lockWorkspace("A");
        order.verify(floorLocks).lockWorkspace("Z");
    }

}

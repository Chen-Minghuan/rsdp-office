package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.GlobalExceptionHandler;
import com.rsdp.officeproduct.importer.office.controller.OfficeController;
import com.rsdp.officeproduct.importer.office.dto.CanvasDto;
import com.rsdp.officeproduct.importer.office.dto.CartItemDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class OfficeWorkspaceControllerTest {
    private final OfficeProposalConfirmationService confirmations = mock(OfficeProposalConfirmationService.class);

    private OfficeController controller(OfficeService office, OfficeProjectAccessService access) {
        return new OfficeController(office, access, mock(OfficeModuleRecommendationService.class),
            mock(OfficeSpaceReviewService.class), confirmations);
    }

    @Test
    void selectedProductsRequireAFloorAndDoNotChangeDefaultCatalog() throws Exception {
        var office = mock(OfficeService.class);
        var mvc = MockMvcBuilders.standaloneSetup(controller(office, mock(OfficeProjectAccessService.class)))
            .setControllerAdvice(new GlobalExceptionHandler()).build();
        mvc.perform(get("/api/v1/office/products").param("selectedOnly", "true")).andExpect(jsonPath("$.code").value(400));
        verifyNoInteractions(office);
        mvc.perform(get("/api/v1/office/products").param("floorId", "F").param("selectedOnly", "true"))
            .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"));
        verify(office).listSelectedFloorProducts("F");
        mvc.perform(get("/api/v1/office/products").param("floorId", "F")).andExpect(status().isOk());
        verify(office).listFloorProducts("F");
        verifyNoMoreInteractions(office);
    }

    @Test
    void legacyProjectProfileRoutesAreRemoved() throws Exception {
        var office = mock(OfficeService.class);
        var mvc = MockMvcBuilders.standaloneSetup(controller(office, mock(OfficeProjectAccessService.class))).build();
        mvc.perform(get("/api/v1/office/projects/P")).andExpect(status().isNotFound());
        mvc.perform(put("/api/v1/office/projects/P").contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isNotFound());
        verifyNoInteractions(office);
    }

    @Test
    void canvasCanBeSavedWithoutCreatingAProjectProfile() throws Exception {
        var office = mock(OfficeService.class);
        var saved = new CanvasDto(); saved.setProjectId("P"); saved.setRevision(1);
        when(office.saveCanvas(any())).thenReturn(saved);
        var mvc = MockMvcBuilders.standaloneSetup(controller(office, mock(OfficeProjectAccessService.class))).build();
        mvc.perform(put("/api/v1/office/projects/P/canvas").contentType(MediaType.APPLICATION_JSON)
                .content("{\"revision\":1,\"mode\":\"overview\",\"objects\":[],\"files\":[],\"blank\":true}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.data.projectId").value("P"));
        verify(office).saveCanvas(argThat(request -> "P".equals(request.getProjectId()) && request.getRevision() == 1));
        verifyNoMoreInteractions(office);
    }

    @Test
    void customerCommentUsesFloorAndZoneWithExplicitNullForRemoval() throws Exception {
        var office = mock(OfficeService.class);
        var saved = new CanvasDto();
        saved.setProjectId("F1");
        saved.setRevision(8);
        when(office.saveCustomerComment(eq("F1"), eq("Z1"), any())).thenReturn(saved);
        var mvc = MockMvcBuilders.standaloneSetup(controller(office, mock(OfficeProjectAccessService.class))).build();

        mvc.perform(put("/api/v1/office/floors/F1/spaces/Z1/customer-comment").contentType(MediaType.APPLICATION_JSON)
                .content("{\"baseCanvasRevision\":7,\"schemeToken\":\"TOKEN\",\"customerComment\":null}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.data.revision").value(8));
        verify(office).saveCustomerComment(eq("F1"), eq("Z1"), argThat(request -> request.baseCanvasRevision() == 7
            && "TOKEN".equals(request.schemeToken()) && (request.customerComment() == null || request.customerComment().isNull())));

        mvc.perform(put("/api/v1/office/floors/F1/spaces/Z1/customer-comment").contentType(MediaType.APPLICATION_JSON)
                .content("{\"baseCanvasRevision\":7,\"schemeToken\":\"TOKEN\"}"))
            .andExpect(status().isBadRequest());
        verifyNoMoreInteractions(office);
    }

    @Test
    void proposalExportRequiresExportProjectPermission() throws Exception {
        var office = mock(OfficeService.class);
        var access = mock(OfficeProjectAccessService.class);
        doThrow(new AccessDeniedException("无权执行该项目操作"))
            .when(access).requireFloorPermission("F1", OfficeProjectPermission.EXPORT_PROJECT);
        var mvc = MockMvcBuilders.standaloneSetup(controller(office, access))
            .setControllerAdvice(new GlobalExceptionHandler()).build();

        mvc.perform(post("/api/v1/office/projects/F1/proposal/export"))
            .andExpect(jsonPath("$.code").value(403));
        mvc.perform(get("/api/v1/office/projects/F1/proposal/export-preview"))
            .andExpect(jsonPath("$.code").value(403));
        // 拒绝时不读购物车、不产出 CSV（后端真实校验，而非仅 UI 禁用按钮）
        verifyNoInteractions(office, confirmations);
    }

    @Test
    void proposalExportStreamsCsvForAuthorizedMember() throws Exception {
        var office = mock(OfficeService.class);
        var access = mock(OfficeProjectAccessService.class);
        var item = new CartItemDto();
        item.setZoneName("开放办公区");
        item.setProductId("P-1");
        item.setQty(2);
        var product = new OfficeProductDto();
        product.setId("P-1");
        product.setName("工位桌");
        product.setVariant("1200x600");
        product.setPrice(new BigDecimal("500"));
        when(office.proposalCsv("F1")).thenReturn(ProposalCsvBuilder.build(List.of(item), List.of(product)));
        var mvc = MockMvcBuilders.standaloneSetup(controller(office, access))
            .setControllerAdvice(new GlobalExceptionHandler()).build();

        mvc.perform(post("/api/v1/office/projects/F1/proposal/export"))
            .andExpect(status().isOk())
            .andExpect(content().contentTypeCompatibleWith("text/csv;charset=utf-8"))
            .andExpect(content().string(org.hamcrest.Matchers.containsString("空间区域,演示商品ID,商品名称,规格,数量,参考单价,参考小计")))
            .andExpect(content().string(org.hamcrest.Matchers.containsString("\"开放办公区\",\"P-1\",\"工位桌\",\"1200x600\",2,500,1000")));
        // 校验的是 EXPORT_PROJECT 位而非 EDIT
        verify(access).requireFloorPermission("F1", OfficeProjectPermission.EXPORT_PROJECT);
    }

    @Test
    void proposalExportMergesSameSpaceVariantAndAddsSpaceSubtotals() throws Exception {
        var office = mock(OfficeService.class);
        var access = mock(OfficeProjectAccessService.class);
        var cart = List.of(
            cartItem("OPEN", "开放办公区", "D-1", 1),
            cartItem("OPEN", "开放办公区", "D-1", 1),
            cartItem("BAR", "吧区", "C-1", 4),
            cartItem("BAR", "吧区", "D-1", 1)
        );
        var desk = new OfficeProductDto();
        desk.setId("D-1");
        desk.setName("职员台");
        desk.setVariant("1200x600");
        desk.setPrice(new BigDecimal("500"));
        var chair = new OfficeProductDto();
        chair.setId("C-1");
        chair.setName("吧椅");
        chair.setVariant("标准");
        chair.setPrice(new BigDecimal("100"));
        when(office.proposalCsv("F1")).thenReturn(ProposalCsvBuilder.build(cart, List.of(desk, chair)));
        var mvc = MockMvcBuilders.standaloneSetup(controller(office, access))
            .setControllerAdvice(new GlobalExceptionHandler()).build();

        mvc.perform(post("/api/v1/office/projects/F1/proposal/export"))
            .andExpect(status().isOk())
            .andExpect(content().string(org.hamcrest.Matchers.containsString(
                "\"开放办公区\",\"D-1\",\"职员台\",\"1200x600\",2,500,1000\r\n")))
            .andExpect(content().string(org.hamcrest.Matchers.containsString(
                "\"开放办公区合计\",\"\",\"\",\"\",\"\",\"\",1000\r\n")))
            .andExpect(content().string(org.hamcrest.Matchers.containsString(
                "\"吧区\",\"C-1\",\"吧椅\",\"标准\",4,100,400\r\n")))
            .andExpect(content().string(org.hamcrest.Matchers.containsString(
                "\"\",\"D-1\",\"职员台\",\"1200x600\",1,500,500\r\n")))
            .andExpect(content().string(org.hamcrest.Matchers.containsString(
                "\"吧区合计\",\"\",\"\",\"\",\"\",\"\",900\r\n")))
            .andExpect(content().string(org.hamcrest.Matchers.containsString(
                "\"商品合计\",\"\",\"\",\"\",\"\",\"\",1900\r\n")));
    }

    @Test
    void proposalExportPreviewReturnsServerResolvedRowsAndTotal() throws Exception {
        var office = mock(OfficeService.class);
        var access = mock(OfficeProjectAccessService.class);
        when(office.proposalCsvPreview("F1")).thenReturn(new ProposalCsvBuilder.Preview(List.of(
            new ProposalCsvBuilder.Group("开放办公区", List.of(
                new ProposalCsvBuilder.Row("P-2", "职员台", "1600x800", 1,
                    new BigDecimal("3230"), new BigDecimal("3230"))
            ), new BigDecimal("3230"))
        ), new BigDecimal("3230")));
        when(confirmations.latest("F1")).thenReturn(confirmation("PROP-F1"));
        var mvc = MockMvcBuilders.standaloneSetup(controller(office, access))
            .setControllerAdvice(new GlobalExceptionHandler()).build();

        mvc.perform(get("/api/v1/office/projects/F1/proposal/export-preview").param("confirmationId", "PROP-F1"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.total").value(3230))
            .andExpect(jsonPath("$.data.groups[0].rows[0].name").value("职员台"))
            .andExpect(jsonPath("$.data.groups[0].rows[0].variant").value("1600x800"))
            .andExpect(jsonPath("$.data.groups[0].rows[0].subtotal").value(3230));
        verify(access).requireFloorPermission("F1", OfficeProjectPermission.EXPORT_PROJECT);
    }

    @Test
    void proposalCsvRejectsConfirmationFromAnotherFloorAndDoesNotWriteAnOutdatedDownload() throws Exception {
        var office = mock(OfficeService.class);
        var mvc = MockMvcBuilders.standaloneSetup(controller(office, mock(OfficeProjectAccessService.class)))
            .setControllerAdvice(new GlobalExceptionHandler()).build();
        when(confirmations.latest("F2")).thenReturn(confirmation("PROP-F2"));
        mvc.perform(get("/api/v1/office/projects/F2/proposal/export-preview").param("confirmationId", "PROP-F1"))
            .andExpect(jsonPath("$.code").value(409));
        verifyNoInteractions(office);

        when(confirmations.latest("F1")).thenReturn(confirmation("PROP-F1"), confirmation("PROP-UPDATED"));
        when(office.proposalCsv("F1")).thenReturn("old csv");
        mvc.perform(post("/api/v1/office/projects/F1/proposal/export").param("confirmationId", "PROP-F1"))
            .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
            .andExpect(header().doesNotExist("Content-disposition"))
            .andExpect(jsonPath("$.code").value(409));
    }

    private static OfficeProposalConfirmationService.Status confirmation(String id) {
        return new OfficeProposalConfirmationService.Status(id, 7, LocalDateTime.of(2026, 12, 14, 0, 0), true);
    }

    private static CartItemDto cartItem(String zoneId, String zoneName, String productId, int qty) {
        var item = new CartItemDto();
        item.setZoneId(zoneId);
        item.setZoneName(zoneName);
        item.setProductId(productId);
        item.setQty(qty);
        return item;
    }
}

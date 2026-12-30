package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.Bundle;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.RenderSave;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.SavedItem;
import com.rsdp.officeproduct.importer.office.entity.OfficeProductBundleRender;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProductBundleMapper;
import com.rsdp.officeproduct.importer.service.MiniMaxImageClient;
import com.rsdp.officeproduct.importer.service.QwenImageClient;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class OfficeProductBundleRenderServiceTest {
    private final OfficeProductBundleMapper mapper = mock(OfficeProductBundleMapper.class);
    private final OfficeProductBundleService bundles = mock(OfficeProductBundleService.class);
    private final RenderProductReferences references = mock(RenderProductReferences.class);
    private final QwenImageClient qwen = mock(QwenImageClient.class);
    private final MiniMaxImageClient miniMax = mock(MiniMaxImageClient.class);
    private final RenderPreviewFiles files = mock(RenderPreviewFiles.class);
    private final RenderProperties properties = mock(RenderProperties.class);
    private final ObjectMapper json = new ObjectMapper();
    private final OfficeProductBundleRenderService service = new OfficeProductBundleRenderService(
        mapper, bundles, references, qwen, miniMax, files, properties, json);

    @Test
    void createSubmitsRealProductBoardAndSameChangeDoesNotSubmitTwice() throws Exception {
        Bundle bundle = bundle(5);
        when(bundles.requireOwned("B1")).thenReturn(bundle);
        when(bundles.currentUserId()).thenReturn("U1");
        when(properties.getModel()).thenReturn("qwen-image-3.0");
        when(qwen.available()).thenReturn(true);
        when(mapper.reserveRender(any())).thenReturn(1);
        when(mapper.markSubmitting(any())).thenReturn(1);
        when(mapper.updateRender(any())).thenReturn(1);
        when(references.prepareStandalone(any())).thenReturn(new RenderProductReferences.Prepared(
            List.of(new byte[]{1, 2}), JsonNodeFactory.instance.arrayNode(), "PRODUCT BOARD"));
        when(qwen.submit(anyString(), anyList(), anyString(), any())).thenReturn(json.readTree(
            "{\"output\":{\"task_id\":\"TASK-1\"},\"request_id\":\"REQ-1\"}"));
        RenderSave request = request(5);

        var result = service.create("B1", request);

        assertEquals("PENDING", result.status());
        assertEquals("自然光洽谈区", result.prompt(), "接口返回用户提示词而非完整供应商提示词");
        ArgumentCaptor<OfficeProductBundleRender> saved = ArgumentCaptor.forClass(OfficeProductBundleRender.class);
        verify(mapper, atLeastOnce()).updateRender(saved.capture());
        OfficeProductBundleRender row = saved.getValue();
        assertEquals("TASK-1", row.getProviderTaskId());
        assertTrue(row.getPrompt().contains("自然光洽谈区"));
        assertTrue(row.getPrompt().contains("PRODUCT BOARD"));
        verify(qwen, times(1)).submit(anyString(), anyList(), anyString(), any());

        when(mapper.findRender("B1", "U1")).thenReturn(row);
        row.setStatus("SUBMITTING");
        row.setUpdatedAt(LocalDateTime.now());
        var repeated = service.create("B1", request);
        assertEquals("SUBMITTING", repeated.status());
        verify(qwen, times(1)).submit(anyString(), anyList(), anyString(), any());

        row.setStatus("SUCCEEDED");
        when(bundles.requireOwned("B1")).thenReturn(bundle(6));
        assertFalse(service.get("B1").stale(), "只增加 revision 的重命名不会使商品效果图失效");
    }

    @Test
    void staleRevisionIsRejectedBeforeProviderOrProductUnderstanding() {
        when(bundles.requireOwned("B1")).thenReturn(bundle(5));

        assertThrows(BusinessException.class, () -> service.create("B1", request(4)));
        verifyNoInteractions(references, qwen, miniMax);
        verify(mapper, never()).reserveRender(any());
    }

    @Test
    void providerConfigurationFailsBeforeProductUnderstanding() {
        when(bundles.requireOwned("B1")).thenReturn(bundle(5));
        when(bundles.currentUserId()).thenReturn("U1");
        when(properties.getModel()).thenReturn("qwen-image-3.0");
        when(qwen.available()).thenReturn(false);
        when(miniMax.available()).thenReturn(false);
        doThrow(new BusinessException("missing key")).when(qwen).requireConfigured("qwen-image-3.0");

        assertThrows(BusinessException.class, () -> service.create("B1", request(5)));
        verifyNoInteractions(references);
        verify(mapper, never()).reserveRender(any());
    }

    @Test
    void getMarksOldImageStaleAndClearRejectsActiveJob() {
        Bundle bundle = bundle(6);
        when(bundles.requireOwned("B1")).thenReturn(bundle);
        when(bundles.currentUserId()).thenReturn("U1");
        OfficeProductBundleRender row = row("SUCCEEDED", 5);
        row.setImageUrl("/uploads/render-previews/BPRE-1.png");
        when(mapper.findRender("B1", "U1")).thenReturn(row);

        var stale = service.get("B1");
        assertTrue(stale.stale());
        assertNotNull(stale.imageUrl());

        row.setStatus("PENDING");
        row.setModel("MiniMax-H3-Image");
        assertThrows(BusinessException.class, () -> service.clear("B1"));
        verify(mapper, never()).clearRender(anyString(), anyString());
    }

    @Test
    void invalidOrEmptyCombinationCannotStartRender() {
        Bundle empty = new Bundle("B1", "组合", 1, List.of(), false, List.of());
        when(bundles.requireOwned("B1")).thenReturn(empty);
        assertThrows(BusinessException.class, () -> service.create("B1", request(1)));

        Bundle withInvalid = new Bundle("B1", "组合", 1, List.of(
            new SavedItem("P1", "V1", 1, "失效商品", "规格", null, false, null)), false, List.of());
        when(bundles.requireOwned("B1")).thenReturn(withInvalid);
        assertThrows(BusinessException.class, () -> service.create("B1", request(1)));
        verifyNoInteractions(references, qwen, miniMax);
    }

    @Test
    void concurrentSameChangeRecoversTheReservedTask() {
        Bundle bundle = bundle(5);
        when(bundles.requireOwned("B1")).thenReturn(bundle);
        when(bundles.currentUserId()).thenReturn("U1");
        when(properties.getModel()).thenReturn("qwen-image-3.0");
        when(qwen.available()).thenReturn(true);
        OfficeProductBundleRender[] reserved = new OfficeProductBundleRender[1];
        when(mapper.reserveRender(any())).thenAnswer(invocation -> {
            reserved[0] = invocation.getArgument(0);
            reserved[0].setStatus("PREPARING");
            reserved[0].setCreatedAt(LocalDateTime.now());
            reserved[0].setUpdatedAt(LocalDateTime.now());
            return 0;
        });
        when(mapper.findRender("B1", "U1")).thenAnswer(invocation -> reserved[0]);

        var result = service.create("B1", request(5));

        assertEquals("PREPARING", result.status());
        assertEquals(reserved[0].getRenderId(), result.renderId());
        verifyNoInteractions(references, miniMax);
        verify(qwen, never()).submit(anyString(), anyList(), anyString(), any());
    }

    @Test
    void stalePreparingTaskCannotSubmitBillableRequest() throws Exception {
        Bundle bundle = bundle(5);
        when(bundles.requireOwned("B1")).thenReturn(bundle);
        when(bundles.currentUserId()).thenReturn("U1");
        when(properties.getModel()).thenReturn("qwen-image-3.0");
        when(qwen.available()).thenReturn(true);
        when(mapper.reserveRender(any())).thenReturn(1);
        when(mapper.updateRender(any())).thenReturn(0);
        when(references.prepareStandalone(any())).thenReturn(new RenderProductReferences.Prepared(
            List.of(new byte[]{1, 2}), JsonNodeFactory.instance.arrayNode(), "PRODUCT BOARD"));

        var result = service.create("B1", request(5));

        assertEquals("FAILED", result.status());
        assertTrue(result.errorMessage().contains("任务已变化"));
        verify(qwen, never()).submit(anyString(), anyList(), anyString(), any());
        verify(miniMax, never()).execute(any());
    }

    @Test
    void providerSubmissionFailureRequiresManualReconciliation() throws Exception {
        Bundle bundle = bundle(5);
        when(bundles.requireOwned("B1")).thenReturn(bundle);
        when(bundles.currentUserId()).thenReturn("U1");
        when(properties.getModel()).thenReturn("qwen-image-3.0");
        when(qwen.available()).thenReturn(true);
        when(mapper.reserveRender(any())).thenReturn(1);
        when(mapper.markSubmitting(any())).thenReturn(1);
        when(mapper.updateRender(any())).thenReturn(1);
        when(references.prepareStandalone(any())).thenReturn(new RenderProductReferences.Prepared(
            List.of(new byte[]{1, 2}), JsonNodeFactory.instance.arrayNode(), "PRODUCT BOARD"));
        when(qwen.submit(anyString(), anyList(), anyString(), any())).thenThrow(new BusinessException("timeout"));

        var result = service.create("B1", request(5));

        assertEquals("FAILED", result.status());
        assertTrue(result.errorMessage().contains("提交结果未知"));
        assertTrue(result.errorMessage().contains("核对"));
    }

    private Bundle bundle(int revision) {
        return new Bundle("B1", "洽谈组合", revision, List.of(
            new SavedItem("P1", "V1", 2, "沙发", "三人位", "/uploads/images/p1.png", true, BigDecimal.TEN)), false, List.of());
    }

    private RenderSave request(int revision) {
        return new RenderSave("CLIENT-1", revision, "自然光洽谈区", "natural", "wide", "soft");
    }

    private OfficeProductBundleRender row(String status, int revision) {
        OfficeProductBundleRender row = new OfficeProductBundleRender();
        row.setRenderId("BPRE-1"); row.setBundleId("B1"); row.setUserId("U1");
        row.setClientChangeId("CLIENT-1"); row.setBundleRevision(revision); row.setStatus(status);
        row.setStyle("natural"); row.setAngle("wide"); row.setLighting("soft"); row.setInstructions("自然光洽谈区");
        row.setCreatedAt(LocalDateTime.now()); row.setUpdatedAt(LocalDateTime.now());
        return row;
    }
}

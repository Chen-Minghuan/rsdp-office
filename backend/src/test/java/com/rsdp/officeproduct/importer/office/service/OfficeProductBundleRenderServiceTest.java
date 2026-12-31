package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.Bundle;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.RenderSave;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.SavedItem;
import com.rsdp.officeproduct.importer.office.entity.OfficeProductBundleRender;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProductBundleMapper;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Capabilities;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.ExecutionMode;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Extension;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Option;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.PromptProtocol;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Settings;
import com.rsdp.officeproduct.importer.service.render.RenderImageModelResolver;
import com.rsdp.officeproduct.importer.service.render.RenderTaskScheduler;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class OfficeProductBundleRenderServiceTest {
    private static final String QWEN = "qwen-image-3.0";
    private static final Capabilities REMOTE_CAPABILITIES = new Capabilities(
        false, false, false, true, true, Extension.DIRECT, true, 3);
    private static final Option REMOTE_OPTION = new Option(
        QWEN, "百炼", "dashscope", null, REMOTE_CAPABILITIES, ExecutionMode.REMOTE_ASYNC, false, false);
    private static final Settings REMOTE_SETTINGS = new Settings(REMOTE_OPTION, QWEN,
        new Connection("https://dashscope.aliyuncs.com/api/v1", "key"), true, "", Set.of(),
        new PromptProtocol(false, true, Integer.MAX_VALUE));
    private static final String MINIMAX = "MiniMax-H3-Image";
    private static final Capabilities LOCAL_CAPABILITIES = new Capabilities(
        true, true, true, false, false, Extension.AUTOMATIC, false, 3);
    private static final Option LOCAL_OPTION = new Option(
        MINIMAX, "MiniMax", "minimax", null, LOCAL_CAPABILITIES, ExecutionMode.LOCAL_SYNC, false, false);
    private static final Settings LOCAL_SETTINGS = new Settings(LOCAL_OPTION, MINIMAX,
        new Connection("https://api.minimax.cn/v1", "key"), true, "", Set.of(),
        new PromptProtocol(false, false, 32_000));

    private final OfficeProductBundleMapper mapper = mock(OfficeProductBundleMapper.class);
    private final OfficeProductBundleService bundles = mock(OfficeProductBundleService.class);
    private final RenderProductReferences references = mock(RenderProductReferences.class);
    private final RenderImageModelResolver models = mock(RenderImageModelResolver.class);
    private final RenderTaskScheduler scheduler = mock(RenderTaskScheduler.class);
    private final RenderImageModel client = mock(RenderImageModel.class);
    private final RenderPreviewFiles files = mock(RenderPreviewFiles.class);
    private final ObjectMapper json = new ObjectMapper();
    private final OfficeProductBundleRenderService service = new OfficeProductBundleRenderService(
        mapper, bundles, references, models, scheduler, files, json);

    @Test
    void createSubmitsRealProductBoardAndSameChangeDoesNotSubmitTwice() throws Exception {
        Bundle bundle = bundle(5);
        when(bundles.requireOwned("B1")).thenReturn(bundle);
        when(bundles.currentUserId()).thenReturn("U1");
        useRemoteModel();
        when(mapper.reserveRender(any())).thenReturn(1);
        when(mapper.markSubmitting(any())).thenReturn(1);
        when(mapper.updateRender(any(), anyString())).thenReturn(1);
        when(references.prepareStandalone(any())).thenReturn(prepared());
        when(client.submit(any())).thenReturn(RenderImageModel.Result.accepted("TASK-1", "REQ-1"));
        RenderSave request = request(5);

        var result = service.create("B1", request);

        assertEquals("PENDING", result.status());
        assertEquals("自然光洽谈区", result.prompt(), "接口返回用户提示词而非完整供应商提示词");
        ArgumentCaptor<OfficeProductBundleRender> saved = ArgumentCaptor.forClass(OfficeProductBundleRender.class);
        verify(mapper, atLeastOnce()).updateRender(saved.capture(), anyString());
        OfficeProductBundleRender row = saved.getValue();
        assertEquals("TASK-1", row.getProviderTaskId());
        assertTrue(row.getPrompt().contains("自然光洽谈区"));
        assertTrue(row.getPrompt().contains("商品外观约束"));
        assertEquals("dashscope", json.readTree(row.getManifestJson()).at("/modelRoute/format").asText());
        ArgumentCaptor<RenderImageModel.Request> submitted = ArgumentCaptor.forClass(RenderImageModel.Request.class);
        verify(client, times(1)).submit(submitted.capture());
        assertEquals(RenderImageModel.Purpose.BUNDLE, submitted.getValue().purpose());
        assertArrayEquals(new byte[]{1, 2}, submitted.getValue().references().get(0));
        assertTrue(submitted.getValue().options().promptExtend());

        when(mapper.findRender("B1", "U1")).thenReturn(row);
        row.setStatus("SUBMITTING");
        row.setUpdatedAt(LocalDateTime.now());
        var repeated = service.create("B1", request);
        assertEquals("SUBMITTING", repeated.status());
        verify(client, times(1)).submit(any());

        row.setStatus("SUCCEEDED");
        when(bundles.requireOwned("B1")).thenReturn(bundle(6));
        assertFalse(service.get("B1").stale(), "只增加 revision 的重命名不会使商品效果图失效");
    }

    @Test
    void missingModelIsRejectedBeforeProviderOrProductUnderstanding() {
        when(bundles.requireOwned("B1")).thenReturn(bundle(5));
        useRemoteModel();
        when(models.requestedId(org.mockito.ArgumentMatchers.isNull())).thenThrow(new BusinessException("请先选择生图模型"));

        var error = assertThrows(BusinessException.class, () -> service.create("B1",
            new RenderSave("CLIENT-1", 5, null, "自然光洽谈区", "natural", "wide", "soft")));

        assertEquals("请先选择生图模型", error.getMessage());
        verify(models, never()).resolve(anyString());
        verifyNoInteractions(references, scheduler);
        verify(mapper, never()).reserveRender(any());
    }

    @Test
    void modelOptionsExposeAvailableModelsWithoutSelectingOne() {
        var options = new RenderImageModelResolver.Options(List.of(QWEN, MINIMAX), List.of());
        when(models.options()).thenReturn(options);

        assertSame(options, service.modelOptions());
    }

    @Test
    void staleRevisionIsRejectedBeforeProviderOrProductUnderstanding() {
        when(bundles.requireOwned("B1")).thenReturn(bundle(5));

        assertThrows(BusinessException.class, () -> service.create("B1", request(4)));
        verifyNoInteractions(references, models, scheduler);
        verify(mapper, never()).reserveRender(any());
    }

    @Test
    void providerConfigurationFailsBeforeProductUnderstanding() {
        when(bundles.requireOwned("B1")).thenReturn(bundle(5));
        when(bundles.currentUserId()).thenReturn("U1");
        useRemoteModel();
        doThrow(new BusinessException("missing key")).when(client).requireConfigured();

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
        row.setModel(MINIMAX);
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
        verifyNoInteractions(references, models, scheduler);
    }

    @Test
    void concurrentSameChangeRecoversTheReservedTask() {
        Bundle bundle = bundle(5);
        when(bundles.requireOwned("B1")).thenReturn(bundle);
        when(bundles.currentUserId()).thenReturn("U1");
        useRemoteModel();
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
        verifyNoInteractions(references, scheduler);
        verify(client, never()).submit(any());
    }

    @Test
    void stalePreparingTaskCannotSubmitBillableRequest() throws Exception {
        Bundle bundle = bundle(5);
        when(bundles.requireOwned("B1")).thenReturn(bundle);
        when(bundles.currentUserId()).thenReturn("U1");
        useRemoteModel();
        when(mapper.reserveRender(any())).thenReturn(1);
        when(mapper.updateRender(any(), eq("PREPARING"))).thenReturn(1);
        when(references.prepareStandalone(any())).thenReturn(prepared());

        var result = service.create("B1", request(5));

        assertEquals("FAILED", result.status());
        assertTrue(result.errorMessage().contains("任务已变化"));
        verify(client, never()).submit(any());
        verify(scheduler, never()).schedule(anyString(), anyString(), anyLong(), any(), any());
    }

    @Test
    void providerSubmissionFailureRequiresManualReconciliation() throws Exception {
        Bundle bundle = bundle(5);
        when(bundles.requireOwned("B1")).thenReturn(bundle);
        when(bundles.currentUserId()).thenReturn("U1");
        useRemoteModel();
        when(mapper.reserveRender(any())).thenReturn(1);
        when(mapper.markSubmitting(any())).thenReturn(1);
        when(mapper.updateRender(any(), anyString())).thenReturn(1);
        when(references.prepareStandalone(any())).thenReturn(prepared());
        when(client.submit(any())).thenThrow(new BusinessException("timeout"));

        var result = service.create("B1", request(5));

        assertEquals("FAILED", result.status());
        assertTrue(result.errorMessage().contains("提交结果未知"));
        assertTrue(result.errorMessage().contains("核对"));
    }

    @Test
    void localModelUsesSharedSchedulerWithoutBlockingCreate() throws Exception {
        Bundle bundle = bundle(5);
        when(bundles.requireOwned("B1")).thenReturn(bundle);
        when(bundles.currentUserId()).thenReturn("U1");
        useLocalModel();
        when(mapper.reserveRender(any())).thenReturn(1);
        when(mapper.markSubmitting(any())).thenReturn(1);
        when(mapper.updateRender(any(), anyString())).thenReturn(1);
        when(references.prepareStandalone(any())).thenReturn(prepared());
        Runnable[] task = new Runnable[1];
        when(scheduler.schedule(anyString(), anyString(), anyLong(), any(), any())).thenAnswer(invocation -> {
            task[0] = invocation.getArgument(3);
            return true;
        });

        var reserved = service.create("B1", request(MINIMAX, 5));

        assertEquals("PREPARING", reserved.status());
        assertNotNull(task[0]);
        verify(client, never()).submit(any());
        when(client.submit(any())).thenReturn(RenderImageModel.Result.generated("REQ-LOCAL", new byte[]{3, 4}, null));
        when(files.savePngResult(anyString(), any())).thenReturn("/uploads/render-previews/BPRE-local.png");
        task[0].run();

        ArgumentCaptor<OfficeProductBundleRender> saved = ArgumentCaptor.forClass(OfficeProductBundleRender.class);
        verify(mapper, atLeastOnce()).updateRender(saved.capture(), anyString());
        assertEquals("SUCCEEDED", saved.getValue().getStatus());
        assertEquals("REQ-LOCAL", saved.getValue().getProviderRequestId());
        assertEquals("/uploads/render-previews/BPRE-local.png", saved.getValue().getImageUrl());
        verify(scheduler).schedule(eq(MINIMAX), anyString(), anyLong(), any(), any());
    }

    @Test
    void pollUsesSubmittedModelRouteAndDownloadsWithoutResubmitting() throws Exception {
        Bundle bundle = bundle(5);
        when(bundles.requireOwned("B1")).thenReturn(bundle);
        when(bundles.currentUserId()).thenReturn("U1");
        OfficeProductBundleRender row = row("PENDING", 5);
        row.setModel(QWEN);
        row.setProviderBaseUrl(REMOTE_SETTINGS.connection().baseUrl());
        row.setProviderTaskId("TASK-1");
        row.setManifestJson("{\"modelRoute\":{\"format\":\"dashscope\",\"modelName\":\"qwen-image-3.0\"}}");
        when(mapper.findRender("B1", "U1")).thenReturn(row);
        when(models.polling(eq(QWEN), eq(REMOTE_SETTINGS.connection().baseUrl()), any())).thenReturn(client);
        when(client.poll("TASK-1", RenderImageModel.Purpose.BUNDLE)).thenReturn(RenderImageModel.Result.polled(
            "SUCCEEDED", "REQ-2", "https://cdn.example.com/result.png"));
        when(mapper.updateRender(any(), anyString())).thenReturn(1);
        when(client.download(eq(files), anyString(), eq("https://cdn.example.com/result.png")))
            .thenReturn("/uploads/render-previews/BPRE-1.png");

        var result = service.get("B1");

        assertEquals("SUCCEEDED", result.status());
        assertNotNull(result.imageUrl());
        assertEquals("REQ-2", row.getProviderRequestId());
        ArgumentCaptor<JsonNode> route = ArgumentCaptor.forClass(JsonNode.class);
        verify(models).polling(eq(QWEN), eq(REMOTE_SETTINGS.connection().baseUrl()), route.capture());
        assertEquals("dashscope", route.getValue().path("format").asText());
        verify(client, never()).submit(any());
    }

    @Test
    void queuedRenderCannotSubmitAfterBundleWasDeletedOrEdited() {
        when(bundles.requireOwned("B1")).thenReturn(bundle(5));
        when(bundles.currentUserId()).thenReturn("U1");
        useLocalModel();
        when(mapper.reserveRender(any())).thenReturn(1);
        when(mapper.markSubmitting(any())).thenReturn(0);
        when(references.prepareStandalone(any())).thenReturn(prepared());
        when(scheduler.schedule(anyString(), anyString(), anyLong(), any(), any())).thenReturn(true);

        assertEquals("PREPARING", service.create("B1", request(MINIMAX, 5)).status());
        verify(mapper, never()).markSubmitting(any());
        var task = ArgumentCaptor.forClass(Runnable.class);
        verify(scheduler).schedule(eq(MINIMAX), anyString(), anyLong(), task.capture(), any());
        task.getValue().run();

        verify(mapper).markSubmitting(any());
        verify(client, never()).submit(any());
    }

    @Test
    void lateRunningResponseKeepsSuccessfulImage() {
        when(bundles.requireOwned("B1")).thenReturn(bundle(5));
        when(bundles.currentUserId()).thenReturn("U1");
        var pending = row("PENDING", 5);
        pending.setProviderTaskId("TASK");
        var complete = row("SUCCEEDED", 5);
        complete.setImageUrl("/uploads/render-previews/BPRE-1.png");
        when(mapper.findRender("B1", "U1")).thenReturn(pending, complete);
        when(models.polling(eq(pending.getModel()), eq(pending.getProviderBaseUrl()), any())).thenReturn(client);
        when(client.option()).thenReturn(REMOTE_OPTION);
        when(client.poll("TASK", RenderImageModel.Purpose.BUNDLE)).thenReturn(RenderImageModel.Result.polled("RUNNING", null, null));
        when(mapper.updateRender(same(pending), eq("PENDING"))).thenReturn(0);

        var visible = service.get("B1");

        assertEquals("SUCCEEDED", visible.status());
        assertNotNull(visible.imageUrl());
        assertEquals("/uploads/render-previews/BPRE-1.png", complete.getImageUrl());
    }

    @Test
    void retiredProtocolStopsPollingAndDownloadWithoutSubmittingAgain() {
        when(bundles.requireOwned("B1")).thenReturn(bundle(5));
        when(bundles.currentUserId()).thenReturn("U1");
        when(mapper.updateRender(any(), anyString())).thenReturn(1);
        when(models.hasRetiredProtocol(argThat(route -> "gemini".equals(route.path("format").asText())))).thenReturn(true);

        for (String status : List.of("PENDING", "DOWNLOAD_PENDING")) {
            var previous = row(status, 5);
            previous.setManifestJson("{\"modelRoute\":{\"format\":\"gemini\"}}");
            previous.setProviderTaskId("old-task");
            previous.setProviderImageUrl("https://retired.example.test/image.png");
            when(mapper.findRender("B1", "U1")).thenReturn(previous);
            assertEquals("FAILED", service.get("B1").status());
        }
        verify(models, never()).polling(any(), any(), any());
        verify(models, never()).download(any(), any(), any());
        verifyNoInteractions(client, files, scheduler);
    }

    @Test
    void lostDownloadResumesFromSavedOpenAiUrlWithoutBilledResubmission() {
        when(bundles.requireOwned("B1")).thenReturn(bundle(5));
        when(bundles.currentUserId()).thenReturn("U1");
        var pending = row("DOWNLOAD_PENDING", 5);
        pending.setProviderImageUrl("https://relay.example.com/image.png");
        when(mapper.findRender("B1", "U1")).thenReturn(pending);
        when(mapper.updateRender(any(), anyString())).thenReturn(1);
        when(models.download(eq(pending.getModel()), eq(pending.getProviderBaseUrl()), any())).thenReturn(client);
        when(client.download(eq(files), anyString(), eq(pending.getProviderImageUrl())))
            .thenThrow(new RenderPreviewFiles.DownloadFailure(true, "下载暂时失败"))
            .thenReturn("/uploads/render-previews/BPRE-1-d3.png");

        assertEquals("DOWNLOAD_PENDING", service.get("B1").status());
        assertNotNull(pending.getProviderImageUrl());
        assertNotNull(pending.getNextDownloadAt());
        pending.setNextDownloadAt(LocalDateTime.now().minusSeconds(1));

        assertEquals("SUCCEEDED", service.get("B1").status());
        verify(client, never()).poll(anyString());
        verify(client, never()).poll(anyString(), any());
        verify(client, never()).submit(any());
    }

    private void useRemoteModel() {
        when(models.requestedId(QWEN)).thenReturn(QWEN);
        when(models.resolve(QWEN)).thenReturn(client);
        when(client.settings()).thenReturn(REMOTE_SETTINGS);
        when(client.option()).thenReturn(REMOTE_OPTION);
        when(client.capabilities()).thenReturn(REMOTE_CAPABILITIES);
    }

    private void useLocalModel() {
        when(models.requestedId(MINIMAX)).thenReturn(MINIMAX);
        when(models.resolve(MINIMAX)).thenReturn(client);
        when(client.settings()).thenReturn(LOCAL_SETTINGS);
        when(client.option()).thenReturn(LOCAL_OPTION);
        when(client.capabilities()).thenReturn(LOCAL_CAPABILITIES);
        when(client.leaseMinutes()).thenReturn(12);
    }

    private RenderProductReferences.Prepared prepared() {
        var product = json.createObjectNode().put("referenceId", "P1").put("productId", "V1");
        return new RenderProductReferences.Prepared(List.of(
            new RenderProductReferences.ProductBoard(new byte[]{1, 2}, List.of(product))), json.createObjectNode());
    }

    private Bundle bundle(int revision) {
        return new Bundle("B1", "洽谈组合", revision, List.of(
            new SavedItem("P1", "V1", 2, "沙发", "三人位", "/uploads/images/p1.png", true, BigDecimal.TEN)), false, List.of());
    }

    private RenderSave request(int revision) {
        return request(QWEN, revision);
    }

    private RenderSave request(String model, int revision) {
        return new RenderSave("CLIENT-1", revision, model, "自然光洽谈区", "natural", "wide", "soft");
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

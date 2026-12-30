package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.VisionProperties;
import com.rsdp.officeproduct.importer.entity.FloorPlanAnalysis;
import com.rsdp.officeproduct.importer.mapper.FloorPlanAnalysisMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class FloorPlanJobServiceTest {
    @TempDir Path directory;
    private final ObjectMapper json = new ObjectMapper();
    private final FloorPlanService plans = mock(FloorPlanService.class);
    private final FloorPlanAnalysisMapper analyses = mock(FloorPlanAnalysisMapper.class);
    private final QwenVisionClient qwen = mock(QwenVisionClient.class);
    private final FloorPlanDimensionService dimensions = mock(FloorPlanDimensionService.class);

    private final CadParseClient cadParser = mock(CadParseClient.class);

    private Path cadSource() throws Exception {
        Path path = directory.resolve("floor1-saved.dwg");
        Files.write(path, "cad-bytes".getBytes(java.nio.charset.StandardCharsets.UTF_8));
        when(plans.beginCadBackground(any(), anyString(), anyString(), anyString()))
            .thenReturn(new FloorPlanService.AnalysisWork("CAD-A", path, "floor1.dxf", "application/dxf"));
        return path;
    }
    private MockMultipartFile source() throws Exception {
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(100, 80, BufferedImage.TYPE_INT_RGB), "png", bytes);
        Path path = directory.resolve("source.png");
        Files.write(path, bytes.toByteArray());
        when(plans.beginBackground(any(), anyString(), anyString(), anyString(), anyInt()))
            .thenReturn(new FloorPlanService.AnalysisWork("A", path, "source.png", "image/png"));
        when(qwen.recognizeDimensions(any())).thenReturn(json.createObjectNode());
        return new MockMultipartFile("image", "source.png", "image/png", bytes.toByteArray());
    }

    @Test
    void taskReturnsWhileModelIsBlockedAndPreviewIsPublishedFirst() throws Exception {
        var file = source();
        var entered = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var done = new CountDownLatch(1);
        var preview = new AtomicBoolean();
        doAnswer(call -> { preview.set(true); return null; }).when(plans).publishPreview(eq("A"), any(), anyString());
        when(qwen.recognizePrepared(any(), any())).thenAnswer(call -> {
            assertTrue(preview.get(), "底图必须先持久化，再等待 AI");
            entered.countDown();
            assertTrue(release.await(5, TimeUnit.SECONDS));
            return json.createObjectNode();
        });
        doAnswer(call -> {
            if ("DONE".equals(((ObjectNode) call.getArgument(1)).path("stage").asText())) done.countDown();
            return null;
        }).when(plans).updateProgress(eq("A"), any());
        var executors = new VisionTaskExecutors();
        try {
        var service = new FloorPlanJobService(plans, analyses, new VisionImagePreparer(new VisionProperties()), qwen, cadParser, dimensions, executors, json);
            assertEquals("A", service.start(file, "P", "source", "http://test", 1).get("analysisId"));
            assertTrue(entered.await(5, TimeUnit.SECONDS));
            verify(plans, never()).completeBackground(anyString(), any(), anyString());
            release.countDown();
            assertTrue(done.await(5, TimeUnit.SECONDS));
            verify(plans).completeBackground(eq("A"), any(), anyString());
            var order = inOrder(plans);
            order.verify(plans).beginBackground(any(), anyString(), anyString(), anyString(), anyInt());
            order.verify(plans).publishPreview(eq("A"), any(), anyString());
            order.verify(plans).completeBackground(eq("A"), any(), anyString());
        } finally { release.countDown(); executors.destroy(); }
    }

    @Test
    void failureAfterPreviewKeepsPreviewAndReportsFailure() throws Exception {
        var file = source();
        var executors = mock(VisionTaskExecutors.class);
        doAnswer(call -> { ((Runnable) call.getArgument(0)).run(); return null; }).when(executors).executeJob(any());
        when(qwen.recognizePrepared(any(), any())).thenThrow(new BusinessException("模型超时"));
        var service = new FloorPlanJobService(plans, analyses, new VisionImagePreparer(new VisionProperties()), qwen, cadParser, dimensions, executors, json);
        service.start(file, "P", "source", "http://test", 1);
        var order = inOrder(plans);
        order.verify(plans).publishPreview(eq("A"), any(), anyString());
        order.verify(plans).failBackground(eq("A"), eq("模型超时"), argThat(value -> "FAILED".equals(value.path("stage").asText()) && value.path("timingsMs").has("prepare")));
        verify(plans, never()).completeBackground(anyString(), any(), anyString());
    }

    @Test
    void dimensionSupplementDoesNotBlockTheCompletedSpaceDraft() throws Exception {
        var file = source();
        var dimensionEntered = new CountDownLatch(1);
        var releaseDimension = new CountDownLatch(1);
        var mainDone = new CountDownLatch(1);
        var supplemented = new CountDownLatch(1);
        when(qwen.recognizePrepared(any(), any())).thenReturn(json.createObjectNode());
        when(qwen.recognizeDimensions(any())).thenAnswer(call -> {
            dimensionEntered.countDown();
            assertTrue(releaseDimension.await(5, TimeUnit.SECONDS));
            return json.createObjectNode().put("status", "READY");
        });
        doAnswer(call -> {
            ObjectNode progress = call.getArgument(1);
            if ("DONE".equals(progress.path("stage").asText()) && !progress.path("supplement").has("dimensions")) mainDone.countDown();
            if ("READY".equals(progress.path("supplement").path("dimensions").path("status").asText())) supplemented.countDown();
            return null;
        }).when(plans).updateProgress(eq("A"), any());
        var executors = new VisionTaskExecutors();
        try {
            var service = new FloorPlanJobService(plans, analyses, new VisionImagePreparer(new VisionProperties()), qwen, cadParser, dimensions, executors, json);
            service.start(file, "P", "source", "http://test", 1);
            assertTrue(dimensionEntered.await(5, TimeUnit.SECONDS));
            assertTrue(mainDone.await(5, TimeUnit.SECONDS));
            verify(plans).completeBackground(eq("A"), any(), anyString());
            verify(dimensions, never()).completeBackground(anyString(), anyInt(), any());
            releaseDimension.countDown();
            assertTrue(supplemented.await(5, TimeUnit.SECONDS));
            verify(dimensions).completeBackground(eq("A"), eq(1), any());
        } finally {
            releaseDimension.countDown();
            executors.destroy();
        }
    }

    @Test
    void dimensionSubmissionFailureStillCompletesTheSpaceDraft() throws Exception {
        var file = source();
        when(qwen.recognizePrepared(any(), any())).thenReturn(json.createObjectNode());
        var executors = mock(VisionTaskExecutors.class);
        doAnswer(call -> { ((Runnable) call.getArgument(0)).run(); return null; }).when(executors).executeJob(any());
        when(executors.model(any())).thenThrow(new java.util.concurrent.RejectedExecutionException("模型队列满"));
        var service = new FloorPlanJobService(plans, analyses, new VisionImagePreparer(new VisionProperties()), qwen, cadParser, dimensions, executors, json);

        service.start(file, "P", "source", "http://test", 1);

        verify(plans).completeBackground(eq("A"), any(), anyString());
        verify(plans, never()).failBackground(anyString(), anyString(), any());
        verify(plans).updateProgress(eq("A"), argThat(progress ->
            "DONE".equals(progress.path("stage").asText())
                && "FAILED".equals(progress.path("supplement").path("dimensions").path("status").asText())));
    }

    @Test
    void rejectedQueueAndRestartedJobsHaveExplicitFailures() throws Exception {
        var file = source();
        var executors = mock(VisionTaskExecutors.class);
        doThrow(new java.util.concurrent.RejectedExecutionException()).when(executors).executeJob(any());
        var service = new FloorPlanJobService(plans, analyses, new VisionImagePreparer(new VisionProperties()), qwen, cadParser, dimensions, executors, json);
        service.start(file, "P", "source", "http://test", 1);
        verify(plans).failBackground(eq("A"), contains("繁忙"), any());
        var interrupted = new FloorPlanAnalysis();
        interrupted.setAnalysisId("INTERRUPTED");
        interrupted.setRawResult("{\"processing\":{\"stage\":\"RECOGNIZING\"}}");
        var legacy = new FloorPlanAnalysis();
        legacy.setAnalysisId("LEGACY");
        legacy.setRawResult("{}");
        when(analyses.selectList(any())).thenReturn(List.of(interrupted, legacy));
        service.markInterruptedJobs();
        verify(plans).failBackground(eq("INTERRUPTED"), contains("服务重启"), argThat(value -> "FAILED".equals(value.path("stage").asText())));
        verify(plans, never()).failBackground(eq("LEGACY"), anyString(), any());
    }

    @Test
    void cadTaskReturnsBeforeParserFinishesAndCompletesWithOriginalDxfName() throws Exception {
        Path saved = cadSource();
        var entered = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var done = new CountDownLatch(1);
        when(cadParser.parse(any())).thenAnswer(call -> {
            org.springframework.web.multipart.MultipartFile sent = call.getArgument(0);
            assertEquals("cad", sent.getName());
            assertEquals("floor1.dxf", sent.getOriginalFilename());
            assertArrayEquals(Files.readAllBytes(saved), sent.getBytes());
            entered.countDown();
            assertTrue(release.await(5, TimeUnit.SECONDS));
            return json.createObjectNode().put("geometrySource", "cad_geometry");
        });
        doAnswer(call -> {
            if ("DONE".equals(((ObjectNode) call.getArgument(1)).path("stage").asText())) done.countDown();
            return null;
        }).when(plans).updateProgress(eq("CAD-A"), any());
        var executors = new VisionTaskExecutors();
        try {
            var service = new FloorPlanJobService(plans, analyses, new VisionImagePreparer(new VisionProperties()), qwen, cadParser, dimensions, executors, json);
            var file = new MockMultipartFile("cad", "floor1.dxf", "application/dxf", "cad-bytes".getBytes());
            assertEquals("CAD-A", service.startCad(file, "FLOOR-1", "floor1.dxf", "http://test").get("analysisId"));
            assertTrue(entered.await(5, TimeUnit.SECONDS));
            verify(plans, never()).completeCadBackground(anyString(), any(), anyString());
            release.countDown();
            assertTrue(done.await(5, TimeUnit.SECONDS));
            verify(plans).completeCadBackground(eq("CAD-A"), any(), eq("http://test"));
            verify(plans, never()).completeBackground(anyString(), any(), anyString());
        } finally { release.countDown(); executors.destroy(); }
    }

    @Test
    void cadParserFailureAndRejectedQueueMarkCadTaskFailed() throws Exception {
        cadSource();
        var executors = mock(VisionTaskExecutors.class);
        doAnswer(call -> { ((Runnable) call.getArgument(0)).run(); return null; }).when(executors).executeJob(any());
        when(cadParser.parse(any())).thenThrow(new BusinessException("CAD 解析失败: 文件损坏"));
        var service = new FloorPlanJobService(plans, analyses, new VisionImagePreparer(new VisionProperties()), qwen, cadParser, dimensions, executors, json);
        var file = new MockMultipartFile("cad", "floor1.dwg", "application/octet-stream", new byte[10]);
        service.startCad(file, "FLOOR-1", "floor1.dwg", "http://test");
        verify(plans).failBackground(eq("CAD-A"), eq("CAD 解析失败: 文件损坏"), argThat(v -> "FAILED".equals(v.path("stage").asText())));
        verify(plans, never()).completeCadBackground(anyString(), any(), anyString());

        doThrow(new java.util.concurrent.RejectedExecutionException()).when(executors).executeJob(any());
        service.startCad(file, "FLOOR-1", "floor1.dwg", "http://test");
        verify(plans).failBackground(eq("CAD-A"), contains("繁忙"), any());
    }
}

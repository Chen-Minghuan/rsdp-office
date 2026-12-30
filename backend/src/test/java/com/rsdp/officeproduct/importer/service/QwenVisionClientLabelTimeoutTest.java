package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.config.OpenAiGatewayProperties;
import com.rsdp.officeproduct.importer.config.VisionProperties;
import com.rsdp.officeproduct.importer.service.spatial.SpatialGeometryService;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class QwenVisionClientLabelTimeoutTest {
    @Test
    void slowIndependentLabelsFallBackAfterTheConfiguredGrace() throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        VisionProperties properties = new VisionProperties();
        properties.setApiKey("test-key");
        properties.setBaseUrl("https://drawing-gateway.example.test/v1");
        properties.setModel(FloorPlanVisionClient.QWEN_MAX);
        properties.setRefineRoomContours(true);
        properties.setLabelGroundingGraceMs(50);
        RestTemplate restTemplate = new RestTemplate();
        MockRestServiceServer server = MockRestServiceServer.bindTo(restTemplate).ignoreExpectOrder(true).build();
        VisionTaskExecutors executors = new VisionTaskExecutors();
        CountDownLatch labelEntered = new CountDownLatch(1);
        CountDownLatch releaseLabels = new CountDownLatch(1);
        try {
            QwenVisionClient client = new QwenVisionClient(restTemplate, properties, mapper,
                new VisionImagePreparer(properties), new SpatialGeometryService(), executors, new FloorPlanVisionClient(restTemplate, properties, mapper, new OpenAiGatewayProperties()));
            server.expect(org.springframework.test.web.client.ExpectedCount.twice(), requestTo("https://drawing-gateway.example.test/v1/chat/completions")).andRespond(request -> {
                String body = request.getBody().toString();
                if (body.contains("房名文字定位器")) {
                    labelEntered.countDown();
                    try {
                        releaseLabels.await(5, TimeUnit.SECONDS);
                    } catch (InterruptedException interrupted) {
                        Thread.currentThread().interrupt();
                    }
                    return withSuccess(completion(mapper, properties, "{\"labels\":[{\"text\":\"会议室\",\"bbox\":[10,10,60,30]}]}"), MediaType.APPLICATION_JSON).createResponse(request);
                }
                return withSuccess(completion(mapper, properties, "{\"rooms\":[],\"warnings\":[]}"), MediaType.APPLICATION_JSON).createResponse(request);
            });

            long started = System.nanoTime();
            JsonNode result = client.recognizePrepared(image(properties), null);
            long elapsedMs = (System.nanoTime() - started) / 1_000_000;

            assertTrue(labelEntered.await(1, TimeUnit.SECONDS));
            assertTrue(elapsedMs < 2000, "主请求不能被房名请求拖到完整 HTTP 超时");
            assertTrue(result.path("labelGroundingTimedOut").asBoolean());
            assertEquals("UNAVAILABLE", result.path("independentLabelLocalization").path("status").asText());
            String completed = result.toString();
            releaseLabels.countDown();
            Thread.sleep(100);
            assertEquals(completed, result.toString(), "迟到定位不能改写已完成结果");
            server.verify();
        } finally {
            releaseLabels.countDown();
            executors.destroy();
        }
    }

    @Test
    void labelSubmissionFailureStillRunsThePrimarySpaceRequest() throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        VisionProperties properties = new VisionProperties();
        properties.setApiKey("test-key");
        properties.setBaseUrl("https://drawing-gateway.example.test/v1");
        properties.setModel(FloorPlanVisionClient.QWEN_MAX);
        properties.setRefineRoomContours(true);
        RestTemplate restTemplate = new RestTemplate();
        MockRestServiceServer server = MockRestServiceServer.bindTo(restTemplate).build();
        VisionTaskExecutors executors = org.mockito.Mockito.mock(VisionTaskExecutors.class);
        org.mockito.Mockito.when(executors.model(org.mockito.ArgumentMatchers.any()))
            .thenThrow(new java.util.concurrent.RejectedExecutionException("模型队列满"));
        QwenVisionClient client = new QwenVisionClient(restTemplate, properties, mapper,
            new VisionImagePreparer(properties), new SpatialGeometryService(), executors, new FloorPlanVisionClient(restTemplate, properties, mapper, new OpenAiGatewayProperties()));
        server.expect(requestTo("https://drawing-gateway.example.test/v1/chat/completions"))
            .andRespond(withSuccess(completion(mapper, properties, "{\"rooms\":[],\"warnings\":[]}"), MediaType.APPLICATION_JSON));

        JsonNode result = client.recognizePrepared(image(properties), null);

        assertTrue(result.path("rooms").isArray());
        server.verify();
    }

    private VisionImagePreparer.PreparedImage image(VisionProperties properties) throws Exception {
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(200, 100, BufferedImage.TYPE_INT_RGB), "png", bytes);
        return new VisionImagePreparer(properties).prepareCached(new MockMultipartFile(
            "image", "plan.png", "image/png", bytes.toByteArray()), 1).image();
    }

    private String completion(ObjectMapper mapper, VisionProperties properties, String text) {
        return "{\"id\":\"request\",\"model\":\"" + properties.getModel() + "\",\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":" + mapper.valueToTree(text).toString() + "}}]}";
    }
}

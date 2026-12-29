package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.office.service.RenderProductHotspotService.Box;
import com.rsdp.officeproduct.importer.service.GeminiVisionClient;
import com.rsdp.officeproduct.importer.service.GeminiVisionClient.Scope;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;
import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class RenderProductLocationServiceTest {
    private final ObjectMapper json = new ObjectMapper();
    private final GeminiVisionClient vision = mock(GeminiVisionClient.class);
    private final RenderProperties properties = new RenderProperties();
    private final RenderProductHotspotService hotspots = new RenderProductHotspotService(properties);
    private final RenderProductLocationService service = new RenderProductLocationService(vision, hotspots, properties);

    private byte[] png(int width, int height) throws Exception {
        var output = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB), "png", output);
        return output.toByteArray();
    }

    private void observe(ObjectNode response, String id, int left) {
        response.withArray("items").addObject().put("furnitureReferenceId", id).put("visibility", "VISIBLE")
            .put("identityStatus", "CONFIRMED").putArray("resultBbox1000").add(left).add(100).add(left+100).add(200);
    }

    @Test void fullAndRegionalReportsRetainOnlySafeMetadataAcrossFailures() throws Exception {
        var gateway = new RenderProperties.ModelConfig();
        gateway.setModelName("gemini-nano-banana-3");
        gateway.setBaseUrl("https://relay.test");
        gateway.setApiKey("test-key");
        properties.getOpenAi().add(gateway);
        var http = new RestTemplate();
        var server = MockRestServiceServer.bindTo(http).build();
        var locator = new RenderProductLocationService(new GeminiVisionClient(properties, http, json), hotspots, properties);
        var pending = json.createObjectNode().put("totalCount", 25);
        var items = pending.putArray("items");
        var observations = json.createObjectNode();
        var observed = observations.putArray("items");
        for (int index = 0; index < 25; index++) {
            int left = index % 5 * 200, top = index / 5 * 200;
            var item = items.addObject().put("furnitureReferenceId", "F" + (index + 1)).put("type", "桌").put("status", "PENDING");
            var box = item.putArray("projectedBbox1000").add(left).add(top).add(left + 150).add(top + 150);
            observed.addObject().put("furnitureReferenceId", "F" + (index + 1)).put("visibility", "VISIBLE")
                .put("identityStatus", "CONFIRMED").set("resultBbox1000", box);
        }
        var response = json.createObjectNode().put("id", "req-25").put("model", "gemini-4-hydrogen-xhigh");
        var choice = response.putArray("choices").addObject().put("finish_reason", "length");
        var message = choice.putObject("message").put("reasoning_content", "private");
        String url = "https://relay.test/v1/chat/completions";
        server.expect(requestTo(url)).andExpect(jsonPath("$.max_tokens").value(16384))
            .andRespond(withSuccess(response.toString(), MediaType.APPLICATION_JSON));
        choice.put("finish_reason", "stop");
        message.put("content", observations.toString());
        server.expect(requestTo(url)).andRespond(withSuccess(response.toString(), MediaType.APPLICATION_JSON));
        observed.remove(24);
        message.put("content", observations.toString());
        server.expect(requestTo(url)).andRespond(withSuccess(response.toString(), MediaType.APPLICATION_JSON));
        server.expect(requestTo(url)).andExpect(jsonPath("$.max_tokens").value(8192))
            .andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS));
        var image = png(1200, 800);
        var failed = locator.locate(pending, image, image, Long.MAX_VALUE, gateway.getModelName());
        assertEquals("TOKEN_LIMIT", failed.path("reason").asText());
        assertEquals(25, failed.at("/reasonCounts/TOKEN_LIMIT").asInt());
        assertEquals("length", failed.at("/requests/0/finishReason").asText());
        assertFalse(failed.toString().contains("private"));
        var complete = locator.locate(pending, image, image, Long.MAX_VALUE, gateway.getModelName());
        assertFalse(complete.toString().contains("private"));
        assertEquals("READY", complete.path("status").asText());
        assertEquals(25, complete.path("locatedCount").asInt());
        assertEquals(16384, complete.at("/requests/0/maxTokens").asInt());
        for (int index = 0; index < 25; index++) {
            assertEquals(items.get(index).path("projectedBbox1000"), complete.path("items").get(index).path("resultBbox1000"));
        }
        var partial = locator.locate(pending, image, image, Long.MAX_VALUE, gateway.getModelName());
        assertEquals(24, partial.path("locatedCount").asInt());
        assertEquals("RATE_LIMITED", partial.at("/requests/1/reason").asText());
        assertEquals("F25", partial.at("/requests/1/targets/0").asText());
        assertEquals(8192, partial.at("/requests/1/maxTokens").asInt());
        server.verify();
    }

    @Test void invalidObservationFieldsDoNotCopyArbitraryModelTextToSnapshot() {
        var pending = json.createObjectNode();
        pending.putArray("items").addObject().put("furnitureReferenceId", "F1");
        var raw = json.createObjectNode();
        var items = raw.putArray("items");
        items.addObject().put("furnitureReferenceId", "F1").put("visibility", "private reasoning")
            .putArray("resultBbox1000").add("private prompt");
        items.addObject().put("furnitureReferenceId", "private response");
        var result = hotspots.resolve(pending, raw);
        assertFalse(result.toString().contains("private"));
        assertEquals("INVALID_BOX", result.at("/requests/0/observations/0/reason").asText());
        assertEquals("UNKNOWN_F", result.at("/requests/0/observations/1/reason").asText());
    }

    @Test void denseSceneCountsInitialObservationsBeforeTwoBoundedRegionAttempts() throws Exception {
        properties.getProductHotspots().setMaxRegionRequests(9);
        var pending = json.createObjectNode().put("totalCount", 25);
        var items = pending.putArray("items");
        for (int index = 1; index <= 25; index++) {
            var item = items.addObject().put("furnitureReferenceId", "F" + index).put("status", "PENDING").put("type", "桌");
            if (index == 5) continue;
            int left = index <= 12 ? 58 : 650, top = index <= 22 ? 58 : 600;
            item.putArray("projectedBbox1000").add(left).add(top).add(left+57).add(top+57);
        }
        var full = json.createObjectNode().put("providerRequestId", "full").put("model", "gemini-4-hydrogen");
        observe(full,"F2",320); observe(full,"F3",320);
        observe(full,"F4",700); observe(full,"F4",750);
        observe(full,"F5",800); observe(full,"F99",800);
        var region = json.createObjectNode().put("providerRequestId", "crop").put("model", "gemini-4-hydrogen");
        observe(region,"F1",100); observe(region,"F5",100);
        when(vision.locateProducts(eq("studio"),anyString(),anyList(),any(),anyInt())).thenReturn(full).thenAnswer(call -> {
            String prompt = call.getArgument(1);
            assertTrue(prompt.contains("\"F12\""));
            assertFalse(prompt.contains("\"F5\""));
            List<byte[]> images = call.getArgument(2);
            assertEquals(2, images.size());
            assertEquals(1150, ImageIO.read(new ByteArrayInputStream(images.getFirst())).getWidth());
            assertEquals(345, ImageIO.read(new ByteArrayInputStream(images.getLast())).getHeight());
            return region;
        }).thenThrow(new IllegalStateException());
        var result = service.locate(pending, png(2000,1000), png(1200,600), Long.MAX_VALUE, "studio");
        verify(vision).locateProducts(eq("studio"),anyString(),anyList(),eq(Scope.VISION_FULL),eq(25));
        verify(vision,times(2)).locateProducts(eq("studio"),anyString(),anyList(),eq(Scope.VISION_REGION),anyInt());
        assertEquals("gemini-4-hydrogen", result.at("/requests/0/model").asText());
        assertEquals("full", result.at("/requests/0/providerRequestId").asText());
        assertEquals("gemini-4-hydrogen", result.at("/requests/1/model").asText());
        assertEquals("crop", result.at("/requests/1/providerRequestId").asText());
        assertEquals(6, result.path("rawBoxCount").asInt());
        assertEquals(3, result.path("validBoxCount").asInt());
        assertEquals(1, result.path("recoveredCount").asInt());
        assertEquals(1, result.path("locatedCount").asInt());
        assertEquals(1, result.path("candidateCount").asInt());
        assertEquals(23, result.path("unlocatedCount").asInt());
        assertEquals("VISION_REGION", result.at("/items/0/source").asText());
        assertEquals(json.readTree("[58,58,115,115]"), result.at("/items/0/resultBbox1000"));
        assertEquals("CONFLICT", result.at("/items/1/reason").asText());
        assertEquals("DUPLICATE_F", result.at("/items/3/reason").asText());
        assertEquals("NO_PROJECTION", result.at("/items/4/reason").asText());
        assertEquals("UNKNOWN_F", result.at("/requests/0/observations/5/reason").asText());
        assertEquals("UNAVAILABLE", result.at("/requests/2/reason").asText());
        assertEquals("PENDING", pending.at("/items/0/status").asText());
    }

    @Test void nonSquareBottomRightUsesActualPixelBounds() throws Exception {
        var image = new BufferedImage(1501, 777, BufferedImage.TYPE_INT_RGB);
        var crop = RenderLocationCrop.of(image, new Box(425,425,1000,1000));
        assertEquals(637, crop.left());
        assertEquals(330, crop.top());
        assertEquals(json.readTree("[424,425,1000,1000]"), crop.map(new Box(0,0,1000,1000)));
    }
}

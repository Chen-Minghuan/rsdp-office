package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.office.service.RenderProductHotspotService.Box;
import com.rsdp.officeproduct.importer.service.QwenVisionClient;
import org.junit.jupiter.api.Test;
import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class RenderProductLocationServiceTest {
    private final ObjectMapper json = new ObjectMapper();
    private final QwenVisionClient vision = mock(QwenVisionClient.class);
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
        var full = json.createObjectNode().put("providerRequestId", "full");
        observe(full,"F2",320); observe(full,"F3",320);
        observe(full,"F4",700); observe(full,"F4",750);
        observe(full,"F5",800); observe(full,"F99",800);
        var region = json.createObjectNode().put("providerRequestId", "crop");
        observe(region,"F1",100); observe(region,"F5",100);
        when(vision.auditRender(anyString(),anyList(),anyInt())).thenReturn(full).thenAnswer(call -> {
            String prompt = call.getArgument(0);
            assertTrue(prompt.contains("\"F12\""));
            assertFalse(prompt.contains("\"F5\""));
            List<byte[]> images = call.getArgument(1);
            assertEquals(2, images.size());
            assertEquals(1150, ImageIO.read(new ByteArrayInputStream(images.getFirst())).getWidth());
            assertEquals(345, ImageIO.read(new ByteArrayInputStream(images.getLast())).getHeight());
            return region;
        }).thenThrow(new IllegalStateException());
        var result = service.locate(pending, png(2000,1000), png(1200,600), Long.MAX_VALUE);
        verify(vision,times(3)).auditRender(anyString(),anyList(),anyInt());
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

package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.config.VisionProperties;
import com.rsdp.officeproduct.importer.service.spatial.SpatialGeometryService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;

import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class QwenVisionClientGeminiTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private VisionProperties properties;
    private RestTemplate restTemplate;
    private MockRestServiceServer server;
    private VisionTaskExecutors executors;
    private QwenVisionClient client;

    @BeforeEach
    void setup() {
        properties = new VisionProperties();
        properties.setApiKey("test-key");
        properties.setModel("gemini-4-hydrogen");
        restTemplate = new RestTemplate();
        server = MockRestServiceServer.bindTo(restTemplate).ignoreExpectOrder(true).build();
        executors = new VisionTaskExecutors();
        client = new QwenVisionClient(restTemplate, properties, mapper,
            new VisionImagePreparer(properties), new SpatialGeometryService(), executors);
    }

    @AfterEach
    void cleanup() {
        executors.destroy();
    }

    @Test
    void spaceAndIndependentLabelsUseGeminiTokenBudgets() throws Exception {
        properties.setRefineRoomContours(true);
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(jsonPath("$.max_tokens").value(65536))
            .andExpect(jsonPath("$.enable_thinking").doesNotExist())
            .andRespond(withSuccess(completion("{\"rooms\":[],\"warnings\":[]}"), MediaType.APPLICATION_JSON));
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(jsonPath("$.max_tokens").value(16384))
            .andExpect(jsonPath("$.enable_thinking").doesNotExist())
            .andRespond(withSuccess(completion("{\"labels\":[]}"), MediaType.APPLICATION_JSON));

        client.recognize(image(), 1);

        server.verify();
    }

    @Test
    void dimensionsUseGeminiTokenBudget() throws Exception {
        var prepared = new VisionImagePreparer(properties).prepare(image(), 1);
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(jsonPath("$.max_tokens").value(32768))
            .andExpect(jsonPath("$.enable_thinking").doesNotExist())
            .andRespond(withSuccess(completion("{\"dimensionReferences\":[]}"), MediaType.APPLICATION_JSON));

        client.recognizeDimensions(prepared);

        server.verify();
    }

    @Test
    void furnitureRecognitionUsesGeminiTokenBudget() throws Exception {
        server.expect(requestTo(properties.getBaseUrl() + "/chat/completions"))
            .andExpect(jsonPath("$.max_tokens").value(16384))
            .andExpect(jsonPath("$.enable_thinking").doesNotExist())
            .andRespond(withSuccess(completion("{\"furniture\":[]}"), MediaType.APPLICATION_JSON));

        client.recognizeFurniture(image());

        server.verify();
    }

    private MockMultipartFile image() throws Exception {
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(200, 100, BufferedImage.TYPE_INT_RGB), "png", bytes);
        return new MockMultipartFile("image", "plan.png", "image/png", bytes.toByteArray());
    }

    private String completion(String text) {
        return "{\"id\":\"gemini-request\",\"model\":\"gemini-4-hydrogen\",\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":" + mapper.valueToTree(text).toString() + "}}]}";
    }
}

package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.SpaceStructureProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class SpaceStructureClientTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private SpaceStructureProperties properties;
    private MockRestServiceServer server;
    private SpaceStructureClient client;

    @BeforeEach
    void setup() {
        RestTemplate restTemplate = new RestTemplate();
        properties = new SpaceStructureProperties();
        properties.setApiKey("test-key");
        properties.setBaseUrl("https://ai.example.test/v1");
        properties.setModel("qwen3-vl-plus");
        server = MockRestServiceServer.bindTo(restTemplate).build();
        client = new SpaceStructureClient(restTemplate, properties);
    }

    @Test
    void routesScannedPageAndSubsequentStructureExtractionToDifferentGroups() throws Exception {
        properties.setBaseUrl("https://magpie-office.internal:8443/v1");
        String endpoint = properties.getBaseUrl() + "/chat/completions";
        server.expect(requestTo(endpoint)).andExpect(jsonPath("$.model").value("group/office-ocr"))
            .andExpect(jsonPath("$.messages[1].content[1].type").value("image_url"))
            .andRespond(withSuccess(completion(Map.of("text", "1F 会议室")), MediaType.APPLICATION_JSON));
        server.expect(requestTo(endpoint)).andExpect(jsonPath("$.model").value("group/office-space"))
            .andExpect(jsonPath("$.messages[1].content").value("1F 会议室"))
            .andRespond(withSuccess(completion(Map.of("floors", List.of(
                Map.of("floorName", "1F", "zones", List.of(), "ungroupedSpaces", List.of("会议室"))))),
                MediaType.APPLICATION_JSON));

        var draft = client.parseStructure(client.transcribePage(new byte[256]));
        assertEquals("1F", draft.floors().getFirst().floorName());
        assertEquals("qwen3-vl-plus", properties.getModel());
        server.verify();
    }

    @Test
    void parsesFloorsZonesAndUngroupedSpacesFromDocumentText() throws Exception {
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer test-key"))
            .andExpect(jsonPath("$.model").value("qwen3-vl-plus"))
            .andExpect(jsonPath("$.stream").value(false))
            .andExpect(jsonPath("$.enable_thinking").value(false))
            .andExpect(jsonPath("$.temperature").value(0))
            .andExpect(jsonPath("$.response_format.type").value("json_object"))
            .andExpect(jsonPath("$.messages[0].content").value(org.hamcrest.Matchers.containsString("不可信")))
            .andExpect(jsonPath("$.messages[1].content").value(org.hamcrest.Matchers.containsString("2F 研发部 会议室")))
            .andRespond(withSuccess(completion(Map.of("floors", List.of(
                Map.of("floorName", "1F", "zones", List.of(Map.of("name", "会议区", "spaces", List.of("洽谈室", "会议室"))),
                    "ungroupedSpaces", List.of("储物间")),
                Map.of("floorName", " 2F ", "zones", List.of(), "ungroupedSpaces", List.of("开放办公区"))))),
                MediaType.APPLICATION_JSON));

        var draft = client.parseStructure("2F 研发部 会议室");

        assertEquals(2, draft.floors().size());
        assertEquals("1F", draft.floors().get(0).floorName());
        assertEquals("会议区", draft.floors().get(0).zones().get(0).name());
        assertEquals(List.of("洽谈室", "会议室"), draft.floors().get(0).zones().get(0).spaces());
        assertEquals(List.of("储物间"), draft.floors().get(0).ungroupedSpaces());
        assertEquals("2F", draft.floors().get(1).floorName());
        assertEquals(List.of("开放办公区"), draft.floors().get(1).ungroupedSpaces());
        server.verify();
    }

    @Test
    void deduplicatesRepeatedNamesWithinFloor() throws Exception {
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andRespond(withSuccess(completion(Map.of("floors", List.of(
                Map.of("floorName", "1F",
                    "zones", List.of(
                        Map.of("name", "会议区", "spaces", List.of("会议室", " 会议室 ")),
                        Map.of("name", " 会议区 ", "spaces", List.of("洽谈室"))),
                    "ungroupedSpaces", List.of("会议室", "储物间"))))),
                MediaType.APPLICATION_JSON));

        var draft = client.parseStructure("文档");

        assertEquals(1, draft.floors().size());
        assertEquals(1, draft.floors().get(0).zones().size());
        assertEquals("会议区", draft.floors().get(0).zones().get(0).name());
        assertEquals(List.of("会议室", "洽谈室"), draft.floors().get(0).zones().get(0).spaces());
        assertEquals(List.of("储物间"), draft.floors().get(0).ungroupedSpaces());
        server.verify();
    }

    @Test
    void includesExistingProjectFloorsAndZonesAsNamingReference() throws Exception {
        var existing = new SpaceStructureClient.ExistingStructure(List.of(
            new SpaceStructureClient.ExistingFloor("1F", List.of("会议区", " 接待区 ", "会议区")),
            new SpaceStructureClient.ExistingFloor("2F", List.of())));
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andExpect(jsonPath("$.messages[0].content").value(org.hamcrest.Matchers.containsString("不可信")))
            .andExpect(jsonPath("$.messages[0].content").value(org.hamcrest.Matchers.containsString("项目已有楼层与功能分区")))
            .andExpect(jsonPath("$.messages[0].content").value(org.hamcrest.Matchers.containsString("- 1F：会议区、接待区")))
            .andExpect(jsonPath("$.messages[0].content").value(org.hamcrest.Matchers.containsString("- 2F")))
            .andExpect(jsonPath("$.messages[0].content").value(org.hamcrest.Matchers.containsString("优先沿用已有")))
            .andExpect(jsonPath("$.messages[1].content").value("一楼 会议空间 洽谈室"))
            .andRespond(withSuccess(completion(Map.of("floors", List.of(
                Map.of("floorName", "1F", "zones", List.of(Map.of("name", "会议区", "spaces", List.of("洽谈室"))),
                    "ungroupedSpaces", List.of())))), MediaType.APPLICATION_JSON));

        var draft = client.parseStructure("一楼 会议空间 洽谈室", existing);

        assertEquals("1F", draft.floors().get(0).floorName());
        assertEquals("会议区", draft.floors().get(0).zones().get(0).name());
        server.verify();
    }

    @Test
    void rejectsInvalidOrEmptyStructuredOutput() throws Exception {
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andRespond(withSuccess(completion(Map.of("floors", List.of())), MediaType.APPLICATION_JSON));
        assertThrows(BusinessException.class, () -> client.parseStructure("文档"));

        server.reset();
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andRespond(withSuccess(completion(Map.of("foo", "bar")), MediaType.APPLICATION_JSON));
        assertThrows(BusinessException.class, () -> client.parseStructure("文档"));
    }

    @Test
    void requiresConfiguredApiKey() {
        properties.setApiKey("");
        BusinessException error = assertThrows(BusinessException.class, () -> client.parseStructure("文档"));
        assertTrue(error.getMessage().contains("DASHSCOPE_API_KEY"));
    }

    @Test
    void transcribesScannedPageImageThroughVisionModel() throws Exception {
        byte[] png = new byte[256];
        png[0] = (byte) 0x89;
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andExpect(jsonPath("$.messages[1].content[0].type").value("text"))
            .andExpect(jsonPath("$.messages[1].content[1].type").value("image_url"))
            .andExpect(jsonPath("$.messages[1].content[1].image_url.url").value(
                org.hamcrest.Matchers.startsWith("data:image/png;base64,")))
            .andRespond(withSuccess(completion(Map.of("text", "1F 会议区 会议室")), MediaType.APPLICATION_JSON));

        String text = client.transcribePage(png);

        assertEquals("1F 会议区 会议室", text);
        server.verify();
    }

    @Test
    void rejectsBlankTranscriptionResult() throws Exception {
        byte[] png = new byte[256];
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andRespond(withSuccess(completion(Map.of("text", "   ")), MediaType.APPLICATION_JSON));
        assertThrows(BusinessException.class, () -> client.transcribePage(png));
    }

    private String completion(Object content) throws Exception {
        return mapper.writeValueAsString(Map.of(
            "id", "req-1",
            "model", "qwen3-vl-plus",
            "choices", List.of(Map.of("finish_reason", "stop",
                "message", Map.of("role", "assistant", "content", mapper.writeValueAsString(content))))));
    }
}

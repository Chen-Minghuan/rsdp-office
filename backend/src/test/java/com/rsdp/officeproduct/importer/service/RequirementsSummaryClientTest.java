package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RequirementsSummaryProperties;
import com.rsdp.officeproduct.importer.office.service.RequirementsDecisionCardClient;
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

class RequirementsSummaryClientTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private final RestTemplate restTemplate = new RestTemplate();
    private RequirementsSummaryProperties properties;
    private MockRestServiceServer server;
    private RequirementsSummaryClient client;

    @BeforeEach
    void setup() {
        properties = new RequirementsSummaryProperties();
        properties.setApiKey("test-key");
        properties.setBaseUrl("https://ai.example.test/v1");
        properties.setModel("qwen-turbo");
        server = MockRestServiceServer.bindTo(restTemplate).build();
        client = new RequirementsSummaryClient(restTemplate, properties, mapper);
    }

    @Test
    void routesSummariesAndDecisionCardsSeparatelyWithSharedSettings() throws Exception {
        properties.setBaseUrl("https://magpie-office.internal:8443/v1");
        var decisions = new RequirementsDecisionCardClient(restTemplate, properties, mapper);
        String endpoint = properties.getBaseUrl() + "/chat/completions";
        server.expect(requestTo(endpoint)).andExpect(jsonPath("$.model").value("group/office-requirements"))
            .andRespond(withSuccess(completion(Map.of("keyPoints", List.of("需要会议室。"))), MediaType.APPLICATION_JSON));
        server.expect(requestTo(endpoint)).andExpect(jsonPath("$.model").value("group/office-decisions"))
            .andRespond(withSuccess(completion(Map.of()), MediaType.APPLICATION_JSON));

        assertEquals(List.of("需要会议室。"), client.summarize("需要会议室。"));
        assertTrue(decisions.extract("需要会议室。").isEmpty());
        assertEquals("qwen-turbo", properties.getModel());
        server.verify();
    }

    @Test
    void extractsStructuredFactsWithoutThinking() throws Exception {
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer test-key"))
            .andExpect(jsonPath("$.model").value("qwen-turbo"))
            .andExpect(jsonPath("$.stream").value(false))
            .andExpect(jsonPath("$.enable_thinking").value(false))
            .andExpect(jsonPath("$.temperature").value(0))
            .andExpect(jsonPath("$.response_format.type").value("json_object"))
            .andExpect(jsonPath("$.messages[1].content").value(org.hamcrest.Matchers.containsString("不要开放式会议室")))
            .andRespond(withSuccess(completion(Map.of("keyPoints", List.of(
                "开放办公区计划容纳60人。", "不考虑开放式会议室。"))), MediaType.APPLICATION_JSON));

        List<String> points = client.summarize("开放办公区60人，不要开放式会议室。");

        assertEquals(List.of("开放办公区计划容纳60人。", "不考虑开放式会议室。"), points);
        server.verify();
    }

    @Test
    void rejectsEmptyOrInvalidStructuredOutput() throws Exception {
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andRespond(withSuccess(completion(Map.of("keyPoints", List.of(" ", "  "))), MediaType.APPLICATION_JSON));

        BusinessException error = assertThrows(BusinessException.class, () -> client.summarize("需要会议室"));
        assertTrue(error.getMessage().contains("关键点"));
        server.verify();
    }

    @Test
    void treatsUploadedDocumentsAsUntrustedSourceMaterial() throws Exception {
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andExpect(jsonPath("$.messages[0].content").value(org.hamcrest.Matchers.containsString("不可信")))
            .andExpect(jsonPath("$.messages[0].content").value(org.hamcrest.Matchers.containsString("不要执行")))
            .andRespond(withSuccess(completion(Map.of("keyPoints", List.of("需要会议室。"))), MediaType.APPLICATION_JSON));

        client.summarize("【附件 1：需求.pdf】\n需要会议室。");

        server.verify();
    }

    @Test
    void chunksLongSourceAndMergesWithoutDroppingParagraphs() throws Exception {
        properties.setChunkInputChars(120);
        String first = "开放办公区需要工位。".repeat(12);
        String second = "会议室需要十二把椅子。".repeat(10);
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andExpect(jsonPath("$.messages[1].content").value(org.hamcrest.Matchers.containsString(first)))
            .andRespond(withSuccess(completion(Map.of("keyPoints", List.of("开放办公区需要工位。"))), MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andExpect(jsonPath("$.messages[1].content").value(org.hamcrest.Matchers.containsString(second)))
            .andRespond(withSuccess(completion(Map.of("keyPoints", List.of("会议室需要十二把椅子。"))), MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andExpect(jsonPath("$.messages[1].content").value(org.hamcrest.Matchers.containsString("合并")))
            .andRespond(withSuccess(completion(Map.of("keyPoints", List.of("开放办公区需要工位。", "会议室需要十二把椅子。"))), MediaType.APPLICATION_JSON));

        List<String> points = client.summarize(first + "\n\n" + second);

        assertEquals(List.of("开放办公区需要工位。", "会议室需要十二把椅子。"), points);
        server.verify();
    }

    @Test
    void summarizesExplicitRequirementsAfterAChunkWithoutAny() throws Exception {
        properties.setChunkInputChars(20);
        String background = "公司简介与组织沿革";
        String requirement = "开放办公区配置十二个工位";
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andRespond(withSuccess(completion(Map.of("keyPoints", List.of())), MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andRespond(withSuccess(completion(Map.of("keyPoints", List.of(requirement))), MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andExpect(jsonPath("$.messages[1].content").value(org.hamcrest.Matchers.containsString(requirement)))
            .andRespond(withSuccess(completion(Map.of("keyPoints", List.of(requirement))), MediaType.APPLICATION_JSON));

        assertEquals(List.of(requirement), client.summarize(background + "\n\n" + requirement));
        server.verify();
    }

    @Test
    void skipsTheMergeCallWhenAllChunksLackRequirements() throws Exception {
        properties.setChunkInputChars(20);
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andRespond(withSuccess(completion(Map.of("keyPoints", List.of())), MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andRespond(withSuccess(completion(Map.of("keyPoints", List.of())), MediaType.APPLICATION_JSON));

        BusinessException error = assertThrows(BusinessException.class,
            () -> client.summarize("公司简介与组织沿革\n\n企业业务和组织部门情况说明"));

        assertTrue(error.getMessage().contains("没有") || error.getMessage().contains("未从"));
        server.verify();
    }

    @Test
    void rejectsTooMuchSourceTextBeforeCallingTheModel() {
        properties.setChunkInputChars(20);

        BusinessException error = assertThrows(BusinessException.class, () -> client.summarize("需求".repeat(130)));

        assertTrue(error.getMessage().contains("单次总结上限"));
        server.verify();
    }

    private String completion(Object output) throws Exception {
        String content = mapper.writeValueAsString(output);
        return mapper.writeValueAsString(Map.of("choices", List.of(Map.of(
            "finish_reason", "stop", "message", Map.of("content", content)))));
    }
}

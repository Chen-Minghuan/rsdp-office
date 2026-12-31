package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import com.rsdp.officeproduct.importer.config.RenderProperties.ModelConfig;
import com.rsdp.officeproduct.importer.service.render.RenderImageModelRegistry;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.GenerationParameters;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Purpose;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Request;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Status;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.*;
import org.springframework.mock.http.client.MockClientHttpRequest;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class DashScopeImageModelTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    private final RestTemplate http=new RestTemplate();
    private final MockRestServiceServer server=MockRestServiceServer.bindTo(http).build();
    private final DashScopeImageModel client=model("https://dashscope.aliyuncs.com/api/v1", "test-secret");
    private DashScopeImageModel model(String baseUrl, String key) {
        return model(baseUrl, key, "qwen-image-3.0");
    }
    private DashScopeImageModel model(String baseUrl, String key, String name) {
        var config = new ModelConfig();
        config.setModelId("local-id");
        config.setModelName(name);
        config.setBaseUrl(baseUrl);
        config.setApiKey(key);
        var factory = new DashScopeImageModel.Factory(http);
        return factory.create(RenderImageModelRegistry.settings(factory, config));
    }

    private String chat(String content) throws Exception {
        return JSON.writeValueAsString(Map.of("choices", List.of(Map.of("message", Map.of("content", content)))));
    }

    @ParameterizedTest
    @CsvSource({
        "qwen-image-3.0,SPACE,office-render-qwen", "qwen-image-3.0-pro,SPACE,office-render-qwen-pro",
        "qwen-image-3.0,BUNDLE,office-bundle-qwen", "qwen-image-3.0-pro,BUNDLE,office-bundle-qwen-pro"
    })
    void magpieKeepsNativeSubmissionAndPollOnTheSameGroup(String name, Purpose purpose, String group) throws Exception {
        var routed = model(OfficeMagpie.BASE, "office-key", name);
        assertTrue(routed.available());
        String endpoint = OfficeMagpie.BASE + "/chat/completions";
        server.expect(requestTo(endpoint)).andExpect(method(HttpMethod.POST))
            .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer office-key"))
            .andExpect(headerDoesNotExist("X-DashScope-Async"))
            .andExpect(jsonPath("$.model").value("group/" + group))
            .andExpect(jsonPath("$.stream").value(false))
            .andExpect(jsonPath("$.messages[0].role").value("user"))
            .andExpect(req -> {
                var outer = JSON.readTree(((MockClientHttpRequest) req).getBodyAsBytes());
                var operation = JSON.readTree(outer.at("/messages/0/content").textValue());
                assertEquals("office-dashscope-v1", operation.get("protocol").textValue());
                assertEquals("generate", operation.get("op").textValue());
                assertEquals(name, operation.at("/body/model").textValue());
                assertEquals("data:image/png;base64,AQI=", operation.at("/body/input/messages/0/content/0/image").textValue());
                assertEquals("前厅", operation.at("/body/input/messages/0/content/1/text").textValue());
                assertEquals(44, operation.at("/body/parameters/seed").intValue());
                assertEquals("direct", operation.at("/body/parameters/prompt_extend_mode").textValue());
            }).andRespond(withSuccess(chat("{\"output\":{\"task_id\":\"task-1\"},\"request_id\":\"req1\"}"), MediaType.APPLICATION_JSON));
        server.expect(requestTo(endpoint)).andExpect(method(HttpMethod.POST))
            .andExpect(jsonPath("$.model").value("group/" + group))
            .andExpect(req -> {
                var outer = JSON.readTree(((MockClientHttpRequest) req).getBodyAsBytes());
                assertEquals(JSON.valueToTree(Map.of("protocol", "office-dashscope-v1", "op", "poll", "taskId", "task-1")),
                    JSON.readTree(outer.at("/messages/0/content").textValue()));
            }).andRespond(withSuccess(chat("""
                {"output":{"task_status":"SUCCEEDED","choices":[{"message":{"content":[{"image":"https://img.aliyuncs.com/a.png"}]}}]},"request_id":"req2"}
                """), MediaType.APPLICATION_JSON));
        var task = routed.submit(new Request(List.of(new byte[]{1,2}), "前厅", null, new GenerationParameters(true, 44L), purpose));
        assertEquals(Status.PENDING, task.status());
        assertEquals("req1", task.requestId());
        assertEquals("task-1", task.taskId());
        assertThrows(BusinessException.class, () -> routed.poll("../other"));
        var result = purpose == Purpose.SPACE ? routed.poll(task.taskId()) : routed.poll(task.taskId(), purpose);
        assertEquals(Status.SUCCEEDED, result.status());
        assertEquals("https://img.aliyuncs.com/a.png", result.imageUrl());
        assertEquals("req2", result.requestId());
        server.verify();
    }

    @Test void magpieRefusesUnsupportedModelsAndRedactsMalformedResponses() throws Exception {
        assertFalse(model(OfficeMagpie.BASE, "office-key", "unknown-model").available());
        assertFalse(model(OfficeMagpie.BASE + "/other", "office-key").available());
        var routed = model(OfficeMagpie.BASE, "office-key");
        server.expect(requestTo(OfficeMagpie.BASE + "/chat/completions"))
            .andRespond(withSuccess(chat("private-diagnostics"), MediaType.APPLICATION_JSON));
        var failure = assertThrows(BusinessException.class, () -> routed.poll("task-1"));
        assertFalse(failure.getMessage().contains("private-diagnostics"));
        server.verify();
    }

    @Test void unknownGatewaySubmissionOutcomeDoesNotTriggerResubmission() throws Exception {
        var routed = model(OfficeMagpie.BASE, "office-key");
        server.expect(requestTo(OfficeMagpie.BASE + "/chat/completions"))
            .andRespond(withSuccess(chat("{\"code\":\"DashScopeResponseUnknown\"}"), MediaType.APPLICATION_JSON));
        var request = new Request(List.of(new byte[]{1}), "前厅", new GenerationParameters(false, null));
        var failure = assertThrows(BusinessException.class, () -> routed.submit(request));
        assertTrue(failure.getMessage().contains("结果可能未知"));
        server.verify();
    }

    @Test void usesNativeAsyncImageEndpointAndReferenceInsteadOfChatCompletions() {
        server.expect(requestTo("https://dashscope.aliyuncs.com/api/v1/services/aigc/image-generation/generation"))
            .andExpect(method(HttpMethod.POST)).andExpect(header("X-DashScope-Async","enable"))
            .andExpect(header(HttpHeaders.AUTHORIZATION,"Bearer test-secret"))
            .andExpect(jsonPath("$.model").value("qwen-image-3.0"))
            .andExpect(jsonPath("$.input.messages[0].content[0].image").value("data:image/png;base64,AQI="))
            .andExpect(jsonPath("$.input.messages[0].content[1].text").value("布局"))
            .andExpect(jsonPath("$.parameters.prompt_extend").value(true)).andExpect(jsonPath("$.parameters.prompt_extend_mode").value("direct"))
            .andExpect(jsonPath("$.parameters.n").value(1))
            .andExpect(jsonPath("$.parameters.negative_prompt").value(" 低清晰度，规格表，多视图拼贴\n"))
            .andRespond(withSuccess("{\"output\":{\"task_id\":\"task-1\",\"task_status\":\"PENDING\"}}",MediaType.APPLICATION_JSON));
        var request=new Request(List.of(new byte[]{1,2}), "布局", " 低清晰度，规格表，多视图拼贴\n", new GenerationParameters(true, null));
        assertEquals("task-1",client.submit(request).taskId());
        assertFalse(client.settings().toString().contains("test-secret")); server.verify();
    }
    @Test void transmitsLayoutAndProductImagesInOrder() {
        server.expect(anything()).andExpect(jsonPath("$.model").value("qwen-image-3.0"))
            .andExpect(jsonPath("$.input.messages[0].content[0].image").value("data:image/png;base64,AQ=="))
            .andExpect(jsonPath("$.input.messages[0].content[1].image").value("data:image/png;base64,Ag=="))
            .andExpect(jsonPath("$.input.messages[0].content[2].text").value("商品外观"))
            .andExpect(jsonPath("$.parameters.negative_prompt").doesNotExist())
            .andRespond(withSuccess("{\"output\":{\"task_id\":\"task-2\"}}",MediaType.APPLICATION_JSON));
        var options=new GenerationParameters(true, null);
        client.submit(new Request(List.of(new byte[]{1},new byte[]{2}),"商品外观",options)); server.verify();
        assertThrows(BusinessException.class,()->client.submit(new Request(List.of(new byte[0],new byte[0],new byte[0],new byte[0]),"x",options)));
    }
    @Test void directPromptExtensionAndSeedAreSentForTheExplicitExperiment() {
        var options=new GenerationParameters(true, 1101L);
        server.expect(anything()).andExpect(jsonPath("$.parameters.prompt_extend").value(true)).andExpect(jsonPath("$.parameters.prompt_extend_mode").value("direct"))
            .andExpect(jsonPath("$.parameters.seed").value(1101)).andRespond(withSuccess("{\"output\":{\"task_id\":\"task-direct\"}}",MediaType.APPLICATION_JSON));
        client.submit(new Request(List.of(new byte[]{1}),"精简",options));server.verify();
    }
    @Test void pollsSameRegionAndDoesNotResubmit() {
        server.expect(requestTo("https://dashscope.aliyuncs.com/api/v1/tasks/task-1")).andExpect(method(HttpMethod.GET))
            .andRespond(withSuccess("{\"output\":{\"task_status\":\"RUNNING\"}}",MediaType.APPLICATION_JSON));
        assertEquals(Status.RUNNING,client.poll("task-1").status());
        assertThrows(BusinessException.class,()->client.poll("../other")); server.verify();
    }
    @Test void missingKeyWrongEndpointAndProviderErrorsAreExplicitAndRedacted() {
        var request=new Request(List.of(new byte[0]),"x",new GenerationParameters(true, null));
        var missing=model(client.base(),"");
        var wrong=model("https://dashscope.aliyuncs.com/compatible-mode/v1","test-secret");
        assertThrows(BusinessException.class,()->missing.submit(request));
        assertThrows(BusinessException.class,wrong::requireConfigured);
        server.expect(anything()).andRespond(withStatus(HttpStatus.FORBIDDEN).body("secret-provider-debug"));
        String error=assertThrows(BusinessException.class,()->client.submit(request)).getMessage();
        assertTrue(error.contains("权限")); assertFalse(error.contains("secret-provider-debug")); server.verify();
    }
}

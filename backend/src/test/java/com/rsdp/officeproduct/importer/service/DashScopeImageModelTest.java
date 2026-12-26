package com.rsdp.officeproduct.importer.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties.ModelConfig;
import com.rsdp.officeproduct.importer.service.render.RenderImageModelRegistry;
import com.rsdp.officeproduct.importer.office.service.RenderGenerationOptions;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Request;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Status;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.*;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class DashScopeImageModelTest {
    private final RestTemplate http=new RestTemplate();
    private final MockRestServiceServer server=MockRestServiceServer.bindTo(http).build();
    private final DashScopeImageModel client=model("https://dashscope.aliyuncs.com/api/v1", "test-secret");
    private DashScopeImageModel model(String baseUrl, String key) {
        var config = new ModelConfig();
        config.setModelId("local-id");
        config.setModelName("qwen-image-3.0");
        config.setBaseUrl(baseUrl);
        config.setApiKey(key);
        var factory = new DashScopeImageModel.Factory(http);
        return factory.create(RenderImageModelRegistry.settings(factory, config));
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
            .andExpect(jsonPath("$.parameters.negative_prompt").value(org.hamcrest.Matchers.containsString("低清晰度")))
            .andExpect(jsonPath("$.parameters.negative_prompt").value(org.hamcrest.Matchers.containsString("规格表")))
            .andExpect(jsonPath("$.parameters.negative_prompt").value(org.hamcrest.Matchers.containsString("多视图拼贴")))
            .andRespond(withSuccess("{\"output\":{\"task_id\":\"task-1\",\"task_status\":\"PENDING\"}}",MediaType.APPLICATION_JSON));
        var request=new Request(List.of(new byte[]{1,2}), "布局", RenderGenerationOptions.baseline());
        assertEquals("task-1",client.submit(request).taskId());
        assertFalse(client.settings().toString().contains("test-secret")); server.verify();
    }
    @Test void transmitsLayoutAndProductImagesInOrder() {
        server.expect(anything()).andExpect(jsonPath("$.model").value("qwen-image-3.0"))
            .andExpect(jsonPath("$.input.messages[0].content[0].image").value("data:image/png;base64,AQ=="))
            .andExpect(jsonPath("$.input.messages[0].content[1].image").value("data:image/png;base64,Ag=="))
            .andExpect(jsonPath("$.input.messages[0].content[2].text").value("商品外观"))
            .andRespond(withSuccess("{\"output\":{\"task_id\":\"task-2\"}}",MediaType.APPLICATION_JSON));
        var options=RenderGenerationOptions.baseline();
        client.submit(new Request(List.of(new byte[]{1},new byte[]{2}),"商品外观",options)); server.verify();
        assertThrows(BusinessException.class,()->client.submit(new Request(List.of(new byte[0],new byte[0],new byte[0],new byte[0]),"x",options)));
    }
    @Test void directPromptExtensionAndSeedAreSentForTheExplicitExperiment() {
        var options=RenderGenerationOptions.from("CONCISE_V11","GUIDE_PLAN_PRODUCT",true,1101L,1);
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
        var request=new Request(List.of(new byte[0]),"x",RenderGenerationOptions.baseline());
        var missing=model(client.base(),"");
        var wrong=model("https://dashscope.aliyuncs.com/compatible-mode/v1","test-secret");
        assertThrows(BusinessException.class,()->missing.submit(request));
        assertThrows(BusinessException.class,wrong::requireConfigured);
        server.expect(anything()).andRespond(withStatus(HttpStatus.FORBIDDEN).body("secret-provider-debug"));
        String error=assertThrows(BusinessException.class,()->client.submit(request)).getMessage();
        assertTrue(error.contains("权限")); assertFalse(error.contains("secret-provider-debug")); server.verify();
    }
}

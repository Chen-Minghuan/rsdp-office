package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OpenAiGatewayProperties;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.service.DashScopeImageModel;
import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class RenderImageModelResolverTest {
    @Test void readsOldRoutesButRejectsChangedFormatsAddressesAndBackgroundPolling() {
        var json = new ObjectMapper();
        var properties = new RenderProperties();
        String base = "https://render.example.test";
        for (String format : List.of("dashscope", "openAI")) {
            var model = new RenderProperties.ModelConfig();
            model.setBaseUrl(base);
            model.setModelName(format + "-model");
            (format.equals("dashscope") ? properties.getDashscope() : properties.getOpenAi()).add(model);
        }
        var registry = new RenderImageModelRegistry(properties, List.of(new DashScopeImageModel.Factory(null), new OpenAiImageModel.Factory(json)), new OpenAiGatewayProperties());
        try {
            var resolver = new RenderImageModelResolver(registry);
            var route = json.createObjectNode().put("protocol", "dashscope");
            assertInstanceOf(DashScopeImageModel.class, resolver.polling("dashscope-model", base, route));
            assertFalse(resolver.hasRetiredProtocol(route));
            route.remove("protocol");
            route.put("format", "dashscope");
            assertInstanceOf(DashScopeImageModel.class, resolver.polling("dashscope-model", base, route));
            route.put("modelName", "another-model");
            assertThrows(BusinessException.class, () -> resolver.polling("dashscope-model", base, route));
            route.remove("modelName");
            assertThrows(BusinessException.class, () -> resolver.polling("dashscope-model", base + "/other", route));
            route.put("format", "openai");
            assertThrows(BusinessException.class, () -> resolver.polling("dashscope-model", base, route));
            route.remove("format");
            route.put("protocol", "openai");
            assertEquals("openAI", RenderImageModelResolver.historicalFormat(route, "gemini"));
            assertThrows(BusinessException.class, () -> resolver.polling("openAI-model", base, route));
            assertThrows(BusinessException.class, () -> resolver.download("openAI-model", base, route));
            route.put("modelName", "openAI-model");
            assertInstanceOf(OpenAiImageModel.class, resolver.download("openAI-model", base, route));
            assertThrows(BusinessException.class, () -> resolver.download("openAI-model", base, route.deepCopy().removeAll().put("modelName", "openAI-model")));
            assertThrows(BusinessException.class, () -> resolver.download("openAI-model", base, route.deepCopy().put("modelName", "another-model")));
            assertThrows(BusinessException.class, () -> resolver.download("openAI-model", base + "/other", route));
            route.put("format", "gemini");
            assertTrue(resolver.hasRetiredProtocol(route));
            assertThrows(BusinessException.class, () -> resolver.download("openAI-model", base, route));
            route.put("modelName", "dashscope-model");
            assertThrows(BusinessException.class, () -> resolver.download("dashscope-model", base, route));
        } finally { registry.destroy(); }
    }
}

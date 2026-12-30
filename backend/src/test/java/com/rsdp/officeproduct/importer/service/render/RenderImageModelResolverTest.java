package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class RenderImageModelResolverTest {
    @Test void readsOldRoutesButRejectsChangedFormatsAddressesAndBackgroundPolling() {
        var json = new ObjectMapper();
        var properties = new RenderProperties();
        String base = "https://render.example.test";
        for (String format : List.of("gemini", "openAI")) {
            var model = new RenderProperties.ModelConfig();
            model.setBaseUrl(base);
            model.setModelName(format + "-model");
            (format.equals("gemini") ? properties.getGemini() : properties.getOpenAi()).add(model);
        }
        var registry = new RenderImageModelRegistry(properties, List.of(new TtapiImageModel.Factory(json), new OpenAiImageModel.Factory(json)));
        try {
            var resolver = new RenderImageModelResolver(registry);
            var route = json.createObjectNode().put("protocol", "ttapi");
            assertInstanceOf(TtapiImageModel.class, resolver.polling("gemini-model", base, route));
            route.put("protocol", "gemini");
            assertInstanceOf(TtapiImageModel.class, resolver.polling("gemini-model", base, route));
            route.remove("protocol");
            route.put("format", "gemini");
            assertInstanceOf(TtapiImageModel.class, resolver.polling("gemini-model", base, route));
            route.put("modelName", "another-model");
            assertThrows(BusinessException.class, () -> resolver.polling("gemini-model", base, route));
            route.remove("modelName");
            assertThrows(BusinessException.class, () -> resolver.polling("gemini-model", base + "/other", route));
            route.put("format", "openai");
            assertThrows(BusinessException.class, () -> resolver.polling("gemini-model", base, route));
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
            route.put("format", "ttapi");
            assertThrows(BusinessException.class, () -> resolver.download("openAI-model", base, route));
            route.put("modelName", "gemini-model");
            assertThrows(BusinessException.class, () -> resolver.download("gemini-model", base, route));
        } finally { registry.destroy(); }
    }
}

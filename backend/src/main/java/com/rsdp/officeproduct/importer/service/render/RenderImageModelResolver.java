package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.RenderPreviewRequest;
import com.rsdp.officeproduct.importer.office.service.RenderGenerationOptions;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Extension;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Option;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import java.util.List;
import java.util.Objects;

@Component
@RequiredArgsConstructor
public class RenderImageModelResolver {
    private final RenderImageModelRegistry registry;

    public record Options(List<String> models, List<Option> options) {}

    public Options options() {
        var options = registry.available();
        var ids = options.stream().map(Option::id).toList();
        return new Options(ids, options);
    }

    public String requestedId(String model) {
        if (model == null || model.isBlank()) throw new BusinessException("请先选择生图模型");
        return model;
    }

    public RenderImageModel resolve(String id) {
        var binding = registry.require(id);
        if (!binding.settings().enabled()) throw new BusinessException("所选效果图模型已停用，请重新选择");
        return binding;
    }

    public RenderGenerationOptions configure(RenderImageModel model, RenderPreviewRequest request, RenderGenerationOptions options) {
        return model.configure(options, request.isPreserveLayout(), request.getPromptMode() == null, request.getPromptExtend());
    }

    public ObjectNode manifest(RenderImageModel binding, RenderGenerationOptions options) {
        var generation = options.manifest();
        if (binding.settings().sampleGroup() != null) generation.put("sampleGroup", binding.settings().sampleGroup());
        if (binding.option().capabilities().promptExtend() == Extension.AUTOMATIC) generation.put("promptExtendMode", "automatic");
        return generation;
    }

    public Option historicalOption(String model) {
        var binding = registry.find(model);
        return binding == null ? null : binding.option();
    }

    public String platform(String model) {
        var binding = registry.find(model);
        return binding == null ? "生图平台" : binding.platform();
    }

    public int leaseMinutes(String model) {
        var binding = registry.find(model);
        return binding == null ? 12 : binding.leaseMinutes();
    }

    public RenderImageModel download(String id, String submittedBaseUrl, JsonNode route) {
        var binding = registry.require(id);
        var settings = binding.settings();
        if (!"openAI".equals(binding.option().format()) || !"openAI".equals(historicalFormat(route, ""))
            || !settings.modelName().equals(route.path("modelName").asText())
            || !Objects.equals(settings.connection().baseUrl(), submittedBaseUrl)) {
            throw new BusinessException("生图模型、协议或地址已变化，请核对下载配置");
        }
        return binding;
    }

    public RenderImageModel polling(String id, String submittedBaseUrl, JsonNode route) {
        var binding = registry.require(id);
        var settings = binding.settings();
        String savedFormat = historicalFormat(route, binding.option().format());
        if (!Objects.equals(settings.connection().baseUrl(), submittedBaseUrl) || binding.option().capabilities().background()
            || !settings.modelName().equals(route.path("modelName").asText(id))
            || !savedFormat.equals(binding.option().format())) {
            throw new BusinessException("生图服务配置已变化，请恢复提交时的模型、请求格式和地址后查询");
        }
        return binding;
    }

    static String historicalFormat(JsonNode route, String fallback) {
        String value = route.path("format").asText(route.path("protocol").asText(fallback));
        return RenderImageModelRegistry.migratedFormat(value);
    }
}

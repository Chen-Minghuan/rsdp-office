package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.RenderPreviewRequest;
import com.rsdp.officeproduct.importer.office.service.RenderGenerationOptions;
import com.rsdp.officeproduct.importer.service.render.RenderImageClient.Extension;
import com.rsdp.officeproduct.importer.service.render.RenderImageClient;
import com.rsdp.officeproduct.importer.service.render.RenderImageModelRegistry.Binding;
import com.rsdp.officeproduct.importer.service.render.RenderImageModelRegistry.Option;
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

    public Binding resolve(String id) {
        var binding = registry.require(id);
        if (!binding.enabled()) throw new BusinessException("所选效果图模型已停用，请重新选择");
        return binding;
    }

    public RenderGenerationOptions configure(Binding binding, RenderPreviewRequest request, RenderGenerationOptions options) {
        var capability = binding.option().capabilities();
        binding.client().requireConfigured(binding.option().id());
        if (options.seed() != null && !capability.seed()) throw new BusinessException("此模型不支持固定随机种子");
        var extension = capability.promptExtend();
        if (extension == Extension.AUTOMATIC && !options.promptExtend()) throw new BusinessException("此模型始终自动增强提示词");
        if (extension == Extension.NONE && Boolean.TRUE.equals(request.getPromptExtend())) {
            throw new BusinessException("此模型不支持 Direct 改写，请使用普通生成入口");
        }
        if (request.isPreserveLayout()) {
            return new RenderGenerationOptions(RenderGenerationOptions.PromptMode.CONCISE_V11,
                RenderGenerationOptions.ReferenceMode.GUIDE_PLAN_PRODUCT, Boolean.TRUE.equals(request.getPromptExtend()),
                options.seed(), options.sampleIndex());
        }
        var mode = capability.fixedScene() && request.getPromptMode() == null
            ? RenderGenerationOptions.PromptMode.CONCISE_V11 : options.promptMode();
        return new RenderGenerationOptions(mode, options.referenceMode(), extension != Extension.NONE && options.promptExtend(),
            options.seed(), options.sampleIndex());
    }

    public ObjectNode manifest(Binding binding, RenderGenerationOptions options) {
        var generation = options.manifest();
        if (binding.sampleGroup() != null) generation.put("sampleGroup", binding.sampleGroup());
        if (binding.option().capabilities().promptExtend() == Extension.AUTOMATIC) generation.put("promptExtendMode", "automatic");
        return generation;
    }

    public Option historicalOption(String model) {
        var binding = registry.find(model);
        return binding == null ? null : binding.option();
    }

    public String platform(String model) {
        var binding = registry.find(model);
        return binding == null ? "生图平台" : binding.client().platform();
    }

    public int leaseMinutes(String model) {
        var binding = registry.find(model);
        return binding == null ? 12 : binding.client().leaseMinutes();
    }

    public RenderImageClient polling(String id, String submittedBaseUrl, JsonNode route) {
        var binding = registry.require(id);
        var client = binding.client();
        if (!Objects.equals(binding.baseUrl(), submittedBaseUrl) || binding.option().capabilities().background()
            || !protocolMatches(route.path("format").asText(route.path("protocol").asText(binding.option().format())), binding.option().format())) {
            throw new BusinessException("生图服务配置已变化，请恢复提交时的请求格式和地址后查询");
        }
        return client;
    }

    private boolean protocolMatches(String saved, String current) {
        return canonicalProtocol(saved).equals(canonicalProtocol(current));
    }

    private String canonicalProtocol(String value) {
        if (value == null) return "";
        return switch (value.strip().toLowerCase(java.util.Locale.ROOT)) {
            case "ttapi", "gemini" -> "gemini";
            case "openai" -> "openai";
            default -> value.strip().toLowerCase(java.util.Locale.ROOT);
        };
    }
}

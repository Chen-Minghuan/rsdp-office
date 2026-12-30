package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.annotation.JsonUnwrapped;
import com.fasterxml.jackson.databind.JsonNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Capabilities;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.ExecutionMode;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Option;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import java.util.List;
import java.util.Objects;

@Component
@RequiredArgsConstructor
public class RenderImageModelResolver {
    private final RenderImageModelRegistry registry;

    public record Options(List<String> models, List<ModelOption> options) {}
    public record ModelCapabilities(@JsonUnwrapped Capabilities features, boolean background, boolean decorOrientationPlan) {}
    public record ModelOption(String id, String label, String format, String alternateFormat, ModelCapabilities capabilities) {
        public static ModelOption from(Option option) {
            return new ModelOption(option.id(), option.label(), option.format(), option.alternateFormat(),
                new ModelCapabilities(option.capabilities(), option.executionMode() == ExecutionMode.LOCAL_SYNC, option.decorOrientationPlan()));
        }
    }

    public Options options() {
        var options = registry.available().stream().map(ModelOption::from).toList();
        var ids = options.stream().map(ModelOption::id).toList();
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

    public ModelOption historicalOption(String model) {
        var binding = registry.find(model);
        return binding == null ? null : ModelOption.from(binding.option());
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
        if (!binding.option().canDeferDownload() || !binding.option().format().equals(historicalFormat(route, ""))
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
        if (!Objects.equals(settings.connection().baseUrl(), submittedBaseUrl) || binding.option().executionMode() != ExecutionMode.REMOTE_ASYNC
            || !settings.modelName().equals(route.path("modelName").asText(id))
            || !savedFormat.equals(binding.option().format())) {
            throw new BusinessException("生图服务配置已变化，请恢复提交时的模型、请求格式和地址后查询");
        }
        return binding;
    }

    public boolean hasRetiredProtocol(JsonNode route) {
        var format = historicalFormat(route, "");
        return !format.isEmpty() && !registry.supportsFormat(format);
    }

    static String historicalFormat(JsonNode route, String fallback) {
        String value = route.path("format").asText(route.path("protocol").asText(fallback));
        return RenderImageModelRegistry.canonicalFormat(value);
    }
}

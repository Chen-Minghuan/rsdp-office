package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import com.rsdp.officeproduct.importer.config.OpenAiGatewayProperties;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.config.VisionProperties;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.client.RestTemplate;

import java.io.IOException;
import java.util.List;
import java.util.Optional;

/** Selects the OpenAI-compatible connection for each drawing model. */
@Slf4j
@Service
@RequiredArgsConstructor
public class FloorPlanVisionClient {
    public static final String QWEN_MAX = "qwen4-max";
    public static final String GEMINI_NEON = "gemini-4-neon";
    public static final String GPT_SOL = "gpt-6.2-sol";
    public static final String GPT_ASTRA = "gpt-6.2-astra";
    private static final int NEON_IMAGE_REASONING_TOKENS = 16_384;

    private static final List<Model> MODELS = List.of(
        new Model(QWEN_MAX, "qwen", Gateway.DASHSCOPE),
        new Model(GEMINI_NEON, "gemini", Gateway.SHARED),
        new Model(GPT_SOL, "openai", Gateway.SHARED),
        new Model(GPT_ASTRA, "openai", Gateway.SHARED)
    );

    private final RestTemplate restTemplate;
    private final VisionProperties properties;
    private final ObjectMapper json;
    private final OpenAiGatewayProperties sharedGateway;

    enum Gateway {
        DASHSCOPE("dashscope", "DASHSCOPE_API_KEY", "DASHSCOPE_BASE_URL"),
        SHARED("openai-compatible", "RSDP_RENDER_OPENAI_API_KEY", "RSDP_RENDER_OPENAI_BASE_URL");

        final String id;
        final String keySetting;
        final String urlSetting;

        Gateway(String id, String keySetting, String urlSetting) {
            this.id = id;
            this.keySetting = keySetting;
            this.urlSetting = urlSetting;
        }
    }

    public record Model(String id, String source, Gateway gateway) {
        String gatewayId() { return gateway.id; }

        String magpieGroup(String business) {
            return switch (id) {
                case QWEN_MAX -> business;
                case GEMINI_NEON -> business + "-neon";
                case GPT_SOL -> business + "-sol";
                case GPT_ASTRA -> business + "-astra";
                default -> throw new IllegalArgumentException("未配置该图纸模型的路由组");
            };
        }
    }
    public record ModelOptions(String defaultModel, List<String> models) {}
    record Completion(String content, String requestId, String responseModel) {}

    static boolean isBuiltInGateway(String id) {
        return Gateway.DASHSCOPE.id.equals(id) || Gateway.SHARED.id.equals(id);
    }

    public ModelOptions modelOptions() {
        if (StringUtils.hasText(properties.getUrl())) return new ModelOptions(null, List.of());
        var available = MODELS.stream().filter(this::available).toList();
        return new ModelOptions(defaultFrom(available).map(Model::id).orElse(null), available.stream().map(Model::id).toList());
    }

    public Model defaultModel() {
        return defaultFrom(MODELS.stream().filter(this::available).toList()).orElse(MODELS.getFirst());
    }

    private Optional<Model> defaultFrom(List<Model> options) {
        String desired = properties.getDrawingModel();
        if (!StringUtils.hasText(desired)) {
            String legacy = StringUtils.hasText(properties.getModel()) ? properties.getModel().strip() : "";
            desired = MODELS.stream().anyMatch(model -> model.id().equals(legacy)) ? legacy : GPT_ASTRA;
        }
        String preferred = desired.strip();
        return options.stream().filter(model -> model.id().equals(preferred)).findFirst()
            .or(() -> options.stream().findFirst());
    }

    public Model select(String modelId) {
        if (StringUtils.hasText(properties.getUrl())) {
            throw new BusinessException("当前由外部图纸识别服务处理，请使用其模型配置");
        }
        var model = MODELS.stream().filter(option -> option.id().equals(modelId)).findFirst()
            .orElseThrow(() -> new BusinessException("该图纸识别模型不可选择，请重新选择模型"));
        requireConfigured(model);
        return model;
    }

    Connection requireConfigured(Model model) {
        if (!MODELS.contains(model)) throw new BusinessException("该图纸识别模型不可选择，请重新选择模型");
        var connection = connection(model);
        if (connection.apiKey().isEmpty()) {
            throw new BusinessException("图纸识别连接缺少密钥，请检查 " + model.gateway().keySetting + " 后重启");
        }
        if (!connection.validHttps()) {
            throw new BusinessException("图纸识别连接缺少有效地址，请检查 " + model.gateway().urlSetting);
        }
        return connection;
    }

    Completion complete(Model model, ArrayNode content, int maxTokens) throws IOException {
        var messages = json.createArrayNode();
        messages.addObject().put("role", "user").set("content", content);
        // The gateway counts Neon image reasoning against the response limit.
        int tokenLimit = GEMINI_NEON.equals(model.id()) ? maxTokens + NEON_IMAGE_REASONING_TOKENS : maxTokens;
        return completeMessages(restTemplate, model, messages, tokenLimit, "office-drawing");
    }

    Completion completeMessages(RestTemplate transport, Model model, ArrayNode messages, int maxTokens, String group) throws IOException {
        var connection = requireConfigured(model);
        String base = connection.baseUrl();
        String endpoint = base + (base.endsWith("/v1") ? "" : "/v1") + "/chat/completions";
        String requested = OfficeMagpie.model(base, model.id(), model.magpieGroup(group));
        var payload = json.createObjectNode().put("model", requested).put("stream", false);
        payload.putObject("response_format").put("type", "json_object");
        payload.set("messages", messages);
        if (GPT_SOL.equals(model.id())) {
            payload.put("reasoning_effort", "low").put("max_completion_tokens", maxTokens);
        } else {
            payload.put("temperature", 0).put("max_tokens", maxTokens);
            if (GEMINI_NEON.equals(model.id())) payload.put("reasoning_effort", "low");
            if (model.gateway() == Gateway.DASHSCOPE) payload.put("enable_thinking", false);
        }
        var headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setBearerAuth(connection.apiKey());
        try {
            var response = transport.postForEntity(endpoint, new HttpEntity<>(payload.toString(), headers), String.class);
            JsonNode body = json.readTree(response.getBody() == null ? "" : response.getBody());
            if (body == null || !body.isObject()) throw new IOException("Missing vision response object");
            String gatewayId = response.getHeaders().getFirst("x-oneapi-request-id");
            if (gatewayId == null) gatewayId = response.getHeaders().getFirst("request-id");
            return chatCompletion(model, body, gatewayId, maxTokens);
        } catch (RestClientResponseException failure) {
            int status = failure.getStatusCode().value();
            log.warn("图纸识别网关请求失败 gateway={} model={} status={}", model.gatewayId(), model.id(), status);
            String detail = switch (status) {
                case 401, 403 -> "密钥无效或模型权限不足，请检查后端配置";
                case 402 -> "账户额度不足，请检查网关余额";
                case 429 -> "请求限流或额度不足，请稍后重试并检查额度";
                case 404 -> "网关暂未提供所选模型，请核对该账号的模型列表";
                case 400 -> "网关拒绝了识别请求，请检查模型与图像格式";
                default -> "网关暂不可用，请稍后重试";
            };
            throw new BusinessException("图片/PDF 识别失败：" + detail);
        } catch (RestClientException failure) {
            throw new BusinessException("无法连接图纸识别网关或请求超时");
        }
    }

    private Completion chatCompletion(Model model, JsonNode body, String gatewayId, int maxTokens) {
        JsonNode choice = body.path("choices").path(0);
        String finishReason = choice.path("finish_reason").asText("");
        if (!"stop".equals(finishReason)) {
            JsonNode usage = body.path("usage");
            log.warn("图纸模型输出不完整 model={} finishReason={} completionTokens={} reasoningTokens={} tokenLimit={}",
                model.id(), finishReason.matches("[a-zA-Z0-9_]{1,32}") ? finishReason : "unknown",
                usage.path("completion_tokens").asInt(-1), usage.at("/completion_tokens_details/reasoning_tokens").asInt(-1),
                maxTokens);
            String message = "length".equals(finishReason) ? "模型识别输出达到网关上限" : "模型识别输出未完整完成";
            throw new BusinessException(message + "，请重试或将复杂图纸分成较小区域");
        }
        JsonNode content = choice.path("message").path("content");
        String text = content.asText("");
        if (content.isArray()) {
            StringBuilder blocks = new StringBuilder();
            for (JsonNode part : content) {
                if ("text".equals(part.path("type").asText()) && part.path("text").isTextual()) {
                    blocks.append(part.path("text").asText());
                }
            }
            text = blocks.toString();
        }
        return new Completion(text, body.path("id").asText(gatewayId), body.path("model").asText(null));
    }

    private boolean available(Model model) {
        var connection = connection(model);
        return !connection.apiKey().isEmpty() && connection.validHttps();
    }

    private Connection connection(Model model) {
        if (model.gateway() == Gateway.DASHSCOPE) {
            return new Connection(properties.getBaseUrl(), properties.getApiKey());
        }
        var override = new Connection(properties.getOpenAiBaseUrl(), properties.getOpenAiApiKey());
        return sharedGateway.resolve(override);
    }
}

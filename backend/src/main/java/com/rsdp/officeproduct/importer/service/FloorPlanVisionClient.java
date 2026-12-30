package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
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
import java.net.URI;
import java.util.List;

/** Drawing recognition through the same OpenAI-compatible gateway connection as render. */
@Slf4j
@Service
@RequiredArgsConstructor
public class FloorPlanVisionClient {
    public static final String QWEN_MAX = "qwen4-max";
    public static final String GEMINI_NEON = "gemini-4-neon";
    public static final String GPT_SOL = "gpt-6.2-sol";
    public static final String GPT_ASTRA = "gpt-6.2-astra";
    static final String GATEWAY = "openai-compatible";
    private static final String DEFAULT_BASE = "https://ai2.tokenspace.net.cn";
    private static final int NEON_IMAGE_REASONING_TOKENS = 16_384;

    private static final List<Model> MODELS = List.of(
        new Model(QWEN_MAX, "qwen"),
        new Model(GEMINI_NEON, "gemini"),
        new Model(GPT_SOL, "openai"),
        new Model(GPT_ASTRA, "openai")
    );

    private final RestTemplate restTemplate;
    private final VisionProperties properties;
    private final ObjectMapper json;

    public record Model(String id, String source) {}
    public record ModelOptions(String defaultModel, List<String> models) {}
    record Completion(String content, String requestId, String responseModel) {}

    public ModelOptions modelOptions() {
        if (StringUtils.hasText(properties.getUrl()) || !available()) return new ModelOptions(null, List.of());
        return new ModelOptions(defaultModel().id(), MODELS.stream().map(Model::id).toList());
    }

    public Model defaultModel() {
        String configured = properties.getModel();
        if (StringUtils.hasText(configured)) {
            var match = MODELS.stream().filter(option -> option.id().equals(configured.trim())).findFirst();
            if (match.isPresent()) return match.get();
        }
        return MODELS.getFirst();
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

    void requireConfigured(Model model) {
        if (!MODELS.contains(model)) throw new BusinessException("该图纸识别模型不可选择，请重新选择模型");
        if (!StringUtils.hasText(properties.getOpenAiApiKey())) {
            throw new BusinessException("尚未配置图纸识别网关密钥，请设置 RSDP_RENDER_OPENAI_API_KEY 后重启");
        }
        if (endpoint() == null) {
            throw new BusinessException("图纸识别网关地址无效，请检查 RSDP_RENDER_OPENAI_BASE_URL");
        }
    }

    Completion complete(Model model, ArrayNode content, int maxTokens) throws IOException {
        var messages = json.createArrayNode();
        messages.addObject().put("role", "user").set("content", content);
        // The gateway counts Neon image reasoning against the response limit.
        int tokenLimit = GEMINI_NEON.equals(model.id()) ? maxTokens + NEON_IMAGE_REASONING_TOKENS : maxTokens;
        return completeMessages(restTemplate, model, messages, tokenLimit);
    }

    Completion completeMessages(RestTemplate transport, Model model, ArrayNode messages, int maxTokens) throws IOException {
        requireConfigured(model);
        var payload = json.createObjectNode().put("model", model.id()).put("stream", false);
        payload.putObject("response_format").put("type", "json_object");
        payload.set("messages", messages);
        if (GPT_SOL.equals(model.id())) {
            payload.put("reasoning_effort", "low").put("max_completion_tokens", maxTokens);
        } else {
            payload.put("temperature", 0).put("max_tokens", maxTokens);
            if (GEMINI_NEON.equals(model.id())) payload.put("reasoning_effort", "low");
        }
        var headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setBearerAuth(properties.getOpenAiApiKey().strip());
        try {
            var response = transport.postForEntity(endpoint(), new HttpEntity<>(payload.toString(), headers), String.class);
            JsonNode body = json.readTree(response.getBody() == null ? "" : response.getBody());
            if (body == null || !body.isObject()) throw new IOException("Missing vision response object");
            String gatewayId = response.getHeaders().getFirst("x-oneapi-request-id");
            if (gatewayId == null) gatewayId = response.getHeaders().getFirst("request-id");
            return chatCompletion(model, body, gatewayId, maxTokens);
        } catch (RestClientResponseException failure) {
            int status = failure.getStatusCode().value();
            log.warn("图纸识别网关请求失败 model={} status={}", model.id(), status);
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

    private boolean available() {
        return StringUtils.hasText(properties.getOpenAiApiKey()) && endpoint() != null;
    }

    private String endpoint() {
        String setting = properties.getOpenAiBaseUrl();
        String base = StringUtils.hasText(setting) ? setting.strip().replaceAll("/+$", "") : DEFAULT_BASE;
        try {
            URI uri = URI.create(base);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null
                || uri.getQuery() != null || uri.getFragment() != null) return null;
            return base + (base.endsWith("/v1") ? "" : "/v1") + "/chat/completions";
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }
}

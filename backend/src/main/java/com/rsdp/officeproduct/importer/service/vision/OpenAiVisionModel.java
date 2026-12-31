package com.rsdp.officeproduct.importer.service.vision;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.client.RestTemplate;

import java.io.IOException;
import java.net.SocketTimeoutException;
import java.net.http.HttpTimeoutException;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

@Slf4j
public record OpenAiVisionModel(VisionModel.Settings settings, RestTemplate http, ObjectMapper json) implements VisionModel {
    private static final int MAX_IMAGE_BYTES = 20_000_000;

    @Component public record Factory(RestTemplate http, ObjectMapper json) implements VisionModel.Factory {
        public String protocol() { return "openAI"; }
        public VisionModel create(Settings settings) {
            return new OpenAiVisionModel(settings, http, json);
        }
    }

    @Override public VisionResult recognize(VisionRequest request) {
        long started = System.nanoTime();
        var report = json.createObjectNode().put("modelId", id()).put("protocol", settings.protocol())
            .put("requestedModel", settings.modelName()).put("maxTokens", request.maxTokens())
            .put("reasoningEffort", request.reasoningEffort());
        try {
            if (!settings.available()) throw new VisionFailure("UNAVAILABLE", report);
            if (!List.of("low", "medium", "high", "off").contains(request.reasoningEffort()) || request.maxTokens() <= 0
                || request.pngImages().isEmpty() || request.pngImages().stream().anyMatch(image -> image.length < 100 || image.length > MAX_IMAGE_BYTES))
                throw new VisionFailure("REQUEST_REJECTED", report);
            var headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_JSON);
            headers.setBearerAuth(settings.apiKey());
            String endpoint = settings.baseUrl() + (settings.baseUrl().endsWith("/v1") ? "" : "/v1") + "/chat/completions";
            var response = http.postForEntity(endpoint, new HttpEntity<>(payload(request), headers), byte[].class);
            recordHttp(report, response.getStatusCode().value(), response.getHeaders());
            if (!response.getStatusCode().is2xxSuccessful()) throw new VisionFailure("UNAVAILABLE", report);
            var bytes = response.getBody();
            if (bytes == null || bytes.length == 0) throw new VisionFailure("EMPTY_RESPONSE", report);
            return parse(json.reader().with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).readTree(bytes), report);
        } catch (RestClientResponseException failure) {
            int status = failure.getStatusCode().value();
            recordHttp(report, status, failure.getResponseHeaders());
            String reason = switch (status) {
                case 401, 403 -> "AUTH_FAILED";
                case 408, 504 -> "TIMEOUT";
                case 429 -> "RATE_LIMITED";
                default -> status >= 400 && status < 500 ? "REQUEST_REJECTED" : "UNAVAILABLE";
            };
            throw new VisionFailure(reason, report);
        } catch (ResourceAccessException failure) {
            boolean timeout = failure.contains(SocketTimeoutException.class) || failure.contains(HttpTimeoutException.class);
            throw new VisionFailure(timeout ? "TIMEOUT" : "UNAVAILABLE", report);
        } catch (IOException failure) {
            throw new VisionFailure("INVALID_RESPONSE", report);
        } catch (RestClientException | IllegalArgumentException failure) {
            throw new VisionFailure("UNAVAILABLE", report);
        } finally {
            report.put("elapsedMs", TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started));
            if (report.has("reason")) log.warn("Vision request failed: {}", report);
            else log.info("Vision request: {}", report);
        }
    }

    // Keep the registered name for capability decisions (e.g. Gemini's reasoning budget).
    private String wireModel() {
        if (!OfficeMagpie.enabled(settings.baseUrl())) return settings.modelName();
        return switch (id()) {
            case "gemini-hydrogen" -> OfficeMagpie.model(settings.baseUrl(), settings.modelName(), "office-layout-hydrogen");
            case "qwen-vision" -> OfficeMagpie.model(settings.baseUrl(), settings.modelName(), "office-layout");
            default -> settings.modelName(); // The isolated location model and legacy fallback already carry their group.
        };
    }

    private ObjectNode payload(VisionRequest request) {
        String lowerModel = settings.modelName().toLowerCase(Locale.ROOT);
        var payload = json.createObjectNode().put("model", wireModel()).put("stream", false)
            .put("temperature", request.temperature()).put("max_tokens", request.maxTokens());
        if (!"off".equals(request.reasoningEffort())) payload.put("reasoning_effort", request.reasoningEffort());
        boolean qwenLayout = OfficeMagpie.enabled(settings.baseUrl()) && "group/office-layout".equals(payload.path("model").asText());
        if ((settings.baseUrl().contains("dashscope.aliyuncs.com") || qwenLayout) && "off".equals(request.reasoningEffort())) {
            payload.put("enable_thinking", false);
        }
        if (!lowerModel.startsWith("claude")) {
            payload.putObject("response_format").put("type", "json_object");
        }
        var messages = payload.putArray("messages");
        if (!request.systemPrompt().isBlank()) {
            messages.addObject().put("role", "system").put("content", request.systemPrompt());
        }
        var content = messages.addObject().put("role", "user").putArray("content");
        content.addObject().put("type", "text").put("text", request.prompt());
        var images = request.pngImages();
        var mimeTypes = request.imageMimeTypes();
        for (int i = 0; i < images.size(); i++) {
            String mime = i < mimeTypes.size() && mimeTypes.get(i) != null && !mimeTypes.get(i).isBlank()
                ? mimeTypes.get(i) : "image/png";
            content.addObject().put("type", "image_url").putObject("image_url")
                .put("url", "data:" + mime + ";base64," + Base64.getEncoder().encodeToString(images.get(i)));
        }
        return payload;
    }

    private static void recordHttp(ObjectNode report, int status, HttpHeaders headers) {
        report.put("httpStatus", status);
        if (headers == null) return;
        identifier(report, "providerRequestId", headers.getFirst("request-id"));
        identifier(report, "providerRequestId", headers.getFirst("x-oneapi-request-id"));
    }

    private static void identifier(ObjectNode report, String key, String value) {
        if (value != null && value.matches("[a-zA-Z0-9_./:-]{1,160}")) report.put(key, value);
    }

    private static void tokens(ObjectNode report, String key, JsonNode value) {
        if (value.isIntegralNumber() && value.canConvertToInt() && value.intValue() >= 0) report.put(key, value.intValue());
    }

    private VisionResult parse(JsonNode body, ObjectNode report) throws IOException {
        if (body == null || body.isMissingNode() || body.isNull()) throw new VisionFailure("EMPTY_RESPONSE", report);
        identifier(report, "providerRequestId", body.path("id").textValue());
        identifier(report, "model", body.path("model").textValue());
        var usage = body.path("usage");
        tokens(report, "promptTokens", usage.path("prompt_tokens"));
        tokens(report, "cachedTokens", usage.at("/prompt_tokens_details/cached_tokens"));
        tokens(report, "completionTokens", usage.path("completion_tokens"));
        tokens(report, "reasoningTokens", usage.at("/completion_tokens_details/reasoning_tokens"));
        var choice = body.at("/choices/0");
        String finish = choice.path("finish_reason").asText("");
        identifier(report, "finishReason", finish);
        if ("length".equals(finish)) throw new VisionFailure("TOKEN_LIMIT", report);
        if (body.path("choices").isArray() && body.path("choices").isEmpty()) throw new VisionFailure("EMPTY_RESPONSE", report);
        if (!"stop".equalsIgnoreCase(finish) && !"end_turn".equalsIgnoreCase(finish)) throw new VisionFailure("INVALID_RESPONSE", report);
        var content = choice.at("/message/content");
        String value = content.isTextual() ? content.textValue().strip() : "";
        if (content.isArray()) {
            var text = new StringBuilder();
            for (var part : content) {
                if (!"text".equals(part.path("type").asText())) continue;
                if (!part.path("text").isTextual()) throw new VisionFailure("INVALID_RESPONSE", report);
                text.append(part.path("text").textValue());
            }
            value = text.toString().strip();
        } else if (content.isNumber() || content.isObject() || content.isBoolean()) {
            throw new VisionFailure("INVALID_RESPONSE", report);
        }
        if (value.isEmpty()) throw new VisionFailure("EMPTY_RESPONSE", report);
        if (value.startsWith("```") && value.endsWith("```") && value.contains("\n")) {
            value = value.substring(value.indexOf('\n') + 1, value.length() - 3).strip();
        }
        var parsed = json.reader().with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).readTree(value);
        if (!(parsed instanceof ObjectNode contentObject)) throw new VisionFailure("INVALID_RESPONSE", report);
        return new VisionResult(contentObject, report.path("model").asText(settings.modelName()),
            report.path("providerRequestId").asText(""), report);
    }
}

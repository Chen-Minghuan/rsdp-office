package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import lombok.RequiredArgsConstructor;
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
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.concurrent.TimeUnit;

@Component
@RequiredArgsConstructor
@Slf4j
public class GeminiVisionClient {
    private static final String MODEL = "gemini-4-hydrogen";
    private static final String GATEWAY_MODEL = "gemini-nano-banana-3";
    private final RenderProperties properties;
    private final RestTemplate http;
    private final ObjectMapper json;

    public enum Scope {
        VISION_FULL, VISION_REGION;

        public int maxTokens(int count) {
            return this == VISION_FULL ? Math.clamp(8192L + count * 200L, 16384, 32768)
                : Math.clamp(4096L + count * 200L, 8192, 16384);
        }
    }

    public static final class LocationFailure extends BusinessException {
        private final ObjectNode report;

        private LocationFailure(String reason, ObjectNode report) {
            super(reason);
            this.report = report.put("reason", reason);
        }

        public ObjectNode report() { return report; }
    }

    private RenderProperties.Connection connection(String instanceId) {
        return properties.getOpenAi().stream()
            .filter(RenderProperties.ModelConfig::isEnabled)
            .filter(config -> GATEWAY_MODEL.equals(config.getModelName().strip()))
            .filter(config -> Objects.requireNonNullElse(config.getModelId(), GATEWAY_MODEL).strip().equals(instanceId))
            .map(RenderProperties.ModelConfig::connection)
            .filter(connection -> connection.validHttps() && !connection.apiKey().isBlank())
            .findFirst().orElseThrow(() -> new BusinessException("商品定位所需的 Gemini OpenAI 连接不可用"));
    }

    public ObjectNode locateProducts(String instanceId, String prompt, List<byte[]> images, Scope scope, int count) {
        long started = System.nanoTime();
        int maxTokens = scope.maxTokens(count);
        String effort = properties.getProductHotspots().getReasoningEffort().strip().toLowerCase(Locale.ROOT);
        var report = json.createObjectNode().put("source", scope.name()).put("requestedModel", MODEL)
            .put("targetCount", count).put("maxTokens", maxTokens);
        try {
            if (!List.of("low", "medium", "high", "off", "").contains(effort)) throw new LocationFailure("REQUEST_REJECTED", report);
            report.put("reasoningEffort", effort.isBlank() ? "off" : effort);
            var connection = connection(instanceId);
            var payload = payload(prompt, images, maxTokens, effort);
            var headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_JSON);
            headers.setBearerAuth(connection.apiKey());
            String endpoint = connection.baseUrl() + (connection.baseUrl().endsWith("/v1") ? "" : "/v1") + "/chat/completions";
            var response = http.postForEntity(endpoint, new HttpEntity<>(payload, headers), byte[].class);
            recordHttp(report, response.getStatusCode().value(), response.getHeaders());
            if (!response.getStatusCode().is2xxSuccessful()) throw new LocationFailure("UNAVAILABLE", report);
            var bytes = response.getBody();
            if (bytes == null || bytes.length == 0) throw new LocationFailure("EMPTY_RESPONSE", report);
            return parse(json.reader().with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).readTree(bytes), report);
        } catch (LocationFailure failure) {
            throw failure;
        } catch (RestClientResponseException failure) {
            int status = failure.getStatusCode().value();
            recordHttp(report, status, failure.getResponseHeaders());
            String reason = switch (status) {
                case 401, 403 -> "AUTH_FAILED";
                case 408, 504 -> "TIMEOUT";
                case 429 -> "RATE_LIMITED";
                default -> status >= 400 && status < 500 ? "REQUEST_REJECTED" : "UNAVAILABLE";
            };
            throw new LocationFailure(reason, report);
        } catch (ResourceAccessException failure) {
            boolean timeout = failure.contains(SocketTimeoutException.class) || failure.contains(HttpTimeoutException.class);
            throw new LocationFailure(timeout ? "TIMEOUT" : "UNAVAILABLE", report);
        } catch (IOException failure) {
            throw new LocationFailure("INVALID_RESPONSE", report);
        } catch (RestClientException | BusinessException failure) {
            throw new LocationFailure("UNAVAILABLE", report);
        } finally {
            report.put("elapsedMs", TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started));
            if (report.has("reason")) log.warn("Gemini product location failed: {}", report);
            else log.info("Gemini product location: {}", report);
        }
    }

    private ObjectNode payload(String prompt, List<byte[]> images, int maxTokens, String effort) {
        var payload = json.createObjectNode().put("model", MODEL).put("stream", false)
            .put("temperature", 0).put("max_tokens", maxTokens);
        if (!effort.isBlank() && !"off".equals(effort)) payload.put("reasoning_effort", effort);
        payload.putObject("response_format").put("type", "json_object");
        var content = payload.putArray("messages").addObject().put("role", "user").putArray("content");
        content.addObject().put("type", "text").put("text", prompt);
        if (images == null || images.size() != 2) throw new BusinessException("商品定位需要成图和家具编号图");
        for (byte[] image : images) {
            if (image == null || image.length < 100 || image.length > RenderImageCodec.MAX_IMAGE_BYTES) throw new BusinessException("商品定位图片无效");
            content.addObject().put("type", "image_url").putObject("image_url").put("url", RenderImageCodec.pngDataUri(image));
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

    private ObjectNode parse(JsonNode body, ObjectNode report) throws IOException {
        if (body == null || body.isMissingNode() || body.isNull()) throw new LocationFailure("EMPTY_RESPONSE", report);
        identifier(report, "providerRequestId", body.path("id").textValue());
        identifier(report, "model", body.path("model").textValue());
        var usage = body.path("usage");
        tokens(report, "promptTokens", usage.path("prompt_tokens"));
        tokens(report, "completionTokens", usage.path("completion_tokens"));
        tokens(report, "reasoningTokens", usage.at("/completion_tokens_details/reasoning_tokens"));
        var choice = body.at("/choices/0");
        String finish = choice.path("finish_reason").asText("");
        identifier(report, "finishReason", finish);
        if ("length".equals(finish)) throw new LocationFailure("TOKEN_LIMIT", report);
        if (body.path("choices").isArray() && body.path("choices").isEmpty()) throw new LocationFailure("EMPTY_RESPONSE", report);
        if (!"stop".equals(finish)) throw new LocationFailure("INVALID_RESPONSE", report);
        var content = choice.at("/message/content");
        String value = content.isTextual() ? content.textValue().strip() : "";
        if (content.isArray()) {
            var text = new StringBuilder();
            for (var part : content) {
                if (!"text".equals(part.path("type").asText())) continue;
                if (!part.path("text").isTextual()) throw new LocationFailure("INVALID_RESPONSE", report);
                text.append(part.path("text").textValue());
            }
            value = text.toString().strip();
        } else if (content.isNumber() || content.isObject() || content.isBoolean()) {
            throw new LocationFailure("INVALID_RESPONSE", report);
        }
        if (value.isEmpty()) throw new LocationFailure("EMPTY_RESPONSE", report);
        if (value.startsWith("```") && value.endsWith("```") && value.contains("\n")) {
            value = value.substring(value.indexOf('\n') + 1, value.length() - 3).strip();
        }
        var parsed = json.reader().with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).readTree(value);
        if (parsed == null || !parsed.path("items").isArray()) throw new LocationFailure("INVALID_RESPONSE", report);
        var result = json.createObjectNode().put("model", report.path("model").asText(MODEL))
            .put("providerRequestId", report.path("providerRequestId").asText(""));
        result.set("items", parsed.get("items"));
        return result.set("diagnostics", report);
    }
}

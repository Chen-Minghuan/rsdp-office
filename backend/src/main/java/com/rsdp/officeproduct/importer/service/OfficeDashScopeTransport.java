package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Purpose;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;

import java.util.List;
import java.util.Map;

/** The internal Magpie provider carries a single native DashScope operation per chat request. */
public final class OfficeDashScopeTransport {
    private static final ObjectMapper JSON = new ObjectMapper().enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    private static final String PROTOCOL = "office-dashscope-v1";
    private final RestTemplate http;
    private final String baseUrl;
    private final HttpHeaders headers;

    public OfficeDashScopeTransport(RestTemplate http, String baseUrl, HttpHeaders headers) {
        if (!OfficeMagpie.enabled(baseUrl)) throw new IllegalArgumentException("百炼适配器仅用于 Office 内网网关");
        this.http = http;
        this.baseUrl = OfficeMagpie.BASE;
        this.headers = headers;
    }

    static String imageVariant(String model) {
        return switch (model) {
            case "qwen-image-3.0" -> "qwen";
            case "qwen-image-3.0-pro" -> "qwen-pro";
            default -> null;
        };
    }

    private String imageGroup(String model, Purpose purpose) {
        var variant = imageVariant(model);
        if (variant == null) throw new RestClientException("未配置该模型的路由组");
        return purpose.magpieGroup(variant);
    }

    JsonNode generate(String model, Purpose purpose, Map<String, ?> body) {
        return post(imageGroup(model, purpose), Map.of("protocol", PROTOCOL, "op", "generate", "body", body));
    }

    JsonNode poll(String model, Purpose purpose, String taskId) {
        return post(imageGroup(model, purpose), Map.of("protocol", PROTOCOL, "op", "poll", "taskId", taskId));
    }

    public JsonNode embed(Map<String, ?> body) {
        return post("office-embedding", Map.of("protocol", PROTOCOL, "op", "embed", "body", body));
    }

    private JsonNode post(String group, Map<String, ?> operation) {
        try {
            var message = Map.of("role", "user", "content", JSON.writeValueAsString(operation));
            var chat = Map.of("model", OfficeMagpie.model(baseUrl, null, group), "stream", false, "messages", List.of(message));
            var response = http.postForObject(baseUrl + "/chat/completions", new HttpEntity<>(chat, headers), JsonNode.class);
            if (response != null && !response.hasNonNull("error")) {
                var content = response.at("/choices/0/message/content");
                if (content.isTextual()) {
                    var nativeResponse = JSON.readTree(content.textValue());
                    if (nativeResponse.isObject()) return nativeResponse;
                }
            }
        } catch (JsonProcessingException invalid) {
            // A parser exception may include customer text, data URLs or an upstream diagnostic.
            throw new RestClientException("百炼适配器数据格式异常");
        }
        throw new RestClientException("百炼适配器响应无效");
    }
}

package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import com.rsdp.officeproduct.importer.config.VisionProperties;
import com.rsdp.officeproduct.importer.service.spatial.SpaceFunctionalZones;
import com.rsdp.officeproduct.importer.service.prompt.PromptResources;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** 图纸识别完成后由大模型把每个空间归入固定五个功能分区之一；失败或无法判断统一归其他区。 */
@Slf4j
@Service
public class SpaceFunctionalZoneClassifier {
    private static final String ZONE_GROUP = "office-zone";

    public record RoomBrief(String label, String roomType) {}

    private static final PromptResources.VersionedPrompt PROMPT =
        PromptResources.loadVersioned("prompts/vision/functional-zone-classification.md");

    public static String promptVersion() { return PROMPT.version(); }

    private final RestTemplate restTemplate;
    private final VisionProperties properties;
    private final ObjectMapper objectMapper;
    private final FloorPlanVisionClient vision;

    public SpaceFunctionalZoneClassifier(@Qualifier("functionalZoneRestTemplate") RestTemplate restTemplate,
                                         VisionProperties properties, ObjectMapper objectMapper, FloorPlanVisionClient vision) {
        this.restTemplate = restTemplate;
        this.properties = properties;
        this.objectMapper = objectMapper;
        this.vision = vision;
    }

    public List<String> classify(List<RoomBrief> rooms) {
        return classify(rooms, null);
    }

    public List<String> classify(List<RoomBrief> rooms, String recognitionModel) {
        if (rooms == null || rooms.isEmpty()) return List.of();
        List<String> fallback = new ArrayList<>();
        for (int i = 0; i < rooms.size(); i++) fallback.add(SpaceFunctionalZones.OTHER);
        try {
            var messages = objectMapper.createArrayNode();
            messages.addObject().put("role", "system").put("content", PROMPT.body());
            messages.addObject().put("role", "user").put("content", buildInput(rooms));
            int maxTokens = Math.min(8192, Math.max(1024, rooms.size() * 40));
            String content = recognitionModel == null
                ? classifyWithDashScope(messages, maxTokens)
                : vision.completeMessages(restTemplate, vision.select(recognitionModel), messages, maxTokens, ZONE_GROUP).content();
            JsonNode parsed = objectMapper.readTree(stripFence(content));
            if (parsed == null) throw new IllegalArgumentException("模型结果格式无效");
            JsonNode zones = parsed.isArray() ? parsed : parsed.path("zones");
            if (!zones.isArray()) throw new IllegalArgumentException("模型结果格式无效");
            Map<Integer, String> byIndex = new HashMap<>();
            for (JsonNode entry : zones) {
                if (!entry.isObject()) continue;
                int index = entry.path("index").asInt(-1);
                String raw = entry.path("functionalZone").asText("");
                String normalized = SpaceFunctionalZones.normalize(raw);
                if (index >= 0 && index < rooms.size() && normalized != null && SpaceFunctionalZones.isBuiltinCode(normalized)) {
                    byIndex.put(index, normalized);
                }
            }
            for (int i = 0; i < fallback.size(); i++) fallback.set(i, byIndex.getOrDefault(i, SpaceFunctionalZones.OTHER));
            return fallback;
        } catch (BusinessException | RestClientException | java.io.IOException | IllegalArgumentException failure) {
            log.warn("功能分区自动分类失败，空间默认归其他区: {}", failure.getClass().getSimpleName());
            return fallback;
        }
    }

    private String classifyWithDashScope(ArrayNode messages, int maxTokens) throws java.io.IOException {
        if (!StringUtils.hasText(properties.getApiKey()) || !StringUtils.hasText(properties.getBaseUrl())
            || !StringUtils.hasText(properties.getModel())) {
            throw new BusinessException("百炼功能分区配置为空");
        }
        String model = OfficeMagpie.model(properties.getBaseUrl(), properties.getModel().trim(), ZONE_GROUP);
        ObjectNode payload = objectMapper.createObjectNode().put("model", model)
            .put("stream", false).put("temperature", 0).put("max_tokens", maxTokens);
        if (properties.getModel().trim().toLowerCase(java.util.Locale.ROOT).startsWith("qwen")) payload.put("enable_thinking", false);
        payload.putObject("response_format").put("type", "json_object");
        payload.set("messages", messages);
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setBearerAuth(properties.getApiKey().trim());
        String endpoint = properties.getBaseUrl().strip().replaceAll("/+$", "") + "/chat/completions";
        String body = restTemplate.postForObject(endpoint, new HttpEntity<>(payload.toString(), headers), String.class);
        JsonNode response = objectMapper.readTree(body == null ? "" : body);
        if (response == null) throw new IllegalArgumentException("模型没有返回结果");
        JsonNode choice = response.path("choices").path(0);
        if (!"stop".equals(choice.path("finish_reason").asText())) throw new IllegalArgumentException("模型输出不完整");
        JsonNode content = choice.path("message").path("content");
        if (!content.isTextual()) throw new IllegalArgumentException("模型没有返回文本结果");
        return content.asText();
    }

    private String buildInput(List<RoomBrief> rooms) {
        ArrayNode array = objectMapper.createArrayNode();
        for (int i = 0; i < rooms.size(); i++) {
            RoomBrief room = rooms.get(i);
            ObjectNode item = array.addObject();
            item.put("index", i);
            item.put("label", room == null || room.label() == null ? "" : room.label());
            item.put("roomType", room == null || room.roomType() == null ? "OTHER" : room.roomType());
        }
        try {
            return objectMapper.writeValueAsString(array);
        } catch (Exception error) {
            return "[]";
        }
    }

    private String stripFence(String text) {
        String value = text == null ? "" : text.trim();
        if (value.startsWith("```")) {
            int lineEnd = value.indexOf('\n');
            if (lineEnd >= 0 && value.endsWith("```")) value = value.substring(lineEnd + 1, value.length() - 3).trim();
        }
        return value;
    }
}

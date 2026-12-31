package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import com.rsdp.officeproduct.importer.config.SpaceStructureProperties;
import com.rsdp.officeproduct.importer.office.dto.SpaceStructureDraftDto;
import com.rsdp.officeproduct.importer.service.prompt.PromptResources;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.client.RestTemplate;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@Slf4j
@Service
public class SpaceStructureClient {

    private static final int MAX_FLOORS = 50;
    private static final int MAX_ZONES_PER_FLOOR = 100;
    private static final int MAX_SPACES_PER_FLOOR = 500;
    private static final int MAX_NAME_LENGTH = 200;
    private static final String STRUCTURE_PROMPT = PromptResources.load("prompts/space-structure/structure.md");
    private static final String OCR_PROMPT = PromptResources.load("prompts/space-structure/ocr.md");

    private final RestTemplate restTemplate;
    private final SpaceStructureProperties properties;
    private final ObjectMapper objectMapper;

    public SpaceStructureClient(@Qualifier("spaceStructureRestTemplate") RestTemplate restTemplate,
                                SpaceStructureProperties properties) {
        this.restTemplate = restTemplate;
        this.properties = properties;
        this.objectMapper = new ObjectMapper();
    }

    public record ExistingFloor(String floorName, List<String> zoneNames) {
    }

    public record ExistingStructure(List<ExistingFloor> floors) {
        public ExistingStructure {
            floors = floors == null ? List.of() : List.copyOf(floors);
        }
    }

    public SpaceStructureDraftDto parseStructure(String sourceText) {
        return parseStructure(sourceText, null);
    }

    public SpaceStructureDraftDto parseStructure(String sourceText, ExistingStructure existingStructure) {
        validateConfiguration();
        if (!StringUtils.hasText(sourceText)) throw new BusinessException("文档内容为空，无法解析空间结构");
        if (sourceText.length() > properties.getMaxExtractedTextChars()) {
            throw new BusinessException("文档内容过长，请缩小页码范围后重试");
        }
        ObjectNode payload = textPayload(structurePrompt(existingStructure));
        ((ArrayNode) payload.path("messages")).addObject().put("role", "user").put("content", sourceText);
        JsonNode result = requestJson(payload, "空间结构解析");
        return readDraft(result);
    }

    private String structurePrompt(ExistingStructure existingStructure) {
        if (existingStructure == null || existingStructure.floors().isEmpty()) return STRUCTURE_PROMPT;
        StringBuilder reference = new StringBuilder();
        for (ExistingFloor floor : existingStructure.floors()) {
            if (floor == null) continue;
            String floorName = cleanReferenceName(floor.floorName());
            if (floorName == null) continue;
            List<String> zoneNames = new ArrayList<>();
            if (floor.zoneNames() != null) {
                for (String rawZone : floor.zoneNames()) {
                    String zoneName = cleanReferenceName(rawZone);
                    if (zoneName != null && !zoneNames.contains(zoneName)) zoneNames.add(zoneName);
                }
            }
            reference.append("- ").append(floorName);
            if (!zoneNames.isEmpty()) reference.append("：").append(String.join("、", zoneNames));
            reference.append('\n');
        }
        if (reference.isEmpty()) return STRUCTURE_PROMPT;
        return STRUCTURE_PROMPT
            + "\n\n项目已有楼层与功能分区（仅作为命名对齐参考，不是待解析文档，不要据此编造文档中没有的空间）：\n"
            + reference
            + "命名对齐规则：\n"
            + "1. 文档中的楼层与上述已有楼层表示同一楼层时（如 1F 与 一楼），floorName 优先沿用已有楼层名称。\n"
            + "2. 文档中的功能分区与上述已有功能分区表示同一分区时，name 优先沿用已有名称。\n"
            + "3. 只有存在明确对应关系时才沿用已有名称；确实属于新的楼层或功能分区时按文档原样输出，不要强行合并。\n";
    }

    private String cleanReferenceName(String raw) {
        if (!StringUtils.hasText(raw)) return null;
        String value = raw.replaceAll("[\\r\\n\\t]+", " ").replaceAll("\\s+", " ").trim();
        if (value.isEmpty()) return null;
        return value.length() > MAX_NAME_LENGTH ? value.substring(0, MAX_NAME_LENGTH) : value;
    }

    public String transcribePage(byte[] png) {
        validateConfiguration();
        if (png == null || png.length < 100 || png.length > 20_000_000) {
            throw new BusinessException("扫描页图片无效，无法识别");
        }
        ObjectNode payload = objectMapper.createObjectNode();
        payload.put("model", OfficeMagpie.model(properties.getBaseUrl(), properties.getModel().trim(), "office-ocr"))
            .put("stream", false)
            .put("enable_thinking", false)
            .put("temperature", 0)
            .put("max_tokens", 4000);
        payload.putObject("response_format").put("type", "json_object");
        ArrayNode messages = payload.putArray("messages");
        messages.addObject().put("role", "system").put("content", OCR_PROMPT);
        ArrayNode content = messages.addObject().put("role", "user").putArray("content");
        content.addObject().put("type", "text").put("text", "请识别并转写这一页文档图片。");
        content.addObject().put("type", "image_url").putObject("image_url")
            .put("url", "data:image/png;base64," + Base64.getEncoder().encodeToString(png));
        JsonNode result = requestJson(payload, "扫描页识别");
        JsonNode text = result.path("text");
        if (!text.isTextual() || !StringUtils.hasText(text.asText())) {
            throw new BusinessException("扫描页没有识别到文字，请确认图片清晰后重试");
        }
        return text.asText().trim();
    }

    private ObjectNode textPayload(String systemPrompt) {
        ObjectNode payload = objectMapper.createObjectNode();
        payload.put("model", OfficeMagpie.model(properties.getBaseUrl(), properties.getModel().trim(), "office-space"))
            .put("stream", false)
            .put("enable_thinking", false)
            .put("temperature", 0)
            .put("max_tokens", 4096);
        payload.putObject("response_format").put("type", "json_object");
        ArrayNode messages = payload.putArray("messages");
        messages.addObject().put("role", "system").put("content", systemPrompt);
        return payload;
    }

    private JsonNode requestJson(ObjectNode payload, String action) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setBearerAuth(properties.getApiKey().trim());
        String endpoint = properties.getBaseUrl().trim().replaceAll("/+$", "") + "/chat/completions";
        try {
            String body = restTemplate.postForObject(endpoint, new HttpEntity<>(payload.toString(), headers), String.class);
            JsonNode choice = objectMapper.readTree(body == null ? "" : body).path("choices").path(0);
            if (!"stop".equals(choice.path("finish_reason").asText())) {
                throw new BusinessException(action + "返回不完整，请重试");
            }
            JsonNode content = choice.path("message").path("content");
            if (!content.isTextual()) throw new BusinessException(action + "没有返回有效内容");
            JsonNode result = objectMapper.readTree(stripFence(content.asText()));
            if (result == null || !result.isObject()) {
                throw new BusinessException(action + "不是有效的结构化结果，请重试");
            }
            return result;
        } catch (BusinessException e) {
            throw e;
        } catch (RestClientResponseException e) {
            int status = e.getStatusCode().value();
            log.warn("{}模型请求失败，HTTP {}", action, status);
            String detail = switch (status) {
                case 401, 403 -> "模型密钥无效或权限不足，请检查后端配置";
                case 429 -> "模型请求限流或额度不足，请稍后重试";
                case 400, 404 -> "模型或接口地址不可用，请检查空间解析模型配置";
                default -> "模型服务暂不可用，请稍后重试";
            };
            throw new BusinessException(action + "失败：" + detail);
        } catch (RestClientException e) {
            throw new BusinessException("无法连接" + action + "服务或请求超时，请稍后重试");
        } catch (IOException | IllegalArgumentException e) {
            throw new BusinessException(action + "不是有效的结构化结果，请重试");
        }
    }

    private SpaceStructureDraftDto readDraft(JsonNode result) {
        JsonNode floorsNode = result.path("floors");
        if (!floorsNode.isArray()) throw new BusinessException("解析结果缺少楼层列表，请重试");
        Map<String, FloorBuilder> floors = new LinkedHashMap<>();
        for (JsonNode floorNode : floorsNode) {
            String floorName = cleanName(floorNode.path("floorName").asText(""));
            if (floorName == null) continue;
            FloorBuilder floor = floors.computeIfAbsent(floorName.toLowerCase(Locale.ROOT), ignored -> new FloorBuilder(floorName));
            JsonNode zonesNode = floorNode.path("zones");
            if (zonesNode.isArray()) {
                for (JsonNode zoneNode : zonesNode) {
                    String zoneName = cleanName(zoneNode.path("name").asText(""));
                    List<String> rawSpaces = readNames(zoneNode.path("spaces"));
                    if (zoneName == null) {
                        for (String space : rawSpaces) floor.addUngrouped(space);
                        continue;
                    }
                    ZoneBuilder zone = floor.zones.computeIfAbsent(zoneName.toLowerCase(Locale.ROOT), ignored -> new ZoneBuilder(zoneName));
                    for (String space : rawSpaces) if (floor.addSpace(space)) zone.spaces.add(space);
                }
            }
            for (String space : readNames(floorNode.path("ungroupedSpaces"))) {
                floor.addUngrouped(space);
            }
        }
        List<SpaceStructureDraftDto.Floor> draftFloors = new ArrayList<>();
        int floorCount = 0;
        for (FloorBuilder floor : floors.values()) {
            List<SpaceStructureDraftDto.Zone> zones = new ArrayList<>();
            for (ZoneBuilder zone : floor.zones.values()) {
                if (zone.spaces.isEmpty()) continue;
                zones.add(new SpaceStructureDraftDto.Zone(zone.name, null, List.copyOf(zone.spaces)));
            }
            List<String> ungrouped = List.copyOf(floor.ungroupedSpaces);
            if (zones.isEmpty() && ungrouped.isEmpty()) continue;
            if (++floorCount > MAX_FLOORS) throw new BusinessException("解析出的楼层过多，请缩小页码范围后重试");
            floor.checkLimits();
            draftFloors.add(new SpaceStructureDraftDto.Floor(floor.name, zones, ungrouped));
        }
        if (draftFloors.isEmpty()) throw new BusinessException("未从文档中解析出楼层和空间，请检查文档内容后重试");
        return new SpaceStructureDraftDto(draftFloors);
    }

    private List<String> readNames(JsonNode node) {
        List<String> names = new ArrayList<>();
        if (!node.isArray()) return names;
        for (JsonNode item : node) {
            String name = cleanName(item.isTextual() ? item.asText() : item.path("name").asText(""));
            if (name != null) names.add(name);
        }
        return names;
    }

    private String cleanName(String raw) {
        if (raw == null) return null;
        String name = raw.trim().replaceAll("\\s+", " ");
        if (name.isEmpty()) return null;
        if (name.length() > MAX_NAME_LENGTH) {
            throw new BusinessException("解析出的名称过长，请检查文档内容");
        }
        return name;
    }

    private static final class FloorBuilder {
        final String name;
        final Map<String, ZoneBuilder> zones = new LinkedHashMap<>();
        final List<String> ungroupedSpaces = new ArrayList<>();
        final java.util.Set<String> spaceKeys = new java.util.HashSet<>();

        FloorBuilder(String name) {
            this.name = name;
        }

        boolean addSpace(String space) {
            return spaceKeys.add(space.toLowerCase(Locale.ROOT));
        }

        void addUngrouped(String space) {
            if (addSpace(space)) ungroupedSpaces.add(space);
        }

        void checkLimits() {
            if (zones.size() > MAX_ZONES_PER_FLOOR) {
                throw new BusinessException("解析出的功能分区过多，请缩小页码范围后重试");
            }
            if (spaceKeys.size() > MAX_SPACES_PER_FLOOR) {
                throw new BusinessException("解析出的空间过多，请缩小页码范围后重试");
            }
        }
    }

    private static final class ZoneBuilder {
        final String name;
        final List<String> spaces = new ArrayList<>();

        ZoneBuilder(String name) {
            this.name = name;
        }
    }

    private void validateConfiguration() {
        if (!StringUtils.hasText(properties.getApiKey())) {
            throw new BusinessException("尚未配置空间结构解析密钥，请在后端 DASHSCOPE_API_KEY 中填写后重启");
        }
        if (!StringUtils.hasText(properties.getBaseUrl()) || !StringUtils.hasText(properties.getModel())) {
            throw new BusinessException("空间结构解析接口地址或模型配置为空");
        }
    }

    private String stripFence(String text) {
        String result = text.trim();
        if (result.startsWith("```")) {
            int firstLine = result.indexOf('\n');
            if (firstLine >= 0 && result.endsWith("```")) {
                result = result.substring(firstLine + 1, result.length() - 3).trim();
            }
        }
        return result;
    }
}

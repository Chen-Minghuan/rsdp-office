package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import com.rsdp.officeproduct.importer.config.RequirementsSummaryProperties;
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

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

@Slf4j
@Service
public class RequirementsSummaryClient {
    private static final int MAX_KEY_POINTS = 8;
    private static final int MAX_KEY_POINT_LENGTH = 160;
    private static final int MAX_CHUNKS = 12;
    private static final long SUMMARY_BUDGET_NANOS = Duration.ofMinutes(2).toNanos();
    private static final String SYSTEM_PROMPT = PromptResources.load("prompts/requirements/summary.md");

    private final RestTemplate restTemplate;
    private final RequirementsSummaryProperties properties;
    private final ObjectMapper objectMapper;

    public RequirementsSummaryClient(@Qualifier("requirementsSummaryRestTemplate") RestTemplate restTemplate,
                                     RequirementsSummaryProperties properties, ObjectMapper objectMapper) {
        this.restTemplate = restTemplate;
        this.properties = properties;
        this.objectMapper = objectMapper;
    }

    public List<String> summarize(String sourceText) {
        validateConfiguration();
        if (!StringUtils.hasText(sourceText)) throw new BusinessException("项目需求内容不能为空");
        long startedAt = System.nanoTime();
        List<String> chunks = chunks(sourceText);
        if (chunks.size() > MAX_CHUNKS) {
            throw new BusinessException("需求资料总量超过单次总结上限，请精简附件或手工补充后重试");
        }
        if (chunks.size() == 1) {
            return requireKeyPoints(requestSummary(chunks.getFirst(), startedAt));
        }

        Set<String> partialPoints = new LinkedHashSet<>();
        for (String chunk : chunks) {
            partialPoints.addAll(requestSummary(chunk, startedAt));
        }
        if (partialPoints.isEmpty()) {
            throw new BusinessException("未从项目需求资料中提取到明确需求");
        }
        StringBuilder mergeInput = new StringBuilder("请合并以下来自同一项目不同文档片段的需求要点，去除重复并保留冲突：");
        int index = 1;
        for (String point : partialPoints) mergeInput.append('\n').append(index++).append(". ").append(point);
        return requireKeyPoints(requestSummary(mergeInput.toString(), startedAt));
    }

    private List<String> requestSummary(String sourceText, long startedAt) {
        requireTimeRemaining(startedAt);
        ObjectNode payload = objectMapper.createObjectNode();
        payload.put("model", OfficeMagpie.model(properties.getBaseUrl(), properties.getModel().trim(), "office-requirements"))
            .put("stream", false)
            .put("enable_thinking", false)
            .put("temperature", 0)
            .put("max_tokens", 1200);
        payload.putObject("response_format").put("type", "json_object");
        ArrayNode messages = payload.putArray("messages");
        messages.addObject().put("role", "system").put("content", SYSTEM_PROMPT);
        messages.addObject().put("role", "user").put("content", sourceText);

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setBearerAuth(properties.getApiKey().trim());
        String endpoint = properties.getBaseUrl().trim().replaceAll("/+$", "") + "/chat/completions";
        try {
            String body = restTemplate.postForObject(endpoint, new HttpEntity<>(payload.toString(), headers), String.class);
            requireTimeRemaining(startedAt);
            JsonNode choice = objectMapper.readTree(body == null ? "" : body).path("choices").path(0);
            if (!"stop".equals(choice.path("finish_reason").asText())) {
                throw new BusinessException("项目需求总结返回不完整，请重试");
            }
            JsonNode content = choice.path("message").path("content");
            if (!content.isTextual()) throw new BusinessException("项目需求总结没有返回有效内容");
            JsonNode result = objectMapper.readTree(stripFence(content.asText()));
            return readKeyPoints(result);
        } catch (BusinessException e) {
            throw e;
        } catch (RestClientResponseException e) {
            int status = e.getStatusCode().value();
            log.warn("项目需求总结模型请求失败，HTTP {}", status);
            String detail = switch (status) {
                case 401, 403 -> "模型密钥无效或权限不足，请检查后端配置";
                case 429 -> "模型请求限流或额度不足，请稍后重试";
                case 400, 404 -> "模型或接口地址不可用，请检查总结模型配置";
                default -> "模型服务暂不可用，请稍后重试";
            };
            throw new BusinessException("项目需求总结失败：" + detail);
        } catch (RestClientException e) {
            throw new BusinessException("无法连接项目需求总结服务或请求超时，请稍后重试");
        } catch (java.io.IOException | IllegalArgumentException e) {
            throw new BusinessException("项目需求总结不是有效的结构化结果，请重试");
        }
    }

    private static void requireTimeRemaining(long startedAt) {
        if (System.nanoTime() - startedAt >= SUMMARY_BUDGET_NANOS) {
            throw new BusinessException("项目需求总结耗时过长，请精简资料后重试");
        }
    }

    private static List<String> requireKeyPoints(List<String> points) {
        if (points.isEmpty()) {
            throw new BusinessException("未从项目需求资料中提取到明确需求");
        }
        return points;
    }

    private List<String> chunks(String sourceText) {
        int maximum = properties.getChunkInputChars();
        if (maximum <= 0) throw new IllegalStateException("项目需求分块长度配置无效");
        List<String> chunks = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        for (String paragraph : sourceText.split("\\n\\n", -1)) {
            if (!StringUtils.hasText(paragraph)) continue;
            if (paragraph.length() > maximum) {
                if (!current.isEmpty()) {
                    chunks.add(current.toString());
                    current.setLength(0);
                }
                int offset = 0;
                while (offset < paragraph.length()) {
                    chunks.add(paragraph.substring(offset, Math.min(offset + maximum, paragraph.length())));
                    offset += maximum;
                }
            } else if (current.length() + paragraph.length() + 2 > maximum) {
                if (!current.isEmpty()) chunks.add(current.toString());
                current = new StringBuilder(paragraph);
            } else {
                if (!current.isEmpty()) current.append("\n\n");
                current.append(paragraph);
            }
        }
        if (!current.isEmpty()) chunks.add(current.toString());
        return chunks;
    }

    private List<String> readKeyPoints(JsonNode result) {
        if (result == null || !result.isObject() || !result.path("keyPoints").isArray()) {
            throw new BusinessException("项目需求总结缺少关键点列表");
        }
        Set<String> unique = new LinkedHashSet<>();
        for (JsonNode node : result.path("keyPoints")) {
            if (!node.isTextual() || !StringUtils.hasText(node.asText())) {
                throw new BusinessException("项目需求总结包含空白关键点");
            }
            String point = node.asText().trim();
            if (point.length() > MAX_KEY_POINT_LENGTH) {
                throw new BusinessException("项目需求总结关键点过长");
            }
            unique.add(point);
        }
        if (unique.size() > MAX_KEY_POINTS) {
            throw new BusinessException("项目需求总结关键点数量不符合要求");
        }
        return new ArrayList<>(unique);
    }

    private void validateConfiguration() {
        if (!StringUtils.hasText(properties.getApiKey())) {
            throw new BusinessException("尚未配置项目需求总结密钥，请在后端 DASHSCOPE_API_KEY 中填写后重启");
        }
        if (!StringUtils.hasText(properties.getBaseUrl()) || !StringUtils.hasText(properties.getModel())) {
            throw new BusinessException("项目需求总结接口地址或模型配置为空");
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

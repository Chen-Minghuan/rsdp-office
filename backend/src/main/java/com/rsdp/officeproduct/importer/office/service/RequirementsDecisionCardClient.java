package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import com.rsdp.officeproduct.importer.config.RequirementsSummaryProperties;
import com.rsdp.officeproduct.importer.office.dto.OfficeDecisionAnswerDto;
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
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Slf4j
@Service
public class RequirementsDecisionCardClient {
    private static final long BUDGET_NANOS = Duration.ofSeconds(45).toNanos();
    private static final String SYSTEM_PROMPT = PromptResources.load("prompts/requirements/decision-card.md");

    private final RestTemplate restTemplate;
    private final RequirementsSummaryProperties properties;
    private final ObjectMapper objectMapper;

    public RequirementsDecisionCardClient(@Qualifier("requirementsSummaryRestTemplate") RestTemplate restTemplate,
                                          RequirementsSummaryProperties properties, ObjectMapper objectMapper) {
        this.restTemplate = restTemplate;
        this.properties = properties;
        this.objectMapper = objectMapper;
    }

    public Map<String, OfficeDecisionAnswerDto> extract(String sourceText) {
        validateConfiguration();
        if (!StringUtils.hasText(sourceText)) return Map.of();
        long startedAt = System.nanoTime();
        ObjectNode payload = objectMapper.createObjectNode();
        payload.put("model", OfficeMagpie.model(properties.getBaseUrl(), properties.getModel().trim(), "office-decisions"))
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
            if (System.nanoTime() - startedAt >= BUDGET_NANOS) {
                throw new BusinessException("项目需求识别耗时过长，请稍后重试");
            }
            JsonNode choice = objectMapper.readTree(body == null ? "" : body).path("choices").path(0);
            if (!"stop".equals(choice.path("finish_reason").asText())) {
                throw new BusinessException("项目需求识别返回不完整，请重试");
            }
            JsonNode content = choice.path("message").path("content");
            if (!content.isTextual()) throw new BusinessException("项目需求识别没有返回有效内容");
            JsonNode result = objectMapper.readTree(stripFence(content.asText()));
            return parseResult(result, sourceText);
        } catch (BusinessException e) {
            throw e;
        } catch (RestClientResponseException e) {
            int status = e.getStatusCode().value();
            log.warn("项目需求决策卡模型请求失败，HTTP {}", status);
            String detail = switch (status) {
                case 401, 403 -> "模型密钥无效或权限不足，请检查后端配置";
                case 429 -> "模型请求限流或额度不足，请稍后重试";
                case 400, 404 -> "模型或接口地址不可用，请检查总结模型配置";
                default -> "模型服务暂不可用，请稍后重试";
            };
            throw new BusinessException("项目需求识别失败：" + detail);
        } catch (RestClientException e) {
            throw new BusinessException("无法连接项目需求识别服务或请求超时，请稍后重试");
        } catch (java.io.IOException | IllegalArgumentException e) {
            throw new BusinessException("项目需求识别不是有效的结构化结果，请重试");
        }
    }

    private Map<String, OfficeDecisionAnswerDto> parseResult(JsonNode result, String sourceText) {
        if (result == null || !result.isObject()) {
            throw new BusinessException("项目需求识别结果格式无效，请重试");
        }
        Map<String, OfficeDecisionAnswerDto> answers = new LinkedHashMap<>();
        Iterator<String> fields = result.fieldNames();
        while (fields.hasNext()) {
            String category = fields.next();
            if (!DecisionCardAnswerValidator.isCategory(category)) continue;
            JsonNode node = result.get(category);
            if (node == null || node.isNull() || !node.isObject()) continue;
            try {
                @SuppressWarnings("unchecked")
                Map<String, Object> raw = objectMapper.convertValue(node, Map.class);
                Map<String, Object> normalized = DecisionCardAnswerValidator.normalize(category, raw);
                if (DecisionCardAnswerValidator.isUnresolvedExtraction(category, normalized)) continue;
                if ("redlines".equals(category) && Boolean.TRUE.equals(normalized.get("noneExplicit"))
                    && !DecisionCardAnswerValidator.hasExplicitNoRestrictionStatement(sourceText)) continue;
                OfficeDecisionAnswerDto dto = new OfficeDecisionAnswerDto();
                dto.setValue(normalized);
                dto.setSource("ai");
                answers.put(category, dto);
            } catch (BusinessException invalidCategory) {
                log.warn("项目需求决策卡题目 {} 的识别结果无效，按未匹配处理: {}", category, invalidCategory.getMessage());
            }
        }
        return answers;
    }

    private void validateConfiguration() {
        if (!StringUtils.hasText(properties.getApiKey())) {
            throw new BusinessException("尚未配置项目需求识别密钥，请在后端 DASHSCOPE_API_KEY 中填写后重启");
        }
        if (!StringUtils.hasText(properties.getBaseUrl()) || !StringUtils.hasText(properties.getModel())) {
            throw new BusinessException("项目需求识别接口地址或模型配置为空");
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

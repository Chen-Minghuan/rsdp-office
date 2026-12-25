package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.service.prompt.PromptResources;
import com.rsdp.officeproduct.importer.office.service.RenderGenerationOptions;
import lombok.RequiredArgsConstructor;
import org.springframework.http.*;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.client.RestClientException;
import java.util.Base64;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

@RequiredArgsConstructor
public class QwenImageClient {
    private static final String NEGATIVE = PromptResources.load("prompts/render/negative.md").strip();
    private final RestTemplate http;
    private final Connection connection;

    public boolean available() {
        return !connection.apiKey().isBlank() && validBaseUrl();
    }

    public void requireConfigured(String model) {
        requireConnection();
        if (model == null || model.isBlank()) throw new BusinessException("缺少生图模型");
    }

    private void requireConnection() {
        if (connection.apiKey().isBlank()) throw new BusinessException("尚未配置百炼生图密钥，请检查生图服务配置");
        if (!validBaseUrl()) throw new BusinessException("生图地址须为百炼原生接口，末尾到 /api/v1");
    }

    private boolean validBaseUrl() {
        return connection.validHttps() && base().endsWith("/api/v1");
    }

    public JsonNode submit(String model, List<byte[]> references, String prompt, RenderGenerationOptions options) {
        requireConfigured(model);
        if (references == null || references.isEmpty() || references.size() > 3) throw new BusinessException("生成参考图数量须为 1 至 3 张");
        List<Map<String, String>> content = new ArrayList<>();
        for (byte[] reference : references) content.add(Map.of("image", "data:image/png;base64," + Base64.getEncoder().encodeToString(reference)));
        content.add(Map.of("text", prompt));
        java.util.LinkedHashMap<String,Object> parameters=new java.util.LinkedHashMap<>();parameters.put("n",1);parameters.put("size","1536*1024");parameters.put("prompt_extend",options.promptExtend());
        if(options.promptExtend())parameters.put("prompt_extend_mode","direct");if(options.seed()!=null)parameters.put("seed",options.seed());
        parameters.put("watermark",false);parameters.put("negative_prompt",NEGATIVE);
        var body = Map.of("model", model, "input", Map.of("messages", List.of(Map.of("role", "user", "content", content))),"parameters",parameters);
        HttpHeaders headers = headers();
        headers.set("X-DashScope-Async", "enable");
        return exchange(base() + "/services/aigc/image-generation/generation", HttpMethod.POST, new HttpEntity<>(body, headers));
    }

    public JsonNode poll(String taskId, String submittedBaseUrl) {
        requireConnection();
        if (!base().equals(submittedBaseUrl)) throw new BusinessException("生图服务地域配置已变化，请恢复提交任务时的 RSDP_RENDER_BASE_URL 后查询");
        if (taskId == null || !taskId.matches("[A-Za-z0-9_-]{1,128}")) throw new BusinessException("生图服务返回的任务 ID 无效");
        return exchange(submittedBaseUrl + "/tasks/" + taskId, HttpMethod.GET, new HttpEntity<>(headers()));
    }

    public String base() { return connection.baseUrl(); }

    private HttpHeaders headers() {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(connection.apiKey());
        headers.setContentType(MediaType.APPLICATION_JSON);
        return headers;
    }

    private JsonNode exchange(String url, HttpMethod method, HttpEntity<?> entity) {
        try {
            JsonNode result = http.exchange(url, method, entity, JsonNode.class).getBody();
            if (result == null || result.hasNonNull("code")) throw new BusinessException("生图服务未受理请求，请核对模型权限、余额及输入内容");
            return result;
        } catch (HttpStatusCodeException e) {
            int status = e.getStatusCode().value();
            if (status == 401 || status == 403) throw new BusinessException("生图鉴权失败，请核对密钥、地域及模型调用权限");
            if (status == 429) throw new BusinessException("生图服务限流或额度不足，请稍后重试并检查百炼额度");
            if (status == 400 || status == 404) throw new BusinessException("生图请求被拒绝，请核对原生接口地址、模型地域支持及内容要求");
            throw new BusinessException("生图服务暂时不可用，请稍后重试");
        } catch (ResourceAccessException e) {
            throw new BusinessException("生图服务连接超时，提交结果可能未知；请先在百炼核对请求记录，避免重复计费");
        } catch (RestClientException e) {
            throw new BusinessException("生图服务响应无法读取，请先核对百炼请求记录后重试");
        }
    }
}

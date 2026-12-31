package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel;
import org.springframework.stereotype.Component;
import org.springframework.http.*;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.client.RestClientException;
import java.util.Base64;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

public record DashScopeImageModel(RestTemplate http, RenderImageModel.Settings settings) implements RenderImageModel {
    @Component
    public record Factory(RestTemplate http) implements RenderImageModel.Factory {
        public String format() { return "dashscope"; }
        public PromptProtocol promptProtocol() { return new PromptProtocol(false, true, Integer.MAX_VALUE); }
        public ExecutionMode executionMode() { return ExecutionMode.REMOTE_ASYNC; }
        public Capabilities supported() { return new Capabilities(false, false, false, true, true, Extension.DIRECT, true, 3); }
        public DashScopeImageModel create(Settings settings) { return new DashScopeImageModel(http, settings); }
    }
    public String platform() { return "百炼"; }
    public boolean available() { return !settings.connection().apiKey().isBlank() && validBaseUrl(); }
    public Result submit(Request request) {
        validate(request);
        JsonNode response = send(request);
        return Result.accepted(response.path("output").path("task_id").asText(), response.path("request_id").asText(null));
    }
    public Result poll(String taskId) {
        return poll(taskId, Purpose.SPACE);
    }
    @Override public Result poll(String taskId, Purpose purpose) {
        JsonNode response = pollResponse(taskId, purpose);
        JsonNode output = response.path("output");
        String status = output.path("task_status").asText();
        String requestId = response.path("request_id").asText(null);
        for (JsonNode choice : output.path("choices")) for (JsonNode part : choice.path("message").path("content"))
            if (part.hasNonNull("image")) return Result.polled(status, requestId, part.path("image").asText());
        return Result.polled(status, requestId, null);
    }
    public String download(RenderPreviewFiles files, String id, String url) {
        return files.download(id, url, host -> host.endsWith(".aliyuncs.com") || settings().allowedImageHosts().contains(host));
    }

    public void requireConfigured() {
        if (settings.connection().apiKey().isBlank()) throw new BusinessException("尚未配置百炼生图密钥，请检查生图服务配置");
        if (!validBaseUrl()) throw new BusinessException(OfficeMagpie.enabled(base())
            ? "未配置该模型的 Office 生图路由组" : "生图地址须为百炼原生接口，末尾到 /api/v1");
    }

    private boolean validBaseUrl() {
        if (OfficeMagpie.enabled(base())) return OfficeDashScopeTransport.imageVariant(settings.modelName()) != null;
        return settings.connection().validHttps() && base().endsWith("/api/v1");
    }

    private JsonNode send(Request request) {
        var options = request.options();
        List<Map<String, String>> content = new ArrayList<>();
        for (byte[] reference : request.references()) content.add(Map.of("image", "data:image/png;base64," + Base64.getEncoder().encodeToString(reference)));
        content.add(Map.of("text", request.prompt()));
        java.util.LinkedHashMap<String,Object> parameters=new java.util.LinkedHashMap<>();parameters.put("n",1);parameters.put("size","1536*1024");parameters.put("prompt_extend",options.promptExtend());
        if(options.promptExtend())parameters.put("prompt_extend_mode","direct");if(options.seed()!=null)parameters.put("seed",options.seed());
        parameters.put("watermark",false);
        if (request.negativePrompt() != null) parameters.put("negative_prompt", request.negativePrompt());
        var body = Map.of("model", settings.modelName(), "input", Map.of("messages", List.of(Map.of("role", "user", "content", content))),"parameters",parameters);
        HttpHeaders headers = headers();
        if (OfficeMagpie.enabled(base())) {
            var adapter = new OfficeDashScopeTransport(http, base(), headers);
            return exchange(() -> adapter.generate(settings.modelName(), request.purpose(), body));
        }
        headers.set("X-DashScope-Async", "enable");
        return exchange(() -> http.exchange(base() + "/services/aigc/image-generation/generation", HttpMethod.POST,
            new HttpEntity<>(body, headers), JsonNode.class).getBody());
    }

    private JsonNode pollResponse(String taskId, Purpose purpose) {
        requireConfigured();
        if (taskId == null || !taskId.matches("[A-Za-z0-9_-]{1,128}")) throw new BusinessException("生图服务返回的任务 ID 无效");
        if (OfficeMagpie.enabled(base())) {
            var adapter = new OfficeDashScopeTransport(http, base(), headers());
            return exchange(() -> adapter.poll(settings.modelName(), purpose, taskId));
        }
        return exchange(() -> http.exchange(base() + "/tasks/" + taskId, HttpMethod.GET,
            new HttpEntity<>(headers()), JsonNode.class).getBody());
    }

    public String base() { return settings.connection().baseUrl(); }

    private HttpHeaders headers() {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(settings.connection().apiKey());
        headers.setContentType(MediaType.APPLICATION_JSON);
        return headers;
    }

    private JsonNode exchange(Supplier<JsonNode> call) {
        try {
            JsonNode result = call.get();
            if (OfficeMagpie.enabled(base()) && result != null && "DashScopeResponseUnknown".equals(result.path("code").asText())) {
                throw new BusinessException("百炼生图响应异常，结果可能未知，请先核对平台记录以免重复计费");
            }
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

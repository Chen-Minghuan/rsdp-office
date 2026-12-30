package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import java.io.IOException;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;

public final class TtapiImageClient extends RenderImageHttpClient {
    private static final Duration TIMEOUT = Duration.ofSeconds(35);

    public TtapiImageClient(Connection connection, ObjectMapper json) { super(connection, json); }

    public record Submission(String jobId, String requestId) {}
    public record Result(String status, String imageUrl) {}

    public Submission submit(String model, List<byte[]> references, String prompt) {
        var response = send(submitRequest(model, references, prompt));
        JsonNode result = read(response);
        String jobId = result.path("data").path("jobId").asText();
        if (!"SUCCESS".equals(result.path("status").asText()) || !validJobId(jobId)) {
            throw new BusinessException("TTAPI 未返回有效任务，请核对平台记录、内容要求和额度后重试");
        }
        return new Submission(jobId, response.headers().firstValue("TTAPI-Request-Id").orElse(null));
    }

    HttpRequest submitRequest(String model, List<byte[]> references, String prompt) {
        var builder = authorized("/gemini/image/generate");
        var images = references.stream().map(RenderImageCodec::pngDataUri).toList();
        return postJson(builder, Map.of("model", model, "prompt", prompt, "refer_images", images,
            "sync_return", false, "aspect_ratio", "3:2", "image_size", "1K"));
    }

    private HttpRequest.Builder authorized(String path) {
        return request(path, TIMEOUT).header("TT-API-KEY", connection.apiKey());
    }

    public Result poll(String jobId) {
        if (!validJobId(jobId)) throw new BusinessException("TTAPI 任务编号无效");
        var response = send(authorized("/gemini/image/fetch?jobId=" + jobId).GET().build());
        if (response.statusCode() == 400 && "\"jobId\" not found.".equals(parse(response).path("message").asText())) {
            return new Result("UNKNOWN", null);
        }
        JsonNode result = read(response);
        return switch (result.path("status").asText()) {
            case "ON_QUEUE", "PENDING" -> new Result("PENDING", null);
            case "IN_PROGRESS", "RUNNING" -> new Result("RUNNING", null);
            case "SUCCESS" -> new Result("SUCCEEDED", result.path("data").path("image_url").asText(null));
            case "FAILED", "CANCELED" -> new Result("FAILED", null);
            case "NOT_FOUND" -> new Result("UNKNOWN", null);
            default -> throw new BusinessException("暂时无法读取 TTAPI 生图任务状态，请稍后查询");
        };
    }

    private JsonNode read(HttpResponse<byte[]> response) {
        return switch (response.statusCode()) {
            case 200 -> parse(response);
            case 401, 403 -> throw new BusinessException("TTAPI 生图鉴权失败，请核对密钥和账号状态");
            case 402 -> throw new BusinessException("TTAPI 生图额度不足，请检查平台余额");
            case 429 -> throw new BusinessException("TTAPI 生图请求过多，请稍后重试");
            default -> throw new BusinessException("TTAPI 生图接口返回 HTTP " + response.statusCode() + "，请核对平台记录");
        };
    }

    private JsonNode parse(HttpResponse<byte[]> response) {
        try {
            JsonNode result = json.readTree(response.body());
            if (result == null || !result.isObject()) throw new BusinessException("TTAPI 生图响应格式无效");
            return result;
        } catch (IOException error) {
            throw new BusinessException("无法读取 TTAPI 生图响应，请核对平台记录");
        }
    }

    private static boolean validJobId(String jobId) {
        return jobId != null && jobId.matches("[A-Za-z0-9_-]{1,128}");
    }
}

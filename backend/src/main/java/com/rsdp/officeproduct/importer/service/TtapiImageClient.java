package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class TtapiImageClient {
    public static final String MODEL = "gemini-nano-banana-3";
    public static final String BASE_URL = "https://api.ttapi.org";
    private static final Duration TIMEOUT = Duration.ofSeconds(35);
    private final RenderProperties properties;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10))
        .followRedirects(HttpClient.Redirect.NEVER).build();

    public boolean available() {
        String key = properties.getTtapi().getApiKey();
        return key != null && !key.isBlank();
    }

    public void requireConfigured() {
        if (!available()) throw new BusinessException("尚未配置 TTAPI 生图密钥，请设置 RSDP_RENDER_TTAPI_API_KEY");
    }

    public Submission submit(List<byte[]> references, String prompt) {
        var response = send(generationRequest(references, prompt));
        JsonNode result = read(response);
        String jobId = result.path("data").path("jobId").asText();
        if (!"SUCCESS".equals(result.path("status").asText()) || !validJobId(jobId)) {
            throw new BusinessException("TTAPI 未返回有效任务，请核对平台记录、内容要求和额度后重试");
        }
        return new Submission(jobId, response.headers().firstValue("TTAPI-Request-Id").orElse(null));
    }

    HttpRequest generationRequest(List<byte[]> references, String prompt) {
        var builder = request("/gemini/image/generate");
        var images = references.stream()
            .map(image -> "data:image/png;base64," + Base64.getEncoder().encodeToString(image)).toList();
        try {
            byte[] body = json.writeValueAsBytes(Map.of("model", MODEL, "prompt", prompt, "refer_images", images,
                "sync_return", false, "aspect_ratio", "3:2", "image_size", "1K"));
            return builder.header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
        } catch (IOException error) {
            throw new BusinessException("无法准备 TTAPI 生图请求");
        }
    }

    public Result poll(String jobId) {
        if (!validJobId(jobId)) throw new BusinessException("TTAPI 任务编号无效");
        var response = send(request("/gemini/image/fetch?jobId=" + jobId).GET().build());
        if (response.statusCode() == 400 && "\"jobId\" not found.".equals(parse(response).path("message").asText())) {
            return new Result("UNKNOWN", null);
        }
        return decodeResult(read(response));
    }

    Result decodeResult(JsonNode response) {
        return switch (response.path("status").asText()) {
            case "ON_QUEUE", "PENDING" -> new Result("PENDING", null);
            case "IN_PROGRESS", "RUNNING" -> new Result("RUNNING", null);
            case "SUCCESS" -> new Result("SUCCEEDED", response.path("data").path("image_url").asText(null));
            case "FAILED", "CANCELED" -> new Result("FAILED", null);
            case "NOT_FOUND" -> new Result("UNKNOWN", null);
            default -> throw new BusinessException("暂时无法读取 TTAPI 生图任务状态，请稍后查询");
        };
    }

    private HttpRequest.Builder request(String path) {
        requireConfigured();
        return HttpRequest.newBuilder(URI.create(BASE_URL + path)).timeout(TIMEOUT)
            .header("TT-API-KEY", properties.getTtapi().getApiKey().strip());
    }

    private HttpResponse<byte[]> send(HttpRequest request) {
        try {
            return http.send(request, HttpResponse.BodyHandlers.ofByteArray());
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new BusinessException("TTAPI 生图连接已中断，请核对平台记录");
        } catch (IOException error) {
            throw new BusinessException("TTAPI 生图连接异常，请核对平台记录以免重复生成");
        }
    }

    private JsonNode read(HttpResponse<byte[]> response) {
        switch (response.statusCode()) {
            case 200 -> { }
            case 401, 403 -> throw new BusinessException("TTAPI 生图鉴权失败，请核对密钥和账号状态");
            case 402 -> throw new BusinessException("TTAPI 生图额度不足，请检查平台余额");
            case 429 -> throw new BusinessException("TTAPI 生图请求过多，请稍后重试");
            default -> throw new BusinessException("TTAPI 生图接口返回 HTTP " + response.statusCode() + "，请核对平台记录");
        }
        return parse(response);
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

    public record Submission(String jobId, String requestId) {}
    public record Result(String status, String imageUrl) {}
}

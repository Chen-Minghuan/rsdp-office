package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.service.render.RenderImageClient;
import org.springframework.stereotype.Component;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

@RequiredArgsConstructor
public class MiniMaxImageClient implements DisposableBean, RenderImageClient {
    @Component
    public record Factory(ObjectMapper json) implements RenderImageClient.Factory {
        public Set<String> formats() { return Set.of("minimax"); }
        public MiniMaxImageClient create(Connection connection) { return new MiniMaxImageClient(connection, json); }
    }
    private static final Set<String> BASE_URLS = Set.of("https://api.minimax.cn/v1", "https://api.minimax.io/v1");
    private static final Duration TIMEOUT = Duration.ofSeconds(615);
    private static final int MAX_RESPONSE_BYTES = 28_000_000;
    private final Connection connection;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10))
        .followRedirects(HttpClient.Redirect.NEVER).build();
    private final ThreadPoolTaskExecutor workers = workers();

    public String format() { return "minimax"; }
    public String platform() { return "MiniMax"; }
    public Capabilities capabilities() { return new Capabilities(true, true, true, false, false, Extension.AUTOMATIC, false, true, 3); }
    public boolean available() { return !connection.apiKey().isBlank() && BASE_URLS.contains(base()); }
    public int leaseMinutes() { return 12; }
    public void requireConfigured(String model) { requireConfigured(); }
    public void execute(Runnable task) { workers.execute(task); }
    public Result submit(Request request) {
        var result = generate(request.model(), request.references(), request.prompt());
        return Result.generated(result.requestId(), result.png(), null);
    }

    public void requireConfigured() {
        if (connection.apiKey().isBlank()) throw new BusinessException("尚未配置 MiniMax 生图密钥，请检查生图服务配置");
        if (!BASE_URLS.contains(base())) throw new BusinessException("MiniMax 生图地址须为中国站或国际站的官方 /v1 接口");
    }

    public String base() {
        return connection.baseUrl();
    }

    public GeneratedImage generate(String model, List<byte[]> references, String prompt) {
        HttpRequest request = request(model, references, prompt);
        var response = http.sendAsync(request, MiniMaxImageClient::boundedBody);
        try {
            var result = response.get(TIMEOUT.toSeconds(), TimeUnit.SECONDS);
            return decode(result.statusCode(), result.body());
        } catch (InterruptedException error) {
            response.cancel(true);
            Thread.currentThread().interrupt();
            throw new BusinessException("MiniMax 生图连接已中断，结果可能未知，请核对平台记录后重试");
        } catch (ExecutionException | TimeoutException error) {
            response.cancel(true);
            throw new BusinessException("MiniMax 生图连接或响应异常，结果可能未知，请核对平台记录以免重复计费");
        }
    }

    HttpRequest request(String model, List<byte[]> references, String prompt) {
        requireConfigured();
        if (references == null || references.isEmpty() || references.size() > 3) throw new BusinessException("空间生图参考图数量须为 1 至 3 张");
        if (prompt == null || prompt.isBlank() || prompt.codePointCount(0, prompt.length()) > 32_000) {
            throw new BusinessException("MiniMax 生图提示词超出限制，请精简空间装修要求或减少单次模块数");
        }
        var images = references.stream()
            .map(image -> Map.of("image_url", "data:image/png;base64," + Base64.getEncoder().encodeToString(image)))
            .toList();
        try {
            byte[] body = json.writeValueAsBytes(Map.of("model", model, "prompt", prompt, "images", images,
                "n", 1, "size", "1536x1024", "output_format", "png", "response_format", "b64_json"));
            if (body.length > 64 * 1024 * 1024) throw new BusinessException("MiniMax 生图参考图超过请求大小限制");
            return HttpRequest.newBuilder(URI.create(base() + "/images/edits"))
                .timeout(TIMEOUT)
                .header("Authorization", "Bearer " + connection.apiKey())
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
        } catch (IOException error) {
            throw new BusinessException("无法准备 MiniMax 生图请求");
        }
    }

    GeneratedImage decode(int status, byte[] body) {
        switch (status) {
            case 401, 403 -> throw new BusinessException("MiniMax 生图鉴权失败，请核对密钥、地域和 H3 模型权限");
            case 402, 429 -> throw new BusinessException("MiniMax 生图额度不足或请求过多，请检查平台额度后重试");
            case 400, 413, 422 -> throw new BusinessException("MiniMax 拒绝生成，请检查参考图、装修要求和内容限制");
            case 200 -> { }
            default -> throw new BusinessException("MiniMax 生图响应异常，请核对平台记录后重试");
        }
        try {
            JsonNode result = json.readTree(body);
            if (result == null) throw new BusinessException("MiniMax 生图没有返回图片，请核对平台记录");
            JsonNode image = result.path("data").path(0);
            if (image.hasNonNull("error") || !image.path("b64_json").isTextual()) {
                throw new BusinessException("MiniMax 生图没有返回图片，请核对内容要求和平台记录");
            }
            return new GeneratedImage(result.path("request_id").asText(null), Base64.getDecoder().decode(image.path("b64_json").textValue()));
        } catch (IOException | IllegalArgumentException error) {
            throw new BusinessException("无法读取 MiniMax 生图结果，请核对平台记录后重试");
        }
    }

    private static HttpResponse.BodySubscriber<byte[]> boundedBody(HttpResponse.ResponseInfo response) {
        if (response.statusCode() != 200) return HttpResponse.BodySubscribers.replacing(new byte[0]);
        var bytes = new ByteArrayOutputStream();
        var reader = HttpResponse.BodySubscribers.ofByteArrayConsumer(chunk -> chunk.ifPresent(part -> {
            if (part.length > MAX_RESPONSE_BYTES - bytes.size()) throw new BusinessException("MiniMax 生图响应超过保存限制");
            bytes.writeBytes(part);
        }));
        return HttpResponse.BodySubscribers.mapping(reader, ignored -> bytes.toByteArray());
    }

    private static ThreadPoolTaskExecutor workers() {
        var executor = new ThreadPoolTaskExecutor();
        executor.setThreadNamePrefix("minimax-render-");
        executor.setCorePoolSize(2);
        executor.setMaxPoolSize(2);
        executor.setQueueCapacity(0);
        executor.setDaemon(true);
        executor.initialize();
        return executor;
    }

    @Override public void destroy() { workers.shutdown(); http.close(); }

    public record GeneratedImage(String requestId, byte[] png) {}
}

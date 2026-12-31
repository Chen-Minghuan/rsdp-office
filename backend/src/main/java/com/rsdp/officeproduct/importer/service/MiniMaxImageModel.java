package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel;
import org.springframework.stereotype.Component;
import lombok.RequiredArgsConstructor;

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
public class MiniMaxImageModel implements RenderImageModel {
    @Component
    public record Factory(ObjectMapper json) implements RenderImageModel.Factory {
        public PromptProtocol promptProtocol() { return new PromptProtocol(false, false, 32_000); }
        public String format() { return "minimax"; }
        public ExecutionMode executionMode() { return ExecutionMode.LOCAL_SYNC; }
        public Capabilities supported() { return new Capabilities(true, true, true, false, false, Extension.AUTOMATIC, false, 3); }
        public MiniMaxImageModel create(Settings settings) { return new MiniMaxImageModel(settings, json); }
    }
    private static final Set<String> BASE_URLS = Set.of("https://api.minimax.cn/v1", "https://api.minimax.io/v1");
    private static final Duration TIMEOUT = Duration.ofSeconds(615);
    private static final int MAX_RESPONSE_BYTES = 28_000_000;
    private final Settings settings;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10))
        .followRedirects(HttpClient.Redirect.NEVER).build();

    public Settings settings() { return settings; }
    public String platform() { return "MiniMax"; }
    public boolean available() {
        return !settings.connection().apiKey().isBlank()
            && (BASE_URLS.contains(base()) || OfficeMagpie.enabled(base()) && magpieVariant() != null);
    }
    public int leaseMinutes() { return 12; }
    public Result submit(Request input) {
        validate(input);
        var request = request(input.references(), input.prompt(), input.purpose());
        var result = generate(request);
        return Result.generated(result.requestId(), result.png(), null);
    }

    private String magpieVariant() {
        return switch (settings.modelName()) {
            case "MiniMax-H3-Image" -> "h3";
            case "MiniMax-H3-Image-Highspeed" -> "h3-fast";
            default -> null;
        };
    }

    public void requireConfigured() {
        if (settings.connection().apiKey().isBlank()) throw new BusinessException("尚未配置 MiniMax 生图密钥，请检查生图服务配置");
        if (OfficeMagpie.enabled(base())) {
            if (magpieVariant() == null) throw new BusinessException("未配置该 MiniMax 生图模型的路由组");
            return;
        }
        if (!BASE_URLS.contains(base())) throw new BusinessException("MiniMax 生图地址须为中国站或国际站的官方 /v1 接口");
    }

    public String base() {
        return settings.connection().baseUrl();
    }

    private GeneratedImage generate(HttpRequest request) {
        var response = http.sendAsync(request, MiniMaxImageModel::boundedBody);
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

    HttpRequest request(List<byte[]> references, String prompt) {
        return request(references, prompt, Purpose.SPACE);
    }

    HttpRequest request(List<byte[]> references, String prompt, Purpose purpose) {
        requireConfigured();
        if (references == null || references.isEmpty() || references.size() > 3) throw new BusinessException("空间生图参考图数量须为 1 至 3 张");
        if (prompt == null || prompt.isBlank() || prompt.codePointCount(0, prompt.length()) > 32_000) {
            throw new BusinessException("MiniMax 生图提示词超出限制，请精简空间装修要求或减少单次模块数");
        }
        var images = references.stream()
            .map(image -> Map.of("image_url", "data:image/png;base64," + Base64.getEncoder().encodeToString(image)))
            .toList();
        try {
            var payload = Map.of("model", settings.modelName(), "prompt", prompt, "images", images,
                "n", 1, "size", "1536x1024", "output_format", "png", "response_format", "b64_json");
            boolean routed = OfficeMagpie.enabled(base());
            byte[] body = json.writeValueAsBytes(routed ? chatRequest(payload, purpose) : payload);
            if (body.length > 64 * 1024 * 1024) throw new BusinessException("MiniMax 生图参考图超过请求大小限制");
            return HttpRequest.newBuilder(URI.create(base() + (routed ? "/chat/completions" : "/images/edits")))
                .timeout(TIMEOUT)
                .header("Authorization", "Bearer " + settings.connection().apiKey())
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
        } catch (IOException error) {
            throw new BusinessException("无法准备 MiniMax 生图请求");
        }
    }

    private Map<String, ?> chatRequest(Map<String, ?> payload, Purpose purpose) throws IOException {
        String group = OfficeMagpie.model(base(), null, purpose.magpieGroup(magpieVariant()));
        String content = json.writeValueAsString(Map.of("protocol", "office-minimax-v1", "op", "edit", "body", payload));
        return Map.of("model", group, "stream", false, "messages", List.of(Map.of("role", "user", "content", content)));
    }

    private static void requireSuccess(int status) {
        switch (status) {
            case 401, 403 -> throw new BusinessException("MiniMax 生图鉴权失败，请核对密钥、地域和 H3 模型权限");
            case 402, 429 -> throw new BusinessException("MiniMax 生图额度不足或请求过多，请检查平台额度后重试");
            case 400, 413, 422 -> throw new BusinessException("MiniMax 拒绝生成，请检查参考图、装修要求和内容限制");
            case 200 -> { }
            default -> throw new BusinessException("MiniMax 生图响应异常，请核对平台记录后重试");
        }
    }

    GeneratedImage decode(int status, byte[] body) {
        requireSuccess(status);
        try {
            JsonNode result = json.readTree(body);
            if (result == null) throw new BusinessException("MiniMax 生图没有返回图片，请核对平台记录");
            if (OfficeMagpie.enabled(base())) {
                var content = result.at("/choices/0/message/content");
                if (result.hasNonNull("error") || !content.isTextual()) {
                    throw new BusinessException("MiniMax 生图网关响应异常，请核对平台记录后重试");
                }
                result = json.reader().with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS).readTree(content.textValue());
                if (result == null || !result.isObject() || result.hasNonNull("error")) {
                    throw new BusinessException("MiniMax 生图响应异常，请核对平台记录后重试");
                }
                if (result.has("officeStatus")) requireSuccess(result.path("officeStatus").asInt(-1));
            }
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

    @Override public void close() { http.close(); }

    public record GeneratedImage(String requestId, byte[] png) {}
}

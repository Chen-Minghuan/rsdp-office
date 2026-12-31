package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.GatewayFailure;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Purpose;
import java.io.IOException;
import java.net.http.HttpRequest;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.function.Predicate;
import java.util.regex.Pattern;
import static com.rsdp.officeproduct.importer.service.render.RenderImageModel.Result.safeRequestId;

public final class OpenAiImageClient extends RenderImageHttpClient {
    private static final Duration TIMEOUT = Duration.ofSeconds(300);
    private static final Pattern MARKDOWN_IMAGE = Pattern.compile("!\\[[^]]*]\\(([^)]+)\\)");
    private static final Pattern DATA_URI = Pattern.compile("data:image/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\\r\\n]+");
    private static final Pattern HTTPS_URL = Pattern.compile("https://[^\\s)\"'<>]+");

    private final Predicate<String> allowedHost;

    public OpenAiImageClient(Connection connection, ObjectMapper json) {
        this(connection, json, host -> connection.validHttps() && host.equalsIgnoreCase(java.net.URI.create(connection.baseUrl()).getHost()));
    }

    public OpenAiImageClient(Connection connection, ObjectMapper json, Predicate<String> allowedHost) {
        super(connection, json);
        this.allowedHost = allowedHost;
    }

    public record Image(String requestId, byte[] png, String imageUrl) {}

    public Image generate(String model, List<byte[]> references, String prompt) {
        return generate(model, references, prompt, Purpose.SPACE);
    }

    public Image generate(String model, List<byte[]> references, String prompt, Purpose purpose) {
        var result = send(openAiRequest(model, references, prompt, purpose));
        String requestId = result.headers().firstValue("x-oneapi-request-id").map(value -> safeRequestId(value))
            .or(() -> result.headers().firstValue("request-id")).orElse(null);
        return decodeOpenAi(result.statusCode(), result.body(), requestId);
    }

    HttpRequest openAiRequest(String model, List<byte[]> references, String prompt) {
        return openAiRequest(model, references, prompt, Purpose.SPACE);
    }

    HttpRequest openAiRequest(String model, List<byte[]> references, String prompt, Purpose purpose) {
        String path = connection.baseUrl().endsWith("/v1") ? "/chat/completions" : "/v1/chat/completions";
        var builder = request(path, TIMEOUT).header("Authorization", "Bearer " + connection.apiKey());
        if (references == null || references.isEmpty() || references.size() > 16) {
            throw new BusinessException("空间生图参考图数量须为 1 至 16 张");
        }
        if (prompt == null || prompt.isBlank() || prompt.codePointCount(0, prompt.length()) > 32_000) {
            throw new BusinessException("生图提示词超出限制，请精简补充偏好或减少单次模块数");
        }
        var content = new ArrayList<Map<String, Object>>();
        content.add(Map.of("type", "text", "text", prompt));
        for (byte[] image : references) {
            content.add(Map.of("type", "image_url", "image_url", Map.of("url", RenderImageCodec.pngDataUri(image))));
        }
        String outbound = "gemini-nano-banana-3".equals(model)
            ? OfficeMagpie.model(connection.baseUrl(), model, purpose.magpieGroup("nb3")) : model;
        return postJson(builder, Map.of("model", outbound, "stream", false,
            "messages", List.of(Map.of("role", "user", "content", content))));
    }

    Image decodeOpenAi(int status, byte[] body, String headerRequestId) {
        JsonNode result = tryParse(body);
        String requestId = result == null ? null : safeRequestId(result.path("id").textValue());
        if (requestId == null) requestId = safeRequestId(headerRequestId);
        String error = switch (status) {
            case 401, 403 -> "生图鉴权失败，请核对模型权限";
            case 402 -> "生图额度不足，请检查网关账户余额";
            case 429 -> "生图请求过多，请稍后重试";
            case 400, 413, 422 -> "生图请求被拒绝，请检查输入及模型限制";
            case 408, 504 -> "生图连接超时，提交结果可能未知，请核对平台记录以免重复计费";
            case 200 -> result == null ? "OpenAI 生图响应格式异常，请核对模型配置"
                : result.hasNonNull("error") ? "生图网关拒绝请求，请核对模型权限和内容要求" : null;
            default -> "生图服务暂时不可用，请核对平台记录";
        };
        if (error != null) throw new GatewayFailure(error,requestId);
        var candidates = new ImageCandidates();
        for (JsonNode choice : result.path("choices")) {
            JsonNode message = choice.path("message");
            for (var image : message.path("images")) candidates.addNode(image);
            var content = message.path("content");
            if (content.isTextual()) candidates.addText(content.textValue());
            else if (content.isArray()) for (var part : content) candidates.addNode(part);
            candidates.addNode(message);
        }
        for (var item : result.path("data")) candidates.addNode(item);
        return candidates.select(requestId);
    }

    private JsonNode tryParse(byte[] body) {
        try {
            JsonNode node = json.readTree(body);
            return node != null && node.isObject() ? node : null;
        } catch (IOException error) { return null; }
    }

    private final class ImageCandidates {
        private byte[] png;
        private String url;
        private String failure = "生图模型没有返回有效图片，请核对平台记录";

        void addNode(JsonNode item) {
            if (png != null) return;
            if (item.isTextual()) addText(item.textValue());
            var imageUrl = item.path("image_url");
            addReference(imageUrl.isTextual() ? imageUrl.textValue() : imageUrl.path("url").textValue());
            addReference(item.path("url").textValue());
            addInline(item.path("b64_json").textValue());
            addInline(item.at("/inline_data/data").textValue());
            if (item.path("text").isTextual()) addText(item.path("text").textValue());
        }

        void addText(String text) {
            if (png != null) return;
            var inline = DATA_URI.matcher(text);
            while (png == null && inline.find()) addReference(inline.group());
            if (png != null || url != null) return;
            var markdown = MARKDOWN_IMAGE.matcher(text);
            var link = HTTPS_URL.matcher(text);
            while (url == null && link.find()) addReference(link.group());
            if (url == null && markdown.find()) addReference(markdown.group(1));
        }

        void addReference(String raw) {
            if (raw == null || raw.isBlank() || png != null) return;
            String value = raw.strip();
            if (value.startsWith("\"") && value.endsWith("\"") && value.length() >= 2) value = value.substring(1,value.length()-1);
            if (value.startsWith("data:image/") && value.contains(";base64,")) addInline(value.substring(value.indexOf(',') + 1));
            else if (RenderPreviewFiles.allowedImageUrl(value,allowedHost)) {
                if (url == null) url = value;
            } else failure = "生图模型返回了不支持的图片地址格式";
        }

        void addInline(String encoded) {
            if (png != null || encoded == null || encoded.isBlank()) return;
            try {
                png = RenderImageCodec.toPng(Base64.getDecoder().decode(encoded.strip().replace("\r", "").replace("\n", "")));
            } catch (IllegalArgumentException | BusinessException invalid) {
                failure = "生图模型返回的图片数据格式无效";
            }
        }

        Image select(String requestId) {
            if (png != null) return new Image(requestId,png,null);
            if (url != null) return new Image(requestId,null,url);
            throw new GatewayFailure(failure,requestId);
        }
    }
}

package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.service.prompt.PromptResources;
import java.io.IOException;
import java.net.http.HttpRequest;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

public final class OpenAiImageClient extends RenderImageHttpClient {
    private static final Duration TIMEOUT = Duration.ofSeconds(300);
    private static final String ASPECT = PromptResources.load("prompts/render/openai-aspect.md").strip();
    private static final Pattern MARKDOWN_IMAGE = Pattern.compile("!\\[[^]]*]\\(([^)]+)\\)");
    private static final Pattern DATA_URI = Pattern.compile("data:image/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\\r\\n]+");
    private static final Pattern HTTPS_URL = Pattern.compile("https://[^\\s)\"'<>]+");

    public OpenAiImageClient(Connection connection, ObjectMapper json) { super(connection, json); }

    public record Image(String requestId, byte[] png, String imageUrl) {}

    public Image generate(String model, List<byte[]> references, String prompt) {
        var result = send(openAiRequest(model, references, prompt));
        String requestId = result.headers().firstValue("x-oneapi-request-id")
            .or(() -> result.headers().firstValue("request-id")).orElse(null);
        return decodeOpenAi(result.statusCode(), result.body(), requestId);
    }

    HttpRequest openAiRequest(String model, List<byte[]> references, String prompt) {
        String path = connection.baseUrl().endsWith("/v1") ? "/chat/completions" : "/v1/chat/completions";
        var builder = request(path, TIMEOUT).header("Authorization", "Bearer " + connection.apiKey());
        if (references == null || references.isEmpty() || references.size() > 16) {
            throw new BusinessException("空间生图参考图数量须为 1 至 16 张");
        }
        if (prompt == null || prompt.isBlank() || prompt.codePointCount(0, prompt.length()) > 32_000) {
            throw new BusinessException("生图提示词超出限制，请精简补充偏好或减少单次模块数");
        }
        var content = new ArrayList<Map<String, Object>>();
        content.add(Map.of("type", "text", "text", prompt.strip() + "\n" + ASPECT));
        for (byte[] image : references) {
            content.add(Map.of("type", "image_url", "image_url", Map.of("url", RenderImageCodec.pngDataUri(image))));
        }
        return postJson(builder, Map.of("model", model, "stream", false,
            "messages", List.of(Map.of("role", "user", "content", content))));
    }

    Image decodeOpenAi(int status, byte[] body, String headerRequestId) {
        JsonNode result = tryParse(body);
        switch (status) {
            case 401, 403 -> throw new BusinessException("生图鉴权失败，请核对网关密钥和模型权限");
            case 402 -> throw new BusinessException("生图额度不足，请检查网关账户余额");
            case 429 -> throw new BusinessException("生图请求过多或触发限流，请稍后重试");
            case 200 -> { }
            default -> throw new BusinessException("生图网关返回 HTTP " + status + detail(result) + "，请核对网关记录后重试");
        }
        if (result == null) throw new BusinessException("生图网关未返回 JSON 结果，请核对当前地址是否支持 OpenAI 接口");
        if (result.hasNonNull("error")) {
            throw new BusinessException("生图网关拒绝请求" + detail(result) + "，请核对模型权限和内容要求");
        }
        String requestId = result.path("id").asText(headerRequestId);
        String reference = null;
        String textFallback = "";
        for (JsonNode choice : result.path("choices")) {
            JsonNode message = choice.path("message");
            reference = imageReference(message);
            if (reference != null) break;
            if (textFallback.isBlank()) textFallback = textOf(message.path("content"));
        }
        if (reference == null) reference = imageReference(result.path("data").path(0));
        if (reference == null || reference.isBlank()) {
            String hint = textFallback.isBlank() ? "，请核对网关记录" : "：" + abbreviate(textFallback, 120);
            throw new BusinessException("生图模型未返回图片" + hint);
        }
        reference = reference.strip();
        if (reference.startsWith("https://")) return new Image(requestId, null, reference);
        if (!reference.startsWith("data:")) throw new BusinessException("生图模型返回了不支持的图片地址格式");
        int comma = reference.indexOf(',');
        if (comma < 0) throw new BusinessException("生图模型返回的图片数据格式无效");
        try {
            byte[] decoded = Base64.getMimeDecoder().decode(reference.substring(comma + 1));
            return new Image(requestId, RenderImageCodec.toPng(decoded), null);
        } catch (IllegalArgumentException invalid) {
            throw new BusinessException("生图模型返回的图片编码无效");
        }
    }

    private JsonNode tryParse(byte[] body) {
        try {
            JsonNode node = json.readTree(body);
            return node != null && node.isObject() ? node : null;
        } catch (IOException error) { return null; }
    }

    private String detail(JsonNode result) {
        if (result == null) return "";
        String message = result.path("error").path("message").asText("");
        if (message.isBlank()) message = result.path("message").asText("");
        return message.isBlank() ? "" : "（" + abbreviate(message, 160) + "）";
    }

    private String abbreviate(String value, int max) {
        String clean = value.replaceAll("\\s+", " ").strip();
        return clean.length() <= max ? clean : clean.substring(0, max) + "…";
    }

    private String textOf(JsonNode content) {
        if (content.isTextual()) return content.asText();
        StringBuilder text = new StringBuilder();
        for (JsonNode part : content) if (part.path("text").isTextual()) text.append(part.path("text").asText()).append('\n');
        return text.toString();
    }

    private String imageReference(JsonNode node) {
        for (JsonNode image : node.path("images")) {
            String found = fromImageNode(image);
            if (found != null) return found;
        }
        JsonNode content = node.path("content");
        if (content.isArray()) {
            for (JsonNode part : content) {
                String found = fromImageNode(part);
                if (found != null) return found;
            }
        } else if (content.isTextual()) {
            String text = content.asText();
            var markdown = MARKDOWN_IMAGE.matcher(text);
            if (markdown.find()) return cleanReference(markdown.group(1));
            var dataUri = DATA_URI.matcher(text);
            if (dataUri.find()) return dataUri.group();
            var url = HTTPS_URL.matcher(text);
            if (url.find()) return url.group();
        }
        return fromImageNode(node);
    }

    private String fromImageNode(JsonNode item) {
        JsonNode imageUrl = item.path("image_url");
        String url = imageUrl.isTextual() ? imageUrl.asText() : imageUrl.path("url").asText(null);
        if (url == null || url.isBlank()) url = item.path("url").asText(null);
        if (url != null && !url.isBlank()) return cleanReference(url);
        String b64 = item.path("b64_json").asText(null);
        if (b64 != null && !b64.isBlank()) return "data:image/png;base64," + b64.strip();
        String inline = item.path("inline_data").path("data").asText(null);
        if (inline != null && !inline.isBlank()) {
            String mime = item.path("inline_data").path("mime_type").asText("image/png");
            return "data:" + mime + ";base64," + inline.strip();
        }
        return null;
    }

    private String cleanReference(String raw) {
        String value = raw.strip();
        return value.startsWith("\"") && value.endsWith("\"") && value.length() >= 2
            ? value.substring(1, value.length() - 1) : value;
    }
}

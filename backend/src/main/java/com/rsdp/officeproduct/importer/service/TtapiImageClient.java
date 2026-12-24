package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.stereotype.Service;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.regex.Pattern;

@Service
@RequiredArgsConstructor
public class TtapiImageClient implements DisposableBean {
    public static final String MODEL = "gemini-nano-banana-3";
    public static final String DEFAULT_BASE_URL = "https://ai2.tokenspace.net.cn";
    private static final Set<String> OFFICIAL_TTAPI_HOSTS = Set.of("api.ttapi.org", "api.ttapi.io");
    private static final Duration TIMEOUT = Duration.ofSeconds(35);
    private static final Duration OPENAI_TIMEOUT = Duration.ofSeconds(300);
    private static final int MAX_REQUEST_BYTES = 64 * 1024 * 1024;
    private static final int MAX_RESPONSE_BYTES = 28_000_000;
    private static final long MAX_IMAGE_PIXELS = 20_000_000;
    private static final Pattern MARKDOWN_IMAGE = Pattern.compile("!\\[[^]]*]\\(([^)]+)\\)");
    private static final Pattern DATA_URI = Pattern.compile("data:image/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\\r\\n]+");
    private static final Pattern HTTPS_URL = Pattern.compile("https://[^\\s)\"'<>]+");
    private final RenderProperties properties;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10))
        .followRedirects(HttpClient.Redirect.NEVER).build();
    private final ThreadPoolTaskExecutor workers = workers();

    public boolean available() {
        String key = properties.getTtapi().getApiKey();
        return key != null && !key.isBlank() && validBaseUrl();
    }

    public void requireConfigured() {
        String key = properties.getTtapi().getApiKey();
        if (key == null || key.isBlank()) throw new BusinessException("尚未配置生图密钥，请设置 RSDP_RENDER_TTAPI_API_KEY");
        if (!validBaseUrl()) throw new BusinessException("生图地址须为有效的 https 地址，请检查 RSDP_RENDER_TTAPI_BASE_URL");
    }

    /** Official TTAPI hosts use async job APIs; other relays (e.g. New API gateways) default to OpenAI chat completions. */
    public boolean openAiMode() {
        String configured = properties.getTtapi().getProtocol();
        String protocol = configured == null ? "auto" : configured.strip().toLowerCase(Locale.ROOT);
        if ("openai".equals(protocol)) return true;
        if ("ttapi".equals(protocol)) return false;
        try {
            String host = URI.create(base()).getHost();
            return host == null || !OFFICIAL_TTAPI_HOSTS.contains(host.toLowerCase(Locale.ROOT));
        } catch (IllegalArgumentException invalid) {
            return false;
        }
    }

    public String base() {
        String url = properties.getTtapi().getBaseUrl();
        return url == null ? "" : url.strip().replaceAll("/+$", "");
    }

    public String openAiEndpoint() {
        String root = base();
        return (root.endsWith("/v1") ? root : root + "/v1") + "/chat/completions";
    }

    public void execute(Runnable render) {
        workers.execute(render);
    }

    private boolean validBaseUrl() {
        String value = base();
        if (!value.startsWith("https://")) return false;
        try {
            URI uri = URI.create(value);
            return uri.getHost() != null && !uri.getHost().isBlank() && uri.getUserInfo() == null
                && uri.getQuery() == null && uri.getFragment() == null;
        } catch (IllegalArgumentException invalid) {
            return false;
        }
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

    public OpenAiImage generateOpenAi(List<byte[]> references, String prompt) {
        HttpRequest request = openAiRequest(references, prompt);
        var response = http.sendAsync(request, TtapiImageClient::boundedBody);
        try {
            var result = response.get(OPENAI_TIMEOUT.toSeconds(), TimeUnit.SECONDS);
            String requestId = result.headers().firstValue("x-oneapi-request-id")
                .or(() -> result.headers().firstValue("request-id")).orElse(null);
            return decodeOpenAi(result.statusCode(), result.body(), requestId);
        } catch (InterruptedException error) {
            response.cancel(true);
            Thread.currentThread().interrupt();
            throw new BusinessException("生图连接已中断，结果可能未知，请核对网关记录后重试");
        } catch (ExecutionException | TimeoutException error) {
            response.cancel(true);
            throw new BusinessException("生图连接超时或响应异常，结果可能未知，请核对网关记录以免重复计费");
        }
    }

    HttpRequest openAiRequest(List<byte[]> references, String prompt) {
        requireConfigured();
        if (references == null || references.isEmpty() || references.size() > 16) {
            throw new BusinessException("空间生图参考图数量须为 1 至 16 张");
        }
        if (prompt == null || prompt.isBlank() || prompt.codePointCount(0, prompt.length()) > 32_000) {
            throw new BusinessException("生图提示词超出限制，请精简补充偏好或减少单次模块数");
        }
        var content = new ArrayList<Map<String, Object>>();
        content.add(Map.of("type", "text", "text", prompt.strip() + "\n输出画面比例：横向 3:2。"));
        for (byte[] image : references) {
            content.add(Map.of("type", "image_url", "image_url",
                Map.of("url", "data:image/png;base64," + Base64.getEncoder().encodeToString(image))));
        }
        try {
            byte[] body = json.writeValueAsBytes(Map.of("model", MODEL, "stream", false,
                "messages", List.of(Map.of("role", "user", "content", content))));
            if (body.length > MAX_REQUEST_BYTES) throw new BusinessException("生图参考图超过请求大小限制");
            return HttpRequest.newBuilder(URI.create(openAiEndpoint())).timeout(OPENAI_TIMEOUT)
                .header("Authorization", "Bearer " + properties.getTtapi().getApiKey().strip())
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
        } catch (IOException error) {
            throw new BusinessException("无法准备生图请求");
        }
    }

    OpenAiImage decodeOpenAi(int status, byte[] body, String headerRequestId) {
        JsonNode result = body.length == 0 ? null : tryParse(body);
        switch (status) {
            case 401, 403 -> throw new BusinessException("生图鉴权失败，请核对网关密钥和模型权限");
            case 402 -> throw new BusinessException("生图额度不足，请检查网关账户余额");
            case 429 -> throw new BusinessException("生图请求过多或触发限流，请稍后重试");
            case 200 -> { }
            default -> throw new BusinessException("生图网关返回 HTTP " + status + detail(result) + "，请核对网关记录后重试");
        }
        if (result == null) {
            throw new BusinessException("生图网关未返回 JSON 结果，请核对 RSDP_RENDER_TTAPI_BASE_URL 是否支持 OpenAI 接口");
        }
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
            String text = textOf(message.path("content"));
            if (!text.isBlank() && textFallback.isBlank()) textFallback = text;
        }
        if (reference == null) {
            JsonNode firstData = result.path("data").path(0);
            reference = imageReference(firstData);
        }
        if (reference == null || reference.isBlank()) {
            String hint = textFallback.isBlank() ? "，请核对网关记录" : "：" + abbreviate(textFallback, 120);
            throw new BusinessException("gemini-nano-banana-3 未返回图片" + hint);
        }
        reference = reference.strip();
        try {
            if (reference.startsWith("data:")) {
                int comma = reference.indexOf(',');
                if (comma < 0) throw new BusinessException("gemini-nano-banana-3 返回的图片数据格式无效");
                byte[] decoded = Base64.getMimeDecoder().decode(reference.substring(comma + 1));
                return new OpenAiImage(requestId, toPng(decoded), null);
            }
            if (reference.startsWith("https://")) {
                return new OpenAiImage(requestId, null, reference);
            }
            throw new BusinessException("gemini-nano-banana-3 返回了不支持的图片地址格式");
        } catch (IllegalArgumentException invalid) {
            throw new BusinessException("gemini-nano-banana-3 返回的图片编码无效");
        }
    }

    private JsonNode tryParse(byte[] body) {
        try {
            JsonNode node = json.readTree(body);
            return node != null && node.isObject() ? node : null;
        } catch (IOException error) {
            return null;
        }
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
        if (content.isArray()) {
            StringBuilder text = new StringBuilder();
            for (JsonNode part : content) if (part.path("text").isTextual()) text.append(part.path("text").asText()).append('\n');
            return text.toString();
        }
        return "";
    }

    private String imageReference(JsonNode node) {
        if (node == null || node.isMissingNode() || node.isNull()) return null;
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

    private byte[] toPng(byte[] bytes) {
        try (var stream = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            if (stream == null) throw new BusinessException("gemini-nano-banana-3 返回的图片数据无效");
            var readers = ImageIO.getImageReaders(stream);
            if (!readers.hasNext()) throw new BusinessException("gemini-nano-banana-3 返回的图片格式不受支持");
            var reader = readers.next();
            try {
                reader.setInput(stream);
                if ((long) reader.getWidth(0) * reader.getHeight(0) > MAX_IMAGE_PIXELS) {
                    throw new BusinessException("效果图分辨率超过保存限制");
                }
                BufferedImage image = reader.read(0);
                var output = new ByteArrayOutputStream();
                ImageIO.write(image, "png", output);
                return output.toByteArray();
            } finally { reader.dispose(); }
        } catch (BusinessException error) {
            throw error;
        } catch (IOException error) {
            throw new BusinessException("无法读取 gemini-nano-banana-3 返回的图片");
        }
    }

    private static HttpResponse.BodySubscriber<byte[]> boundedBody(HttpResponse.ResponseInfo response) {
        var bytes = new ByteArrayOutputStream();
        var reader = HttpResponse.BodySubscribers.ofByteArrayConsumer(chunk -> chunk.ifPresent(part -> {
            if (part.length > MAX_RESPONSE_BYTES - bytes.size()) throw new BusinessException("生图响应超过保存限制");
            bytes.writeBytes(part);
        }));
        return HttpResponse.BodySubscribers.mapping(reader, ignored -> bytes.toByteArray());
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
        return HttpRequest.newBuilder(URI.create(base() + path)).timeout(TIMEOUT)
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

    private static ThreadPoolTaskExecutor workers() {
        var executor = new ThreadPoolTaskExecutor();
        executor.setThreadNamePrefix("banana-render-");
        executor.setCorePoolSize(2);
        executor.setMaxPoolSize(2);
        executor.setQueueCapacity(0);
        executor.setDaemon(true);
        executor.initialize();
        return executor;
    }

    @Override public void destroy() { workers.shutdown(); }

    public record Submission(String jobId, String requestId) {}
    public record Result(String status, String imageUrl) {}
    public record OpenAiImage(String requestId, byte[] png, String imageUrl) {}
}

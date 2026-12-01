package com.rsdp.officeproduct.importer.office.product;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.ByteArrayOutputStream;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Map;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.Flow;

import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.*;

/** Reads the existing workspace-authorized Office APIs. No remote product writes. */
@Component
public class ProductSyncClient {
    private static final String PRODUCTS = "/api/v1/office/local-products";
    private final ProductSyncProperties properties;
    private final ObjectMapper json;
    private final CookieManager cookies = new CookieManager(null, CookiePolicy.ACCEPT_ORIGINAL_SERVER);
    private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies)
        .connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build();
    private boolean loggedIn;

    public record Snapshot(Detail detail, java.util.List<ImageInput> images) {}

    static class SyncException extends RuntimeException {
        SyncException(String code) { super(code); }
    }

    public ProductSyncClient(ProductSyncProperties properties, ObjectMapper json) {
        this.properties = properties;
        this.json = json;
    }

    void validateConfiguration() {
        URI uri;
        try { uri = URI.create(properties.getBaseUrl()); }
        catch (IllegalArgumentException error) { throw new SyncException("INVALID_SOURCE_URL"); }
        boolean loopback = "localhost".equals(uri.getHost()) || "127.0.0.1".equals(uri.getHost()) || "[::1]".equals(uri.getHost());
        if (uri.getHost() == null || uri.getUserInfo() != null || uri.getQuery() != null || uri.getFragment() != null
            || !("https".equals(uri.getScheme()) || (loopback && "http".equals(uri.getScheme())))
            || properties.getSource().isBlank() || properties.getSource().length() > 128
            || properties.getWorkspaceId().isBlank() || properties.getLocalUsername().isBlank()
            || properties.getUsername().isBlank() || properties.getPassword().isBlank() || properties.getDelayMs() < 1000) {
            throw new SyncException("INVALID_SYNC_CONFIGURATION");
        }
    }

    void verifyWorkspace() {
        var workspace = data("/api/v1/office/workspace/me");
        if (!properties.getWorkspaceId().equals(workspace.path("workspaceId").asText())
            || !properties.getUsername().equals(workspace.path("ownerUsername").asText())) {
            throw new SyncException("SOURCE_WORKSPACE_MISMATCH");
        }
    }

    Page page(int page) {
        return convert(data(PRODUCTS + "?page=" + page), Page.class);
    }

    Snapshot snapshot(String id) {
        String path = PRODUCTS + "/" + segment(id);
        var detail = convert(data(path), Detail.class);
        if (detail.product() == null || !id.equals(detail.product().id()) || detail.images() == null
            || detail.images().size() > MAX_IMAGES) throw new SyncException("INVALID_SOURCE_PRODUCT");
        var images = new ArrayList<ImageInput>();
        long total = 0;
        for (var image : detail.images()) {
            byte[] bytes = bytes(PRODUCTS + "/images/" + segment(image.id()), MAX_IMAGE_BYTES);
            total += bytes.length;
            if (total > MAX_BATCH_IMAGE_BYTES) throw new SyncException("SOURCE_IMAGES_TOO_LARGE");
            images.add(new ImageInput(image.id(), image.mediaType(), bytes));
        }
        // Images are separate requests. A concurrent save must not create a mixed snapshot.
        var after = convert(data(path), Detail.class);
        if (!detail.equals(after)) throw new SyncException("SOURCE_CHANGED_DURING_READ");
        verifyWorkspace();
        return new Snapshot(detail, java.util.List.copyOf(images));
    }

    private JsonNode data(String path) {
        return envelope(bytes(path, 2 * 1024 * 1024));
    }

    private JsonNode envelope(byte[] bytes) {
        try {
            var response = json.readTree(bytes);
            if (response == null || response.path("code").asInt() != 200 || response.path("data").isMissingNode()
                || response.path("data").isNull()) throw new SyncException("INVALID_SOURCE_RESPONSE");
            return response.get("data");
        } catch (IOException error) { throw new SyncException("INVALID_SOURCE_JSON"); }
    }

    private <T> T convert(JsonNode node, Class<T> type) {
        try { return json.treeToValue(node, type); }
        catch (IOException | IllegalArgumentException error) { throw new SyncException("INVALID_SOURCE_RESPONSE"); }
    }

    private byte[] bytes(String path, int limit) {
        if (!loggedIn) login();
        try { return request(path, null, limit); }
        catch (SyncException error) {
            if (!"SOURCE_HTTP_401".equals(error.getMessage())) throw error;
            loggedIn = false;
            login();
            return request(path, null, limit);
        }
    }

    private void login() {
        cookies.getCookieStore().removeAll();
        try {
            var body = json.writeValueAsString(Map.of("username", properties.getUsername(),
                "password", properties.getPassword(), "rememberMe", false));
            var user = envelope(request("/api/auth/login", body, 64 * 1024));
            if (!properties.getUsername().equals(user.path("username").asText())
                || cookies.getCookieStore().getCookies().stream().noneMatch(c -> "RSDP_SESSION".equals(c.getName()))) {
                throw new SyncException("INVALID_SOURCE_SESSION");
            }
            loggedIn = true;
        } catch (IOException error) { throw new SyncException("INVALID_LOGIN_REQUEST"); }
    }

    private byte[] request(String path, String body, int limit) {
        var uri = URI.create(properties.getBaseUrl().replaceAll("/+$", "") + path);
        var builder = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(20)).header("Accept", "application/json");
        if (body != null) builder.header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body));
        try {
            var reply = http.send(builder.build(), info -> new LimitedBody(limit));
            if (reply.statusCode() != 200) throw new SyncException("SOURCE_HTTP_" + reply.statusCode());
            return reply.body();
        } catch (IOException error) {
            for (Throwable cause = error; cause != null; cause = cause.getCause()) {
                if (cause instanceof SyncException sync) throw sync;
            }
            throw new SyncException("SOURCE_UNAVAILABLE");
        }
        catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new SyncException("SYNC_INTERRUPTED");
        }
    }

    private static String segment(String id) {
        if (id == null || id.isBlank() || id.length() > 64) throw new SyncException("INVALID_SOURCE_ID");
        return URLEncoder.encode(id, StandardCharsets.UTF_8).replace("+", "%20");
    }

    /** Keep both the request timeout and the byte limit active until the body completes. */
    private static final class LimitedBody implements HttpResponse.BodySubscriber<byte[]> {
        private final int limit;
        private final ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        private final CompletableFuture<byte[]> result = new CompletableFuture<>();
        private Flow.Subscription subscription;

        LimitedBody(int limit) { this.limit = limit; }
        public CompletionStage<byte[]> getBody() { return result; }
        public void onSubscribe(Flow.Subscription subscription) {
            this.subscription = subscription;
            subscription.request(1);
        }
        public void onNext(List<ByteBuffer> buffers) {
            for (var buffer : buffers) {
                if (buffer.remaining() > limit - bytes.size()) {
                    subscription.cancel();
                    result.completeExceptionally(new SyncException("SOURCE_RESPONSE_TOO_LARGE"));
                    return;
                }
                byte[] block = new byte[buffer.remaining()];
                buffer.get(block);
                bytes.writeBytes(block);
            }
            subscription.request(1);
        }
        public void onError(Throwable error) { result.completeExceptionally(error); }
        public void onComplete() { result.complete(bytes.toByteArray()); }
    }
}

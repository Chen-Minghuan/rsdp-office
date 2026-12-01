package com.rsdp.officeproduct.importer.office.product;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.math.BigDecimal;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.*;
import static org.junit.jupiter.api.Assertions.*;

class ProductSyncClientTest {
    private HttpServer server;
    private ProductSyncProperties config;
    private ProductSyncClient client;
    private final ObjectMapper json = new ObjectMapper();
    private final AtomicInteger logins = new AtomicInteger();
    private final AtomicInteger details = new AtomicInteger();
    private volatile String workspace = "W";
    private volatile boolean changeDuringRead;
    private volatile boolean expireSession;
    private volatile int loginStatus = 200;
    private volatile boolean largeImage;
    private final byte[] png = Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aT1EAAAAASUVORK5CYII=");

    @BeforeEach
    void setup() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", this::serve);
        server.start();
        config = new ProductSyncProperties();
        config.setBaseUrl("http://127.0.0.1:" + server.getAddress().getPort());
        config.setUsername("reader");
        config.setPassword("private-secret");
        config.setWorkspaceId("W");
        config.setLocalUsername("writer");
        client = new ProductSyncClient(config, json);
    }

    @AfterEach
    void stop() { if (server != null) server.stop(0); }

    private void serve(HttpExchange request) throws IOException {
        try {
            String path = request.getRequestURI().getPath();
            if (path.equals("/api/auth/login")) {
                assertEquals("POST", request.getRequestMethod());
                var login = json.readTree(request.getRequestBody());
                assertEquals("private-secret", login.path("password").asText());
                logins.incrementAndGet();
                request.getResponseHeaders().add("Set-Cookie", "RSDP_SESSION=opaque-session; Path=/; HttpOnly");
                reply(request, loginStatus, Map.of("username", "reader"));
                return;
            }
            assertEquals("GET", request.getRequestMethod(), "Source product APIs must never be written");
            assertTrue(request.getRequestHeaders().getFirst("Cookie").contains("RSDP_SESSION"));
            if (expireSession && path.equals("/api/v1/office/local-products")) {
                expireSession = false;
                reply(request, 401, Map.of());
                return;
            }
            switch (path) {
                case "/api/v1/office/workspace/me" -> reply(request, 200, Map.of("workspaceId", workspace, "ownerUsername", "reader"));
                case "/api/v1/office/local-products" -> reply(request, 200,
                    new Page(true, List.of(new CatalogItem("P", 1, "茶台", "TB", "", "MODEL", "I", null, false)), false));
                case "/api/v1/office/local-products/P" -> {
                    int revision = changeDuringRead && details.incrementAndGet() > 1 ? 2 : 1;
                    reply(request, 200, new Detail(new Summary("P", revision, "茶台", "TB", "", "MODEL"),
                        List.of(new Variant("V", "标准", new BigDecimal("1200"), new BigDecimal("600"), null, null, null, null, new BigDecimal("12.34"))),
                        List.of(new ImageRef("I", "image/png")), true));
                }
                case "/api/v1/office/local-products/images/I" -> {
                    byte[] bytes = largeImage ? new byte[MAX_IMAGE_BYTES + 1] : png;
                    request.sendResponseHeaders(200, bytes.length);
                    request.getResponseBody().write(bytes);
                }
                default -> reply(request, 404, Map.of());
            }
        } finally { request.close(); }
    }

    private void reply(HttpExchange request, int status, Object data) throws IOException {
        byte[] body = json.writeValueAsBytes(Map.of("code", status, "data", data));
        request.getResponseHeaders().set("Content-Type", "application/json");
        request.sendResponseHeaders(status, body.length);
        request.getResponseBody().write(body);
    }

    @Test
    void readsExistingAuthorizedApisWithImagesAndStableRevision() {
        client.validateConfiguration();
        client.verifyWorkspace();
        assertEquals("P", client.page(1).products().get(0).id());
        var snapshot = client.snapshot("P");
        assertArrayEquals(png, snapshot.images().get(0).content());
        assertEquals(new BigDecimal("12.34"), snapshot.detail().variants().get(0).referencePrice());
        assertEquals(1, logins.get());
        assertFalse(config.toString().contains("private-secret"));
    }

    @Test
    void wrongWorkspaceCannotBeImported() {
        workspace = "OTHER";
        assertEquals("SOURCE_WORKSPACE_MISMATCH", assertThrows(ProductSyncClient.SyncException.class, client::verifyWorkspace).getMessage());
    }

    @Test
    void expiredSessionReauthenticatesOnce() {
        client.verifyWorkspace();
        expireSession = true;
        client.page(1);
        assertEquals(2, logins.get());
    }

    @Test
    void concurrentSourceSaveRejectsMixedSnapshot() {
        changeDuringRead = true;
        assertEquals("SOURCE_CHANGED_DURING_READ", assertThrows(ProductSyncClient.SyncException.class, () -> client.snapshot("P")).getMessage());
    }

    @Test
    void oversizedImageIsRejected() {
        largeImage = true;
        assertEquals("SOURCE_RESPONSE_TOO_LARGE", assertThrows(ProductSyncClient.SyncException.class, () -> client.snapshot("P")).getMessage());
    }

    @Test
    void failedLoginDoesNotLoopOrRevealCredentials() {
        loginStatus = 401;
        var error = assertThrows(ProductSyncClient.SyncException.class, client::verifyWorkspace);
        assertEquals("SOURCE_HTTP_401", error.getMessage());
        assertEquals(1, logins.get());
    }

    @Test
    void publicHttpCredentialsAndRedirectingUrlsAreNotAllowed() {
        config.setBaseUrl("http://office-test.rooom.vip");
        assertThrows(ProductSyncClient.SyncException.class, client::validateConfiguration);
        config.setBaseUrl("https://example.com?target=elsewhere");
        assertThrows(ProductSyncClient.SyncException.class, client::validateConfiguration);
    }
}

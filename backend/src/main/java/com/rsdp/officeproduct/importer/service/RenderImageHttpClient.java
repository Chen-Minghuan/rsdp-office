package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

public abstract class RenderImageHttpClient implements AutoCloseable {
    private static final int MAX_REQUEST_BYTES = 64 * 1024 * 1024;
    private static final int MAX_RESPONSE_BYTES = 28_000_000;
    private final HttpClient http;
    final Connection connection;
    final ObjectMapper json;

    RenderImageHttpClient(Connection connection, ObjectMapper json) {
        this(connection, json, HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NEVER).build());
    }

    RenderImageHttpClient(Connection connection, ObjectMapper json, HttpClient http) {
        this.connection = connection;
        this.json = json;
        this.http = http;
    }

    public boolean available() { return !connection.apiKey().isBlank() && connection.validHttps(); }

    public void requireConfigured() {
        if (connection.apiKey().isBlank()) throw new BusinessException("尚未配置生图密钥，请检查生图服务配置");
        if (!connection.validHttps()) throw new BusinessException("生图地址须为有效的 https 地址");
    }

    HttpRequest.Builder request(String path, Duration timeout) {
        requireConfigured();
        return HttpRequest.newBuilder(URI.create(connection.baseUrl() + path)).timeout(timeout);
    }

    HttpRequest postJson(HttpRequest.Builder builder, Object payload) {
        try {
            byte[] bytes = json.writeValueAsBytes(payload);
            if (bytes.length > MAX_REQUEST_BYTES) throw new BusinessException("生图参考图超过请求大小限制");
            return builder.header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofByteArray(bytes)).build();
        } catch (IOException error) {
            throw new BusinessException("无法准备生图请求");
        }
    }

    HttpResponse<byte[]> send(HttpRequest request) {
        var response = http.sendAsync(request, RenderImageHttpClient::boundedBody);
        try {
            return response.get(request.timeout().orElseThrow().toMillis(), TimeUnit.MILLISECONDS);
        } catch (InterruptedException error) {
            response.cancel(true);
            Thread.currentThread().interrupt();
            throw new BusinessException("生图连接已中断，结果可能未知，请核对平台记录后重试");
        } catch (ExecutionException | TimeoutException error) {
            response.cancel(true);
            if (error.getCause() instanceof BusinessException failure) throw failure;
            throw new BusinessException("生图连接超时或响应异常，结果可能未知，请核对平台记录以免重复计费");
        }
    }

    static HttpResponse.BodySubscriber<byte[]> boundedBody(HttpResponse.ResponseInfo response) {
        return boundedBody(MAX_RESPONSE_BYTES);
    }

    static HttpResponse.BodySubscriber<byte[]> boundedBody(int limit) {
        var bytes = new ByteArrayOutputStream();
        var reader = HttpResponse.BodySubscribers.ofByteArrayConsumer(chunk -> chunk.ifPresent(part -> {
            if (part.length > limit - bytes.size()) throw new BusinessException("生图响应超过保存限制");
            bytes.writeBytes(part);
        }));
        return HttpResponse.BodySubscribers.mapping(reader, ignored -> bytes.toByteArray());
    }

    @Override public void close() { http.close(); }
}

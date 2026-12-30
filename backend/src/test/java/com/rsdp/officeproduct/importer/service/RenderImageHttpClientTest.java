package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import org.junit.jupiter.api.Test;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Flow;
import java.util.concurrent.TimeUnit;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class RenderImageHttpClientTest {
    static JsonNode body(HttpRequest request) throws Exception {
        var subscriber = HttpResponse.BodySubscribers.ofByteArray();
        request.bodyPublisher().orElseThrow().subscribe(FlowAdapters.singleBuffers(subscriber));
        return new ObjectMapper().readTree(subscriber.getBody().toCompletableFuture().get(2, TimeUnit.SECONDS));
    }

    private static class FlowAdapters {
        static Flow.Subscriber<ByteBuffer> singleBuffers(HttpResponse.BodySubscriber<byte[]> subscriber) {
            return new Flow.Subscriber<>() {
                public void onSubscribe(Flow.Subscription subscription) { subscriber.onSubscribe(subscription); }
                public void onNext(ByteBuffer chunk) { subscriber.onNext(List.of(chunk)); }
                public void onError(Throwable error) { subscriber.onError(error); }
                public void onComplete() { subscriber.onComplete(); }
            };
        }
    }

    @Test void cancelsTimeoutAndRestoresInterruptedStatus() {
        var http = mock(HttpClient.class);
        var timeout = new CompletableFuture<HttpResponse<byte[]>>();
        var interrupted = new CompletableFuture<HttpResponse<byte[]>>();
        when(http.<byte[]>sendAsync(any(), any())).thenReturn(timeout).thenReturn(interrupted);
        try (var client = new RenderImageHttpClient(new Connection("https://relay.test", "test"), new ObjectMapper(), http) {}) {
            var request = client.request("/test", Duration.ofMillis(5)).GET().build();
            assertThrows(BusinessException.class, () -> client.send(request));
            assertTrue(timeout.isCancelled());
            Thread.currentThread().interrupt();
            try {
                assertThrows(BusinessException.class, () -> client.send(request));
                assertTrue(Thread.currentThread().isInterrupted());
                assertTrue(interrupted.isCancelled());
            } finally { Thread.interrupted(); }
        }
        verify(http).close();
    }

    @Test void rejectsOversizedRequestsAndCumulativeResponseChunks() throws Exception {
        var mapper = mock(ObjectMapper.class);
        when(mapper.writeValueAsBytes("payload")).thenReturn(new byte[64 * 1024 * 1024 + 1]);
        try (var client = new OpenAiImageClient(new Connection("https://relay.test", "test"), mapper)) {
            assertThrows(BusinessException.class, () -> client.postJson(HttpRequest.newBuilder(), "payload"));
        }
        var subscriber = RenderImageHttpClient.boundedBody(null);
        subscriber.onSubscribe(mock(Flow.Subscription.class));
        byte[] chunk = new byte[1_000_000];
        for (int index = 0; index < 28; index++) subscriber.onNext(List.of(ByteBuffer.wrap(chunk)));
        assertThrows(BusinessException.class, () -> subscriber.onNext(List.of(ByteBuffer.wrap(new byte[]{1}))));
    }
}

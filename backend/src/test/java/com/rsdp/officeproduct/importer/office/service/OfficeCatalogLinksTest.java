package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RsdpMainProperties;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.net.InetSocketAddress;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class OfficeCatalogLinksTest {
    @Test
    void readsConfirmedIdsForTheSessionWorkspaceAndRefreshesOnTheNextRequest() throws Exception {
        String key = "test-office-catalog-link-read-key-only";
        String localProduct = "bdb492de-b39d-4971-8013-1df70936c8b2";
        String localVariant = "407cf73d-579f-4f4e-a394-963e85f74837";
        var hits = new AtomicInteger();
        var response = new AtomicReference<>("""
            {"code":200,"data":{"links":[{"localProductId":"%s","rspuId":"RSPU-1","variants":{"%s":"PV1"}}],
              "prices":[{"rspuId":"RSPU-1","variantId":"PV1","amount":888.00},
                        {"rspuId":"RSPU-2","variantId":"PV2","amount":1200.00}]}}
            """.formatted(localProduct, localVariant));
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/api/v1/integrations/office-catalog-policy", exchange -> {
            hits.incrementAndGet();
            boolean allowed = key.equals(exchange.getRequestHeaders().getFirst("X-Office-Link-Key"))
                && "workspaceId=WS-A".equals(exchange.getRequestURI().getRawQuery());
            byte[] body = response.get().getBytes(StandardCharsets.UTF_8);
            try (exchange) {
                exchange.sendResponseHeaders(allowed ? 200 : 403, body.length);
                exchange.getResponseBody().write(body);
            }
        });
        server.start();
        var users = mock(CurrentUserService.class);
        var user = new OfficeUser();
        user.setWorkspaceId("WS-A");
        when(users.currentUser()).thenReturn(user);
        when(users.authEnabled()).thenReturn(true);
        var main = new RsdpMainProperties();
        main.setBaseUrl("http://127.0.0.1:" + server.getAddress().getPort());
        var links = new OfficeCatalogLinks(users, main, new ObjectMapper(), key, "", "WS-A");
        try {
            RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));
            assertEquals(Set.of("RSPU-1"), links.hiddenRspuIds());
            assertEquals(404, assertThrows(BusinessException.class, () -> links.requirePublicProduct("RSPU-1")).getCode());
            assertEquals(List.of(new OfficeCatalogLinks.Replacement(localProduct, localVariant)), links.replacements("RSPU-1", "PV1"));
            assertNull(links.variantPrice("RSPU-1", "PV1"));
            assertEquals(new BigDecimal("1200.00"), links.variantPrice("RSPU-2", "PV2"));
            assertEquals(1, hits.get());
            user.setWorkspaceId("WS-B");
            RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));
            assertEquals(Set.of(), links.hiddenRspuIds());
            assertNull(links.variantPrice("RSPU-2", "PV2"));
            assertEquals(1, hits.get());

            user.setWorkspaceId("WS-A");
            response.set("{\"code\":200,\"data\":{\"links\":[],\"prices\":[]}}");
            RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));
            assertEquals(Set.of(), links.hiddenRspuIds());
            assertNull(links.variantPrice("RSPU-2", "PV2"));
            assertEquals(2, hits.get());

            response.set("{\"code\":200,\"data\":null}");
            RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));
            assertEquals(503, assertThrows(BusinessException.class, links::hiddenRspuIds).getCode());
        } finally {
            RequestContextHolder.resetRequestAttributes();
            server.stop(0);
        }
    }
}

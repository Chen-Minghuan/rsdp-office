package com.rsdp.officeproduct.importer.auth;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.config.WebConfig;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.entity.OfficeUserSession;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AuthFilterTest {

    private AuthFilter filter(boolean authEnabled) {
        AuthService auth = mock(AuthService.class);
        when(auth.isEnabled()).thenReturn(authEnabled);
        return new AuthFilter(auth, new ObjectMapper());
    }

    @Test
    void filtersApiAndUploadPathsBehindForwardedPrefix() {
        AuthFilter filter = filter(true);

        // /office 子路径入口：X-Forwarded-Prefix 并入 requestURI 与 contextPath 后仍必须过滤。
        MockHttpServletRequest projects = new MockHttpServletRequest("GET", "/office/api/v1/office/projects");
        projects.setContextPath("/office");
        assertFalse(filter.shouldNotFilter(projects));

        MockHttpServletRequest uploads = new MockHttpServletRequest("GET", "/office/uploads/images/a.png");
        uploads.setContextPath("/office");
        assertFalse(filter.shouldNotFilter(uploads));

        // 登录相关接口与静态资源保持放行。
        MockHttpServletRequest authMe = new MockHttpServletRequest("GET", "/office/api/auth/me");
        authMe.setContextPath("/office");
        assertTrue(filter.shouldNotFilter(authMe));

        MockHttpServletRequest health = new MockHttpServletRequest("GET", "/office/actuator/health");
        health.setContextPath("/office");
        assertTrue(filter.shouldNotFilter(health));
    }

    @Test
    void rootEntryBehaviorUnchanged() {
        AuthFilter filter = filter(true);

        assertFalse(filter.shouldNotFilter(new MockHttpServletRequest("GET", "/api/v1/products")));
        assertFalse(filter.shouldNotFilter(new MockHttpServletRequest("GET", "/uploads/images/a.png")));
        assertTrue(filter.shouldNotFilter(new MockHttpServletRequest("GET", "/api/auth/login")));
        assertTrue(filter.shouldNotFilter(new MockHttpServletRequest("GET", "/assets/index.js")));
        assertTrue(filter.shouldNotFilter(new MockHttpServletRequest("OPTIONS", "/api/v1/products")));
    }

    @Test
    void renderDownloadCorsPreservesSessionAndUnauthorizedResponse() throws Exception {
        var cors = new WebConfig().corsFilterRegistration().getFilter();
        String origin = "http://localhost:3001";
        for (boolean loggedIn : new boolean[] { true, false }) {
            var request = new MockHttpServletRequest("GET", "/uploads/render-previews/RPRE-11111111-1111-1111-1111-111111111111.png");
            request.setServerPort(8082);
            request.addHeader("Origin", origin);
            var response = new MockHttpServletResponse();
            var auth = mock(AuthService.class);
            when(auth.isEnabled()).thenReturn(true);
            when(auth.checkSession(request)).thenReturn(new AuthService.SessionCheck(null, null, null));
            var filter = loggedIn ? filterForSession(request) : new AuthFilter(auth, new ObjectMapper());
            var chain = mock(FilterChain.class);

            cors.doFilter(request, response, (req, res) -> filter.doFilter(req, res, chain));

            assertEquals(loggedIn ? 200 : 401, response.getStatus());
            assertEquals(origin, response.getHeader("Access-Control-Allow-Origin"));
            assertEquals("true", response.getHeader("Access-Control-Allow-Credentials"));
            if (loggedIn) verify(chain).doFilter(request, response);
            else verifyNoInteractions(chain);
        }
    }

    @Test
    void skipsEverythingWhenAuthDisabled() {
        AuthFilter filter = filter(false);
        assertTrue(filter.shouldNotFilter(new MockHttpServletRequest("GET", "/api/v1/products")));
    }

    @Test
    void rejectsRequestWhenExpectedAccountDiffersFromTheSession() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/office/local-products");
        request.addHeader(AuthFilter.EXPECTED_USER_HEADER, "account-a");
        MockHttpServletResponse response = new MockHttpServletResponse();
        FilterChain chain = mock(FilterChain.class);

        filterForSession(request).doFilter(request, response, chain);

        assertEquals(409, response.getStatus());
        assertEquals(409, new ObjectMapper().readTree(response.getContentAsString()).path("code").asInt());
        verifyNoInteractions(chain);
    }

    @Test
    void acceptsMatchingAndOlderRequestsWithoutExpectedAccountHeader() throws Exception {
        for (boolean hasHeader : new boolean[] { true, false }) {
            MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/office/local-products");
            if (hasHeader) request.addHeader(AuthFilter.EXPECTED_USER_HEADER, "account-b");
            MockHttpServletResponse response = new MockHttpServletResponse();
            FilterChain chain = mock(FilterChain.class);

            filterForSession(request).doFilter(request, response, chain);

            assertEquals("test-session", request.getAttribute(AuthFilter.SESSION_ID));
            verify(chain).doFilter(request, response);
        }
    }

    private AuthFilter filterForSession(MockHttpServletRequest request) {
        OfficeUser user = new OfficeUser();
        user.setUserId("account-b");
        user.setUsername("test");
        AuthService auth = mock(AuthService.class);
        when(auth.isEnabled()).thenReturn(true);
        var session = new OfficeUserSession();
        session.setSessionId("test-session");
        when(auth.checkSession(request)).thenReturn(new AuthService.SessionCheck(user, session, null));
        return new AuthFilter(auth, new ObjectMapper());
    }
}

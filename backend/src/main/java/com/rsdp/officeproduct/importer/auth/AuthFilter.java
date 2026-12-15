package com.rsdp.officeproduct.importer.auth;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.util.CurrentUserContext;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

@Component
@RequiredArgsConstructor
public class AuthFilter extends OncePerRequestFilter {
    public static final String SESSION_ID = "rsdp.auth.sessionId";

    static final String EXPECTED_USER_HEADER = "X-Office-Expected-User";

    private final AuthService auth;
    private final ObjectMapper objectMapper;

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        if (!auth.isEnabled() || "OPTIONS".equalsIgnoreCase(request.getMethod())) return true;
        String path = request.getRequestURI();
        // /office 子路径入口经 X-Forwarded-Prefix 处理后，前缀并入 requestURI 与 contextPath，
        // 直接 startsWith 会让过滤器被整体跳过（登录态校验与用户上下文均失效），先剥离 contextPath。
        String contextPath = request.getContextPath();
        if (contextPath != null && !contextPath.isEmpty() && path.startsWith(contextPath)) {
            path = path.substring(contextPath.length());
        }
        return path.startsWith("/api/auth/")
            || "/actuator/health".equals(path)
            || !(path.startsWith("/api/v1/") || path.startsWith("/uploads/"));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
        throws ServletException, IOException {
        AuthService.SessionCheck check = auth.checkSession(request);
        if (check.user() == null) {
            reject(response, HttpServletResponse.SC_UNAUTHORIZED, "请先登录");
            return;
        }
        // 标签页共用 Cookie。确认界面发起请求时的账号仍与当前会话一致，再交给业务处理。
        String expectedUserId = request.getHeader(EXPECTED_USER_HEADER);
        if (expectedUserId != null && !expectedUserId.equals(check.user().getUserId())) {
            reject(response, HttpServletResponse.SC_CONFLICT, "登录账号已变化，请刷新页面后重试");
            return;
        }
        if (check.renewedToken() != null) {
            ResponseCookie.ResponseCookieBuilder cookie = ResponseCookie.from(AuthService.COOKIE_NAME, check.renewedToken())
                .httpOnly(true).secure(auth.cookieSecure()).sameSite("Lax").path("/");
            if (Boolean.TRUE.equals(check.session().getRememberMe())) cookie.maxAge(auth.rememberTtlSeconds());
            response.addHeader("Set-Cookie", cookie.build().toString());
        }
        try {
            request.setAttribute(SESSION_ID, check.session().getSessionId());
            CurrentUserContext.set(check.user().getUsername());
            chain.doFilter(request, response);
        } finally {
            CurrentUserContext.clear();
        }
    }

    private void reject(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding("UTF-8");
        Result<Void> result = Result.fail(message);
        result.setCode(status);
        objectMapper.writeValue(response.getWriter(), result);
    }
}

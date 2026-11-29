package com.englishlearning.features.auth.security;

import com.englishlearning.common.api.ApiError;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.http.*;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.web.cors.*;
import org.springframework.web.filter.CorsFilter;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.json.JsonMapper;

final class BrowserSecurityFilters {
    private BrowserSecurityFilters() {}
    static CorsFilter cors(BrowserAuthSettings browser, JsonMapper mapper) {
        var configuration = new CorsConfiguration();
        configuration.setAllowedOrigins(browser.origins());
        configuration.setAllowCredentials(true);
        configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "OPTIONS"));
        configuration.setAllowedHeaders(List.of("Content-Type", "Authorization", "X-XSRF-TOKEN", "Idempotency-Key"));
        var source = new UrlBasedCorsConfigurationSource();
        var google=new CorsConfiguration(configuration);
        google.setAllowedMethods(List.of("GET","POST","DELETE","OPTIONS"));
        source.registerCorsConfiguration("/api/v1/integrations/google-calendar/**",google);
        source.registerCorsConfiguration("/api/v1/integrations/google-calendar",google);
        var teacherAccount = new CorsConfiguration(configuration);
        teacherAccount.setAllowedMethods(List.of("GET", "DELETE", "OPTIONS"));
        source.registerCorsConfiguration("/api/v1/teacher/payment-accounts/*",teacherAccount);
        var assignment = new CorsConfiguration(configuration);
        assignment.setAllowedMethods(List.of("PUT", "DELETE", "OPTIONS"));
        source.registerCorsConfiguration("/api/v1/teacher/courses/*/assignments/*", assignment);
        var admin=new CorsConfiguration(configuration);
        admin.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        source.registerCorsConfiguration("/api/v1/admin/**",admin);
        source.registerCorsConfiguration("/**", configuration);
        var filter = new CorsFilter(source);
        filter.setCorsProcessor(new DefaultCorsProcessor() {
            @Override protected void rejectRequest(ServerHttpResponse response) throws IOException {
                response.setStatusCode(HttpStatus.FORBIDDEN);
                response.getHeaders().setContentType(MediaType.APPLICATION_JSON);
                response.getHeaders().setCacheControl("no-store");
                response.getBody().write(mapper.writeValueAsString(
                        new ApiError("ACCESS_DENIED", "Access denied.")).getBytes(StandardCharsets.UTF_8));
                response.flush();
            }
        });
        return filter;
    }
    static OncePerRequestFilter transport(BrowserAuthSettings browser, JsonMapper mapper) {
        return new OncePerRequestFilter() {
            @Override protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                    FilterChain chain) throws ServletException, IOException {
                response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
                boolean allowed = browser.localHttp()
                        ? !request.isSecure() && "http".equals(request.getScheme())
                            && BrowserAuthSettings.loopback(request.getServerName())
                            && BrowserAuthSettings.loopback(request.getRemoteAddr())
                        : request.isSecure();
                if (!allowed) {
                    response.setStatus(403);
                    response.setContentType(MediaType.APPLICATION_JSON_VALUE);
                    response.getWriter().write(mapper.writeValueAsString(new ApiError("ACCESS_DENIED", "Access denied.")));
                    return;
                }
                chain.doFilter(request, response);
            }
        };
    }
}

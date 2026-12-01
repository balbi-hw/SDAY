package quiz.web;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class WebHeaders extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("X-Content-Type-Options", "nosniff");
        String path = request.getServletPath();
        boolean hostPage = path.equals("/host/admin") || path.equals("/host/admin/");
        String frames = hostPage ? "; frame-src https://www.youtube.com" : "; frame-src 'none'";
        String scripts = hostPage ? "'self' https://www.youtube.com" : "'self'";
        response.setHeader("Content-Security-Policy", "default-src 'self'; script-src " + scripts + "; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'" + frames);
        if (request.getServletPath().equals("/api/host/login") && request.getContentLengthLong() > 4096) {
            response.sendError(400); return;
        }
        chain.doFilter(request, response);
    }
}

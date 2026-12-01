package quiz.web;

import java.util.Map;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.server.*;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.config.annotation.*;
import org.springframework.web.socket.server.HandshakeInterceptor;

@Configuration
@EnableWebSocket
public class SocketConfig implements WebSocketConfigurer {
    private final GameSocket handler;
    public SocketConfig(GameSocket handler) { this.handler = handler; }
    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(handler, "/ws").addInterceptors(new HandshakeInterceptor() {
            public boolean beforeHandshake(ServerHttpRequest req, ServerHttpResponse res,
                                           WebSocketHandler handler, Map<String, Object> attributes) {
                if (req instanceof ServletServerHttpRequest servlet) {
                    String token = WebRoutes.cookie(servlet.getServletRequest());
                    if (token != null) attributes.put("hostCookie", token);
                }
                return true;
            }
            public void afterHandshake(ServerHttpRequest req, ServerHttpResponse res, WebSocketHandler h, Exception ex) {}
        }); // Spring's default same-origin check is retained. No wildcard origins.
    }
}

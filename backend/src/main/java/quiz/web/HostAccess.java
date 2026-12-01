package quiz.web;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.HashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** One server-issued host credential shared by HTTP and WebSocket authentication. */
@Component
public class HostAccess {
    private static final long TTL = 8 * 60 * 60 * 1000L;
    private record Failure(int count, long until) {}
    private final Map<String, Failure> failures = new HashMap<>();
    private final String password;
    private String token;
    private long expires;

    public HostAccess(@Value("${quiz.host-password}") String password) { this.password = password; }
    public boolean configured() { return !password.isBlank(); }

    public synchronized String login(String supplied, String address) {
        long now = System.currentTimeMillis();
        failures.entrySet().removeIf(entry -> entry.getValue().until() <= now);
        Failure previous = failures.get(address);
        if (previous != null && previous.count() >= 5) throw new LoginException("RATE_LIMITED");
        if (!configured()) throw new LoginException("HOST_NOT_CONFIGURED");
        if (supplied == null || !MessageDigest.isEqual(hash(supplied), hash(password))) {
            failures.put(address, new Failure(previous == null ? 1 : previous.count() + 1,
                    previous == null ? now + 60_000 : previous.until()));
            throw new LoginException("UNAUTHORIZED");
        }
        failures.remove(address);
        token = newToken();
        expires = now + TTL;
        return token;
    }

    public synchronized boolean valid(String supplied) {
        return token != null && supplied != null && System.currentTimeMillis() < expires
                && MessageDigest.isEqual(hash(supplied), hash(token));
    }

    public synchronized void logout(String supplied) { if (valid(supplied)) token = null; }
    public static String newToken() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }
    public static byte[] hash(String value) {
        try { return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)); }
        catch (Exception e) { throw new IllegalStateException(e); }
    }
    public static final class LoginException extends RuntimeException {
        public LoginException(String code) { super(code); }
    }
}

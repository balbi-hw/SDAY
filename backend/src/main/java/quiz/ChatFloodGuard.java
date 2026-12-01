package quiz;

import java.util.*;

/** Per-player sliding input window; reconnecting does not reset the penalty. */
public final class ChatFloodGuard {
    public static final int MAX_INPUTS = 10;
    public static final long WINDOW_NANOS = 3_000_000_000L;
    public static final long COOLDOWN_NANOS = 20_000_000_000L;
    private static final int RECENT_REQUESTS = 256;
    private static final class Window {
        final Deque<Long> inputs = new ArrayDeque<>();
        final Set<String> seen = new LinkedHashSet<>();
        Long blockedUntil;
    }
    private final Map<String, Window> players = new HashMap<>();

    /** Returns zero if admitted, or remaining penalty milliseconds. */
    public synchronized long admit(String playerId, String requestKey, long now) {
        Window window = players.computeIfAbsent(playerId, ignored -> new Window());
        if (window.seen.contains(requestKey)) return 0;
        long remaining = remaining(window, now);
        if (remaining > 0) return remaining;
        window.blockedUntil = null;
        while (!window.inputs.isEmpty() && now - window.inputs.getFirst() >= WINDOW_NANOS)
            window.inputs.removeFirst();
        if (window.inputs.size() >= MAX_INPUTS) {
            window.inputs.clear();
            window.blockedUntil = now + COOLDOWN_NANOS;
            return COOLDOWN_NANOS / 1_000_000L;
        }
        window.inputs.addLast(now);
        window.seen.add(requestKey);
        if (window.seen.size() > RECENT_REQUESTS) window.seen.remove(window.seen.iterator().next());
        return 0;
    }

    public synchronized long remainingMillis(String playerId, long now) {
        Window window = players.get(playerId);
        return window == null ? 0 : remaining(window, now);
    }

    private long remaining(Window window, long now) {
        if (window.blockedUntil == null) return 0;
        return Math.max(0, (window.blockedUntil - now + 999_999L) / 1_000_000L);
    }
}

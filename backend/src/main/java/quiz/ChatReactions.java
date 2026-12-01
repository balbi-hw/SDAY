package quiz;

import java.util.*;

/** In-memory message reactions; one choice per participant and message. */
public final class ChatReactions {
    public enum Kind { UP, DOWN, HEART, SKULL }
    public enum Result { UPDATED, DUPLICATE, UNKNOWN_MESSAGE, RATE_LIMITED }
    public record Summary(String messageId, Map<Kind, Integer> counts, Kind mine) {}
    private final Set<String> known = new HashSet<>();
    private final Map<String, Map<String, Kind>> reactions = new HashMap<>();
    private final Map<String, Long> last = new HashMap<>();
    private final Map<String, LinkedHashSet<String>> requests = new HashMap<>();

    public void register(String messageId) { known.add(messageId); }

    public Result toggle(String playerId, String messageId, Kind kind, String requestId, long now) {
        if (!known.contains(messageId)) return Result.UNKNOWN_MESSAGE;
        var seen = requests.computeIfAbsent(playerId, ignored -> new LinkedHashSet<>());
        if (seen.contains(requestId)) return Result.DUPLICATE;
        Long previous = last.get(playerId);
        if (previous != null && now - previous < 100_000_000L) return Result.RATE_LIMITED;
        last.put(playerId, now);
        seen.add(requestId);
        if (seen.size() > 128) seen.remove(seen.iterator().next());
        var choices = reactions.computeIfAbsent(messageId, ignored -> new HashMap<>());
        if (choices.get(playerId) == kind) choices.remove(playerId);
        else choices.put(playerId, kind);
        if (choices.isEmpty()) reactions.remove(messageId);
        return Result.UPDATED;
    }

    public Summary summary(String messageId, String viewer) {
        var choices = reactions.getOrDefault(messageId, Map.of());
        Map<Kind, Integer> counts = new EnumMap<>(Kind.class);
        for (Kind choice : choices.values()) counts.merge(choice, 1, Integer::sum);
        return new Summary(messageId, Map.copyOf(counts), viewer == null ? null : choices.get(viewer));
    }

    public Map<String, Summary> snapshot(String viewer) {
        Map<String, Summary> result = new HashMap<>();
        for (String messageId : reactions.keySet()) result.put(messageId, summary(messageId, viewer));
        return Map.copyOf(result);
    }
}

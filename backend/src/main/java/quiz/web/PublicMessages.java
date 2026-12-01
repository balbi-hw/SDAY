package quiz.web;

import java.util.*;
import quiz.GameCommand;
import quiz.GameState;
import quiz.ChatContentFilter;

/** Room-wide message timeline. Verdicts and credentials are never part of its payload. */
final class PublicMessages {
    record Message(String messageId, String playerId, String nickname, String teamId, String message, long serverTime) {}
    record WinnerHistory(long roundId, String questionId, String playerId, String correctMessageId, List<Message> messages) {
        WinnerHistory { messages = List.copyOf(messages); }
    }
    private record Key(String playerId, GameCommand.Type type, long roundId, String requestId) {}
    private final Map<Key, String> seen = new HashMap<>();
    private final Deque<Message> history = new ArrayDeque<>();
    private final Map<String, List<Message>> byPlayer = new HashMap<>();

    Message append(GameCommand command, GameState.Snapshot state) {
        if (command.type() != GameCommand.Type.CHAT && command.type() != GameCommand.Type.SUBMIT_ANSWER) return null;
        if (ChatContentFilter.isBlocked(command.answer())) return null;
        var player = state.players().get(command.playerId());
        if (player == null) return null;
        var key = new Key(player.playerId(), command.type(), command.roundId(), command.requestId());
        if (seen.containsKey(key)) return null;
        var message = new Message(UUID.randomUUID().toString(), player.playerId(), player.nickname(), player.teamId(), command.answer().strip(), System.currentTimeMillis());
        seen.put(key, message.messageId());
        history.addLast(message);
        byPlayer.computeIfAbsent(player.playerId(), ignored -> new ArrayList<>()).add(message);
        if (history.size() > 100) history.removeFirst();
        return message;
    }

    List<Message> snapshot() { return List.copyOf(history); }
    List<Message> historyFor(String playerId) { return List.copyOf(byPlayer.getOrDefault(playerId, List.of())); }
    WinnerHistory winningHistory(GameState.RoundResult round, Message correctMessage) {
        if (correctMessage == null || !Objects.equals(round.winnerPlayerId(), correctMessage.playerId())) return null;
        return new WinnerHistory(round.roundId(), round.questionId(), round.winnerPlayerId(), correctMessage.messageId(), historyFor(round.winnerPlayerId()));
    }
    String messageId(GameCommand command) {
        return seen.get(new Key(command.playerId(), command.type(), command.roundId(), command.requestId()));
    }
    WinnerHistory refreshWinnerHistory(WinnerHistory history) {
        return new WinnerHistory(history.roundId(), history.questionId(), history.playerId(),
                history.correctMessageId(), historyFor(history.playerId()));
    }
}

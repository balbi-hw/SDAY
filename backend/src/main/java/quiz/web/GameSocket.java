package quiz.web;

import com.fasterxml.jackson.databind.*;
import jakarta.annotation.PreDestroy;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.*;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import quiz.*;
import static quiz.GameState.*;

@Component
public class GameSocket extends TextWebSocketHandler {
    private static final Set<String> HOST_COMMANDS = Set.of("SELECT_QUESTION", "START_QUESTION", "END_ROUND", "FINISH_GAME", "CONFIRM_RESULTS", "START_BONUS_GAME", "START_MAIN_GAME", "REVEAL_IMAGE_HINT");
    private record Identity(String playerId, byte[] tokenHash) {}
    private record Delivery(Peer peer, String requestId, String type, GameCommand command,
                            Future<GameEngine.Outcome> future, String reconnectToken) {}
    private final class Peer {
        final WebSocketSession session;
        final OutboundChannel output;
        String playerId;
        String hostToken;
        int invalid;
        boolean binding;
        volatile long sendingSince;
        Peer(WebSocketSession session) {
            this.session = session;
            output = new OutboundChannel(text -> {
                try {
                    sendingSince = System.nanoTime();
                    session.sendMessage(new TextMessage(text));
                } catch (Exception e) { throw new IllegalStateException(e); }
                finally { sendingSince = 0; }
            }, () -> disconnect(this));
        }
    }

    private final GameEngine engine;
    private final QuestionCatalog catalog;
    private final HostAccess hosts;
    private final ObjectMapper mapper;
    private final Map<String, Peer> peers = new ConcurrentHashMap<>();
    private final Map<String, Identity> identities = new HashMap<>();
    private final Map<String, Peer> playerConnections = new HashMap<>();
    private final BlockingQueue<Delivery> deliveries = new ArrayBlockingQueue<>(1024);
    private final AtomicLong eventId = new AtomicLong();
    private final PublicMessages publicMessages = new PublicMessages();
    private final ChatReactions reactions = new ChatReactions();
    private final ChatFloodGuard floodGuard = new ChatFloodGuard();
    private final Thread publisher;
    private final ScheduledExecutorService monitor = Executors.newSingleThreadScheduledExecutor();
    private Peer hostPeer;
    private String sharedChatPlayerId;
    private PublicMessages.WinnerHistory latestWinnerHistory;
    private boolean stopped;

    public GameSocket(GameEngine engine, QuestionCatalog catalog, HostAccess hosts, ObjectMapper mapper) {
        this.engine = engine; this.catalog = catalog; this.hosts = hosts; this.mapper = mapper;
        publisher = Thread.ofVirtual().name("quiz-result-publisher").start(this::publishResults);
        monitor.scheduleAtFixedRate(() -> peers.values().forEach(peer -> {
            if (peer.sendingSince != 0 && System.nanoTime() - peer.sendingSince > 3_000_000_000L) disconnect(peer);
        }), 1, 1, TimeUnit.SECONDS);
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        session.setTextMessageSizeLimit(8192);
        session.setBinaryMessageSizeLimit(0);
        peers.put(session.getId(), new Peer(session));
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) {
        receive(peers.get(session.getId()), message.getPayload());
    }

    /** Admission and result registration share a lock, preserving engine registration order. */
    private synchronized void receive(Peer peer, String text) {
        if (peer == null || stopped) return;
        String requestId = null;
        try {
            if (text.length() > 8192) throw new IllegalArgumentException();
            JsonNode input = mapper.readTree(text);
            requestId = required(input, "requestId", 100);
            String type = required(input, "type", 40);
            JsonNode payload = input.path("payload");
            if (!payload.isObject()) throw new IllegalArgumentException();
            if (type.equals("HOST_AUTH")) {
                if (peer.playerId != null) { error(peer, requestId, "UNAUTHORIZED"); return; }
                String cookie = (String) peer.session.getAttributes().get("hostCookie");
                if (!hosts.valid(cookie) && !payload.path("password").isTextual()) {
                    error(peer, requestId, "UNAUTHORIZED"); return;
                }
                String token = hosts.valid(cookie) ? cookie : hosts.login(required(payload, "password", 1024), peer.session.getRemoteAddress().getAddress().getHostAddress());
                if (hostPeer != null && hostPeer != peer) {
                    hostPeer.hostToken = null;
                    error(hostPeer, null, "AUTH_REPLACED");
                }
                hostPeer = peer;
                peer.hostToken = token;
                send(peer, "HOST_AUTHENTICATED", requestId, Map.of(), engine.snapshot().version());
                snapshot(peer, engine.snapshot(), requestId);
                return;
            }
            if (type.equals("GET_STATE")) {
                var state = engine.snapshot();
                snapshot(peer, state, requestId);
                send(peer, "SHARED_CHAT_HISTORY", null, sharedChatPayload(state), state.version());
                return;
            }
            if (type.equals("SHOW_CHAT_HISTORY") || type.equals("HIDE_CHAT_HISTORY")) {
                if (!isHost(peer)) { error(peer, requestId, "UNAUTHORIZED"); return; }
                var state = engine.snapshot();
                if (type.equals("SHOW_CHAT_HISTORY")) {
                    if (state.phase() == Phase.OPEN || state.phase() == Phase.COUNTDOWN || state.phase() == Phase.FINISHED) {
                        error(peer, requestId, "INVALID_STATE"); return;
                    }
                    String playerId = required(payload, "playerId", 100);
                    if (!state.players().containsKey(playerId)) { error(peer, requestId, "PLAYER_NOT_FOUND"); return; }
                    sharedChatPlayerId = playerId;
                } else sharedChatPlayerId = null;
                broadcastSharedChat(state, peer, requestId);
                return;
            }
            if (type.equals("GET_CHAT_HISTORY")) {
                if (!isHost(peer) && (peer.playerId == null || playerConnections.get(peer.playerId) != peer)) {
                    error(peer, requestId, "UNAUTHORIZED"); return;
                }
                String playerId = required(payload, "playerId", 100);
                var state = engine.snapshot();
                var player = state.players().get(playerId);
                if (player == null) { error(peer, requestId, "PLAYER_NOT_FOUND"); return; }
                send(peer, "CHAT_HISTORY", requestId, Map.of("playerId", playerId, "nickname", player.nickname(),
                        "messages", publicMessages.historyFor(playerId)), state.version());
                return;
            }
            if (type.equals("REACT")) {
                if (peer.playerId == null || playerConnections.get(peer.playerId) != peer) {
                    error(peer, requestId, "UNAUTHORIZED"); return;
                }
                var state = engine.snapshot();
                if (state.phase() == Phase.FINISHED) { error(peer, requestId, "INVALID_STATE"); return; }
                String messageId = required(payload, "messageId", 100);
                var kind = ChatReactions.Kind.valueOf(required(payload, "kind", 10));
                var result = reactions.toggle(peer.playerId, messageId, kind, requestId, System.nanoTime());
                if (result == ChatReactions.Result.UNKNOWN_MESSAGE) { error(peer, requestId, "MESSAGE_NOT_FOUND"); return; }
                if (result == ChatReactions.Result.RATE_LIMITED) { error(peer, requestId, "REACTION_RATE_LIMITED"); return; }
                if (result == ChatReactions.Result.DUPLICATE) {
                    send(peer, "REACTION_UPDATED", requestId, reactions.summary(messageId, peer.playerId), state.version());
                } else {
                    for (Peer target : peers.values())
                        send(target, "REACTION_UPDATED", target == peer ? requestId : null, reactions.summary(messageId, target.playerId), state.version());
                }
                return;
            }
            if (type.equals("RECONNECT")) {
                if (peer.playerId != null || peer.binding || peer.hostToken != null) throw new IllegalArgumentException();
                String playerId = required(payload, "playerId", 100);
                String token = required(payload, "token", 128);
                var identity = identities.get(playerId);
                if (identity == null || !MessageDigest.isEqual(identity.tokenHash(), HostAccess.hash(token))) {
                    error(peer, requestId, "INVALID_TOKEN"); return;
                }
                bind(peer, playerId);
                send(peer, "RECONNECTED", requestId, identityPayload(playerId, null), engine.snapshot().version());
                snapshot(peer, engine.snapshot(), requestId);
                if (hostPeer != null && hostPeer != peer) snapshot(hostPeer, engine.snapshot(), null);
                return;
            }
            if (deliveries.remainingCapacity() == 0) { error(peer, requestId, "SERVER_BUSY"); return; }
            GameCommand command;
            String reconnectToken = null;
            if (type.equals("JOIN")) {
                if (peer.playerId != null || peer.binding || peer.hostToken != null) throw new IllegalArgumentException();
                String nickname = required(payload, "nickname", 20);
                String team = required(payload, "teamId", 3);
                String playerId = UUID.randomUUID().toString();
                command = GameCommand.register(requestId, playerId, nickname, team);
                reconnectToken = HostAccess.newToken();
                peer.binding = true;
            } else if (type.equals("SUBMIT_ANSWER") || type.equals("CHAT")) {
                if (peer.playerId == null || playerConnections.get(peer.playerId) != peer) {
                    error(peer, requestId, "UNAUTHORIZED"); return;
                }
                command = type.equals("CHAT") ? GameCommand.chat(requestId, peer.playerId, required(payload, "message", 200))
                        : GameCommand.answer(requestId, peer.playerId, round(input), required(payload, "answer", 100));
                long remaining = floodGuard.admit(peer.playerId, type + ":" + command.roundId() + ":" + requestId, System.nanoTime());
                if (remaining > 0) {
                    send(peer, "ERROR", requestId, Map.of("code", "CHAT_COOLDOWN", "remainingMillis", remaining), engine.snapshot().version());
                    return;
                }
            } else if (HOST_COMMANDS.contains(type)) {
                if (!isHost(peer)) { error(peer, requestId, "UNAUTHORIZED"); return; }
                command = type.equals("SELECT_QUESTION") ? GameCommand.select(requestId, required(payload, "questionId", 100))
                        : GameCommand.host(GameCommand.Type.valueOf(type), requestId, (type.equals("END_ROUND") || type.equals("REVEAL_IMAGE_HINT")) ? round(input) : 0);
            } else throw new IllegalArgumentException();
            var future = engine.submitOutcome(command);
            deliveries.add(new Delivery(peer, requestId, type, command, future, reconnectToken));
        } catch (HostAccess.LoginException e) { error(peer, requestId, e.getMessage()); }
        catch (Exception e) {
            error(peer, requestId, "BAD_REQUEST");
            if (++peer.invalid >= 5) disconnect(peer);
        }
    }

    private void publishResults() {
        try {
            while (!Thread.currentThread().isInterrupted()) {
                Delivery delivery = deliveries.take();
                GameEngine.Outcome outcome = delivery.future().get();
                synchronized (this) { deliver(delivery, outcome); }
            }
        } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        catch (Exception e) {
            org.slf4j.LoggerFactory.getLogger(GameSocket.class).error("WebSocket result publisher failed", e);
            peers.values().forEach(peer -> error(peer, null, "ENGINE_STOPPED"));
        }
    }

    private void deliver(Delivery delivery, GameEngine.Outcome outcome) {
        Result result = outcome.result();
        Snapshot state = outcome.snapshot();
        Peer peer = delivery.peer();
        if (outcome.changed() && sharedChatPlayerId != null &&
                (state.phase() == Phase.COUNTDOWN || state.phase() == Phase.OPEN || state.phase() == Phase.FINISHED || result.code() == Code.MAIN_GAME_STARTED)) {
            sharedChatPlayerId = null;
            broadcastSharedChat(state, null, null);
        }
        if (peer == null && (result.code() == Code.SERVER_BUSY || result.code() == Code.COUNTDOWN_NOT_READY)) {
            scheduleReveal(delivery.command().questionId(), 25);
            return;
        }
        if (result.code() == Code.QUESTION_COUNTDOWN && outcome.changed()) {
            Countdown countdown = state.countdown();
            scheduleReveal(countdown.countdownId(), Math.max(1, countdown.questionOpensAt() - System.currentTimeMillis()));
        }
        PublicMessages.Message publicMessage = result.code() == Code.CONTENT_BLOCKED || (delivery.type().equals("CHAT") && !result.accepted())
                ? null : publicMessages.append(delivery.command(), state);
        if (outcome.changed() && result.code() == Code.CORRECT_ANSWER) {
            latestWinnerHistory = publicMessages.winningHistory(state.rounds().getLast(), publicMessage);
        }
        if (publicMessage != null) {
            reactions.register(publicMessage.messageId());
            peers.values().forEach(target -> send(target, "CHAT_MESSAGE", null, publicMessage, state.version()));
        }
        if (delivery.type().equals("JOIN")) {
            peer.binding = false;
            if (result.accepted()) {
                identities.put(delivery.command().playerId(), new Identity(delivery.command().playerId(), HostAccess.hash(delivery.reconnectToken())));
                bind(peer, delivery.command().playerId());
                send(peer, "JOINED", delivery.requestId(), identityPayload(peer.playerId, delivery.reconnectToken()), result.stateVersion());
            }
        }
        if (delivery.type().equals("CHAT")) {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("accepted", result.accepted()); payload.put("code", result.code());
            if (result.accepted()) payload.put("messageId", publicMessages.messageId(delivery.command()));
            send(peer, "CHAT_RESULT", delivery.requestId(), payload, result.stateVersion());
        } else if (delivery.type().equals("SUBMIT_ANSWER")) {
            send(peer, "ANSWER_RECEIVED", delivery.requestId(), Map.of("accepted", result.accepted(), "sequence", result.sequence()), result.stateVersion());
            send(peer, "ANSWER_RESULT", delivery.requestId(), result, result.stateVersion());
        } else if (peer != null && !delivery.type().equals("JOIN") && result.accepted()) {
            send(peer, "COMMAND_RESULT", delivery.requestId(), result, result.stateVersion());
        }
        if (peer != null && !result.accepted() && !delivery.type().equals("CHAT")) send(peer, "ERROR", delivery.requestId(), Map.of("code", result.code(), "remainingAttempts", result.remainingAttempts()), result.stateVersion());

        if (outcome.changed()) {
            String event = switch (result.code()) {
                case QUESTION_SELECTED -> "QUESTION_SELECTED";
                case QUESTION_COUNTDOWN -> "QUESTION_COUNTDOWN";
                case QUESTION_STARTED -> "QUESTION_STARTED";
                case CORRECT_ANSWER, ROUND_ENDED -> "ROUND_ENDED";
                case GAME_FINISHED -> "GAME_FINISHED";
                case RESULTS_CONFIRMED -> "RESULTS_CONFIRMED";
                case BONUS_GAME_STARTED -> "BONUS_GAME_STARTED";
                case MAIN_GAME_STARTED -> "MAIN_GAME_STARTED";
                default -> null;
            };
            for (Peer target : peers.values()) {
                if (event != null) send(target, event, null, view(target, state), state.version());
                if (result.code() == Code.CORRECT_ANSWER && latestWinnerHistory != null)
                    send(target, "ROUND_WINNER_HISTORY", null, latestWinnerHistory, state.version());
                if (result.code() == Code.CORRECT_ANSWER) send(target, "SCOREBOARD_UPDATED", null, state.scoreboard(), state.version());
                snapshot(target, state, null);
            }
        } else if (peer != null) snapshot(peer, engine.snapshot(), null);
    }

    /** Only the server scheduler can insert reveal commands; clients cannot name this type. */
    private void scheduleReveal(String countdownId, long delayMillis) {
        if (stopped) return;
        monitor.schedule(() -> {
            synchronized (this) {
                if (stopped || engine.snapshot().countdown() == null
                        || !engine.snapshot().countdown().countdownId().equals(countdownId)) return;
                if (deliveries.remainingCapacity() == 0) { scheduleReveal(countdownId, 25); return; }
                GameCommand command = GameCommand.reveal(countdownId);
                deliveries.add(new Delivery(null, command.requestId(), "REVEAL_INTERNAL", command, engine.submitOutcome(command), null));
            }
        }, delayMillis, TimeUnit.MILLISECONDS);
    }

    private Map<String, Object> identityPayload(String playerId, String token) {
        var player = engine.snapshot().players().get(playerId);
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("playerId", playerId); payload.put("nickname", player.nickname()); payload.put("teamId", player.teamId());
        if (token != null) payload.put("token", token);
        return payload;
    }

    private void bind(Peer peer, String playerId) {
        Peer old = playerConnections.put(playerId, peer);
        if (old != null && old != peer) {
            old.playerId = null;
            error(old, null, "SESSION_REPLACED");
            disconnect(old, new CloseStatus(4001, "SESSION_REPLACED"));
        }
        peer.playerId = playerId;
    }

    private boolean isHost(Peer peer) { return peer == hostPeer && hosts.valid(peer.hostToken); }

    private Map<String, Object> sharedChatPayload(Snapshot state) {
        var player = sharedChatPlayerId == null ? null : state.players().get(sharedChatPlayerId);
        if (player == null) return Map.of();
        return Map.of("playerId", player.playerId(), "nickname", player.nickname(), "teamId", player.teamId(),
                "messages", publicMessages.historyFor(player.playerId()));
    }

    private void broadcastSharedChat(Snapshot state, Peer requester, String requestId) {
        var payload = sharedChatPayload(state);
        for (Peer target : peers.values()) {
            send(target, "SHARED_CHAT_HISTORY", target == requester ? requestId : null, payload, state.version());
        }
    }

    private Map<String, Object> view(Peer peer, Snapshot state) {
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("phase", state.phase()); view.put("roundId", state.roundId());
        view.put("usedQuestions", state.usedQuestions()); view.put("scoreboard", state.scoreboard());
        view.put("individualScoreboard", state.individualScoreboard());
        view.put("countdown", state.countdown()); view.put("recentChats", publicMessages.snapshot());
        view.put("finalResults", state.finalResults());
        view.put("bonusGame", state.bonusGame());
        view.put("practiceGame", state.practiceGame());
        view.put("chatMode", switch (state.phase()) {
            case LOBBY, READY, CLOSED -> "CHAT";
            case OPEN -> "ANSWER";
            case COUNTDOWN -> "DISABLED";
            case FINISHED -> "READ_ONLY";
        });
        view.put("connectedPlayers", playerConnections.values().stream().filter(p -> p.session.isOpen()).count());
        view.put("chatCooldownMs", peer.playerId == null ? 0 : floodGuard.remainingMillis(peer.playerId, System.nanoTime()));
        Player me = peer.playerId == null ? null : state.players().get(peer.playerId);
        view.put("me", me);
        view.put("remainingAttempts", GameEngine.UNLIMITED_ATTEMPTS);
        var question = state.selectedQuestion();
        // Only the host receives the selected ID early for silent music preparation.
        if (isHost(peer) && question != null) view.put("musicQuestionId", question.id());
        boolean visible = question != null && state.usedQuestions().contains(question.id());
        if (question != null && visible) {
            var full = catalog.findAny(question.id()).orElseThrow();
            Map<String, Object> detail = new LinkedHashMap<>();
            detail.put("id", full.id()); detail.put("categoryId", full.categoryId()); detail.put("number", full.number());
            detail.put("prompt", full.prompt()); detail.put("points", full.points());
            boolean showImages = state.canRevealQuestionImage(full);
            if (showImages && full.imageFile() != null) detail.put("imageUrl", "/api/question-image/" + full.id());
            else if (showImages && !full.imageFiles().isEmpty()) detail.put("imageUrls",
                    java.util.stream.IntStream.range(0, full.imageFiles().size())
                            .mapToObj(index -> "/api/question-image/" + full.id() + "/" + index).toList());
            if (showImages && full.additionalImageFile() != null) {
                detail.put("hasAdditionalImage", true);
                if (question.additionalImageRevealed()) detail.put("additionalImageUrl", "/api/question-hint/" + full.id());
            }
            boolean closedQuestion = state.rounds().stream().anyMatch(r -> r.questionId().equals(full.id()));
            if (closedQuestion) detail.put("acceptedAnswers", full.acceptedAnswers());
            view.put("question", detail);
        } else view.put("question", null);
        view.put("lastResult", state.rounds().isEmpty() ? null : state.rounds().getLast());
        view.put("questionWinners", state.rounds().stream()
                .filter(round -> round.winnerPlayerId() != null && round.winnerTeamId() != null)
                .map(round -> Map.of("questionId", round.questionId(), "playerId", round.winnerPlayerId(),
                        "teamId", round.winnerTeamId(), "nickname", state.players().get(round.winnerPlayerId()).nickname()))
                .toList());
        return view;
    }

    private void snapshot(Peer peer, Snapshot state, String requestId) {
        var payload = view(peer, state);
        if (requestId != null) payload.put("reactions", reactions.snapshot(peer.playerId));
        // Restore the complete current winner timeline on explicit state requests (including reconnect).
        if (requestId != null && state.phase() == Phase.CLOSED && latestWinnerHistory != null
                && latestWinnerHistory.roundId() == state.roundId()) {
            payload.put("winnerHistory", publicMessages.refreshWinnerHistory(latestWinnerHistory));
        }
        send(peer, "STATE_SNAPSHOT", requestId, payload, state.version());
    }
    private void error(Peer peer, String requestId, String code) {
        send(peer, "ERROR", requestId, Map.of("code", code), engine.snapshot().version());
    }
    private void send(Peer peer, String type, String requestId, Object payload, long version) {
        try {
            Map<String, Object> event = new LinkedHashMap<>();
            event.put("type", type); event.put("requestId", requestId);
            event.put("eventId", eventId.incrementAndGet()); event.put("stateVersion", version);
            event.put("serverTime", System.currentTimeMillis()); event.put("payload", payload);
            peer.output.offer(mapper.writeValueAsString(event));
        } catch (Exception e) { disconnect(peer); }
    }

    private static String required(JsonNode object, String field, int limit) {
        JsonNode value = object.path(field);
        if (!value.isTextual() || value.asText().isBlank() || value.asText().length() > limit) throw new IllegalArgumentException();
        return value.asText();
    }
    private static long round(JsonNode input) {
        var value = input.path("roundId");
        if (!value.isIntegralNumber() || !value.canConvertToLong() || value.asLong() <= 0) throw new IllegalArgumentException();
        return value.asLong();
    }
    private void disconnect(Peer peer) {
        disconnect(peer, CloseStatus.POLICY_VIOLATION);
    }
    private void disconnect(Peer peer, CloseStatus status) {
        peer.output.close();
        Thread.startVirtualThread(() -> {
            try { peer.session.close(status); } catch (Exception ignored) {}
        });
    }
    @Override
    public synchronized void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        Peer peer = peers.remove(session.getId());
        if (peer == null) return;
        peer.output.close();
        if (peer.playerId != null) playerConnections.remove(peer.playerId, peer);
        if (hostPeer == peer) hostPeer = null;
        if (!stopped) peers.values().forEach(target -> snapshot(target, engine.snapshot(), null));
    }
    @PreDestroy
    public synchronized void close() {
        stopped = true;
        publisher.interrupt(); monitor.shutdownNow();
        peers.values().forEach(this::disconnect);
    }
}

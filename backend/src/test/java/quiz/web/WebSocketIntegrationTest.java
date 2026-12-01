package quiz.web;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.net.URI;
import java.net.http.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"quiz.host-password=integration-test-password", "server.address=127.0.0.1"})
class WebSocketIntegrationTest {
    @TestConfiguration
    static class Fixture {
        @Bean @Primary
        quiz.QuestionCatalog fixtureCatalog() throws Exception {
            try (var input = Fixture.class.getResourceAsStream("/questions-fixture.json");
                 var production = Fixture.class.getResourceAsStream("/questions.json")) {
                var mapper = new ObjectMapper();
                var fixture = (ObjectNode) mapper.readTree(input);
                var actual = mapper.readTree(production);
                // Exercise the real practice question and current music intervals over HTTP/WebSocket.
                fixture.set("practiceQuestion", actual.path("practiceQuestion"));
                for (var question : fixture.path("questions")) {
                    String id = question.path("id").asText();
                    // Separate the photo-hint round from the music round in this integration fixture.
                    if (id.equals("C1Q1")) ((ObjectNode) question).remove("additionalImageFile");
                    if (id.equals("C1Q2")) {
                        ((ObjectNode) question).put("imageFile", "C2Q1.jpg");
                        ((ObjectNode) question).put("additionalImageFile", "C2Q2.jpg");
                    }
                    if (id.equals("C1Q4") || id.equals("C1Q5")) {
                        for (var actualQuestion : actual.path("questions")) {
                            if (actualQuestion.path("id").asText().equals(id))
                                ((ObjectNode) question).set("musicClip", actualQuestion.path("musicClip"));
                        }
                    }
                }
                return quiz.QuestionCatalog.fromJson(mapper.writeValueAsString(fixture));
            }
        }
    }
    @LocalServerPort int port;
    private final ObjectMapper mapper = new ObjectMapper();
    private final HttpClient http = HttpClient.newHttpClient();
    private String base() { return "http://127.0.0.1:" + port; }

    private final class Client implements WebSocket.Listener, AutoCloseable {
        WebSocket socket;
        final BlockingQueue<JsonNode> events = new LinkedBlockingQueue<>();
        final List<JsonNode> all = new CopyOnWriteArrayList<>();
        final StringBuilder text = new StringBuilder();
        final CompletableFuture<Integer> closeCode = new CompletableFuture<>();
        Client(String cookie) {
            var builder = http.newWebSocketBuilder();
            if (cookie != null) builder.header("Cookie", cookie);
            socket = builder.buildAsync(URI.create("ws://127.0.0.1:" + port + "/ws"), this).join();
        }
        public void onOpen(WebSocket webSocket) { webSocket.request(1); }
        public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
            closeCode.complete(statusCode); return null;
        }
        public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
            text.append(data);
            if (last) {
                try { var event = mapper.readTree(text.toString()); events.add(event); all.add(event); }
                catch (Exception e) { throw new IllegalStateException(e); }
                text.setLength(0);
            }
            webSocket.request(1);
            return null;
        }
        void send(String type, String id, long round, Object payload) throws Exception {
            var body = new LinkedHashMap<String, Object>();
            body.put("type", type); body.put("requestId", id); body.put("payload", payload);
            if (round > 0) body.put("roundId", round);
            socket.sendText(mapper.writeValueAsString(body), true).join();
        }
        JsonNode waitFor(String type, String requestId) throws Exception {
            return waitFor(type, requestId, event -> true);
        }
        JsonNode waitFor(String type, String requestId, java.util.function.Predicate<JsonNode> predicate) throws Exception {
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(15);
            while (System.nanoTime() < deadline) {
                JsonNode event = events.poll(1, TimeUnit.SECONDS);
                if (event != null && event.path("type").asText().equals(type)
                        && (requestId == null || event.path("requestId").asText().equals(requestId)) && predicate.test(event)) return event;
            }
            fail("Missing " + type + " / " + requestId + ": " + all);
            return null;
        }
        JsonNode snapshot(String id) throws Exception {
            send("GET_STATE", id, 0, Map.of());
            return waitFor("STATE_SNAPSHOT", id).path("payload");
        }
        public void close() { socket.abort(); }
    }

    private HttpResponse<String> request(String path, String cookie) throws Exception {
        var builder = HttpRequest.newBuilder(URI.create(base() + path));
        if (cookie != null) builder.header("Cookie", cookie);
        return http.send(builder.GET().build(), HttpResponse.BodyHandlers.ofString());
    }

    private void simultaneousAnswers(List<Client> players, long roundId, String prefix, String answer) throws Exception {
        try (var pool = Executors.newFixedThreadPool(players.size())) {
            var gate = new CountDownLatch(1);
            List<Future<?>> sends = new ArrayList<>();
            for (int i = 0; i < players.size(); i++) {
                Client player = players.get(i);
                String id = prefix + i;
                sends.add(pool.submit(() -> { gate.await(); player.send("SUBMIT_ANSWER", id, roundId, Map.of("answer", answer)); return null; }));
            }
            gate.countDown();
            for (var send : sends) send.get(10, TimeUnit.SECONDS);
        }
        int winners = 0;
        for (int i = 0; i < players.size(); i++) {
            var result = players.get(i).waitFor("ANSWER_RESULT", prefix + i).path("payload");
            if (result.path("code").asText().equals("CORRECT_ANSWER")) winners++;
            else assertEquals("ROUND_CLOSED", result.path("code").asText());
        }
        assertEquals(1, winners, "exactly one correct answer in the round");
    }

    @Test
    void authenticationRejectsWrongPasswordAndCrossOriginLogin() throws Exception {
        var wrong = http.send(HttpRequest.newBuilder(URI.create(base() + "/api/host/login"))
                .header("Origin", base()).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("{\"password\":\"wrong\"}"))
                .build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(401, wrong.statusCode());
        var crossOrigin = http.send(HttpRequest.newBuilder(URI.create(base() + "/api/host/login"))
                .header("Origin", "https://other.example").header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("{\"password\":\"integration-test-password\"}"))
                .build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(403, crossOrigin.statusCode());
        try (Client outsider = new Client(null)) {
            outsider.send("HOST_AUTH", "no-credential", 0, Map.of());
            assertEquals("UNAUTHORIZED", outsider.waitFor("ERROR", "no-credential").path("payload").path("code").asText());
            outsider.send("HOST_AUTH", "wrong-credential", 0, Map.of("password", "wrong"));
            assertEquals("UNAUTHORIZED", outsider.waitFor("ERROR", "wrong-credential").path("payload").path("code").asText());
        }
    }

    @Test
    void fullProtocolWithSixtyPlayers() throws Exception {
        assertEquals(303, request("/host/admin", null).statusCode());
        assertEquals(401, request("/api/host/catalog", null).statusCode());
        assertFalse(request("/api/player/catalog", null).body().contains("acceptedAnswers"));
        assertFalse(request("/api/player/catalog", null).body().contains("musicClips"));
        assertFalse(request("/api/player/catalog", null).body().contains("imageFile"));
        assertEquals(404, request("/api/question-image/C1Q1", null).statusCode());
        assertFalse(request("/api/player/catalog", null).body().contains("ee2mcqcGL_c"));
        assertTrue(request("/player", null).headers().firstValue("Content-Security-Policy").orElseThrow().contains("frame-src 'none'"));
        assertEquals(404, request("/api/preview/catalog", null).statusCode());
        assertEquals(404, request("/host-login.html", null).statusCode());
        assertEquals(200, request("/components/chat-panel.js", null).statusCode());
        for (int i = 1; i <= 7; i++) {
            var bg = request("/api/background/" + i, null);
            assertEquals(200, bg.statusCode());
            assertEquals(i == 3 ? "image/webp" : "image/png", bg.headers().firstValue("Content-Type").orElseThrow());
        }
        assertEquals(404, request("/api/background/0", null).statusCode());
        assertEquals(404, request("/api/background/8", null).statusCode());
        var login = http.send(HttpRequest.newBuilder(URI.create(base() + "/api/host/login"))
                .header("Origin", base()).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("{\"password\":\"integration-test-password\"}"))
                .build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, login.statusCode());
        String cookie = login.headers().firstValue("Set-Cookie").orElseThrow().split(";")[0];
        assertEquals(200, request("/host/admin", cookie).statusCode());
        assertFalse(request("/api/host/catalog", cookie).body().contains("acceptedAnswers"));
        assertFalse(request("/api/host/catalog", cookie).body().contains("prompt"));
        var hostCatalog = mapper.readTree(request("/api/host/catalog", cookie).body());
        assertEquals("ee2mcqcGL_c", hostCatalog.path("musicClips").path("C1Q1").path("videoId").asText());
        var publicCatalog = mapper.readTree(request("/api/player/catalog", null).body());
        assertEquals(25, publicCatalog.path("questions").size());
        assertEquals(1, publicCatalog.path("practiceQuestions").size());
        assertEquals("PQ1", publicCatalog.path("practiceQuestions").get(0).path("id").asText());
        assertEquals(0, publicCatalog.path("practiceQuestions").get(0).path("points").asInt(-1));
        assertEquals(publicCatalog.path("practiceQuestions"), hostCatalog.path("practiceQuestions"));
        var clips = hostCatalog.path("musicClips");
        assertEquals("-q_S27LbNKU", clips.path("PQ1").path("videoId").asText());
        for (var expected : Map.of("PQ1", List.of(160, 186), "C1Q4", List.of(79, 119), "C1Q5", List.of(40, 60)).entrySet()) {
            var loop = clips.path(expected.getKey()).path("loopHint");
            assertEquals(expected.getValue().get(0).intValue(), loop.path("startSeconds").asInt());
            assertEquals(expected.getValue().get(1).intValue(), loop.path("endSeconds").asInt());
        }
        assertTrue(request("/host/admin", cookie).headers().firstValue("Content-Security-Policy").orElseThrow().contains("frame-src https://www.youtube.com"));
        List<Client> players = new ArrayList<>();
        try (Client host = new Client(cookie); Client outsider = new Client(null)) {
            outsider.send("SELECT_QUESTION", "unauthorized", 0, Map.of("questionId", "C1Q1"));
            assertEquals("UNAUTHORIZED", outsider.waitFor("ERROR", "unauthorized").path("payload").path("code").asText());
            outsider.send("CONFIRM_RESULTS", "unauthorized-final", 0, Map.of());
            assertEquals("UNAUTHORIZED", outsider.waitFor("ERROR", "unauthorized-final").path("payload").path("code").asText());
            outsider.socket.sendText("{broken", true).join();
            assertEquals("BAD_REQUEST", outsider.waitFor("ERROR", null).path("payload").path("code").asText());
            host.send("HOST_AUTH", "auth", 0, Map.of());
            host.waitFor("HOST_AUTHENTICATED", "auth");
            for (int i = 0; i < 60; i++) {
                Client player = new Client(null);
                players.add(player);
                player.send("JOIN", "join-" + i, 0, Map.of("nickname", "player-" + i, "teamId", "T" + (i % 10 + 1)));
                player.waitFor("JOINED", "join-" + i);
            }
            outsider.send("JOIN", "duplicate-name", 0, Map.of("nickname", "player-0", "teamId", "T1"));
            assertEquals("NICKNAME_TAKEN", outsider.waitFor("ERROR", "duplicate-name").path("payload").path("code").asText());

            // Practice -> main transition is synchronized for all sixty participants.
            var practiceLobby = host.snapshot("practice-lobby");
            assertTrue(practiceLobby.path("practiceGame").asBoolean());
            assertEquals("LOBBY", practiceLobby.path("phase").asText());
            for (Client player : players)
                assertTrue(player.snapshot("practice-lobby-player").path("practiceGame").asBoolean());
            host.send("SELECT_QUESTION", "practice-select", 0, Map.of("questionId", "PQ1"));
            host.waitFor("COMMAND_RESULT", "practice-select");
            host.send("START_QUESTION", "practice-start", 0, Map.of());
            host.waitFor("COMMAND_RESULT", "practice-start");
            var practiceCountdown = host.waitFor("QUESTION_COUNTDOWN", null).path("payload");
            assertTrue(practiceCountdown.path("practiceGame").asBoolean());
            assertEquals("PQ1", practiceCountdown.path("musicQuestionId").asText());
            assertTrue(practiceCountdown.path("question").isNull());
            for (Client player : players) {
                var pending = player.waitFor("QUESTION_COUNTDOWN", null).path("payload");
                assertEquals(practiceCountdown.path("countdown"), pending.path("countdown"));
                assertTrue(pending.path("question").isNull());
            }
            var practiceOpen = host.waitFor("QUESTION_STARTED", null).path("payload");
            long practiceRound = practiceOpen.path("roundId").asLong();
            assertEquals("PQ1", practiceOpen.path("question").path("id").asText());
            assertFalse(practiceOpen.path("question").has("imageUrl"));
            assertEquals(404, request("/api/question-image/PQ1", null).statusCode());
            for (Client player : players) {
                var opened = player.waitFor("QUESTION_STARTED", null).path("payload");
                assertEquals(practiceOpen.path("question"), opened.path("question"));
                assertEquals(practiceRound, opened.path("roundId").asLong());
            }
            simultaneousAnswers(players, practiceRound, "practice-answer-", "BAD");
            var practiceClosed = host.snapshot("practice-closed");
            assertEquals("CLOSED", practiceClosed.path("phase").asText());
            assertEquals("/api/question-image/PQ1", practiceClosed.path("question").path("imageUrl").asText());
            assertEquals(200, request("/api/question-image/PQ1", null).statusCode());
            String practiceWinner = practiceClosed.path("lastResult").path("winnerPlayerId").asText();
            assertFalse(practiceWinner.isBlank());
            assertEquals(0, practiceClosed.path("lastResult").path("points").asInt(-1));
            assertEquals(practiceLobby.path("scoreboard"), practiceClosed.path("scoreboard"));
            assertEquals(practiceLobby.path("individualScoreboard"), practiceClosed.path("individualScoreboard"));
            for (Client player : players) {
                var result = player.snapshot("practice-result-player");
                assertEquals(practiceClosed.path("lastResult"), result.path("lastResult"));
                assertEquals(practiceClosed.path("question"), result.path("question"));
                assertEquals(practiceClosed.path("winnerHistory"), result.path("winnerHistory"));
            }
            host.send("START_MAIN_GAME", "main-start", 0, Map.of());
            host.waitFor("COMMAND_RESULT", "main-start");
            var main = host.waitFor("MAIN_GAME_STARTED", null).path("payload");
            assertFalse(main.path("practiceGame").asBoolean());
            assertEquals("LOBBY", main.path("phase").asText());
            assertTrue(main.path("question").isNull());
            assertEquals(practiceWinner, main.path("lastResult").path("winnerPlayerId").asText());
            assertEquals(1, main.path("usedQuestions").size());
            assertEquals("PQ1", main.path("usedQuestions").get(0).asText());
            for (Client player : players) {
                var started = player.waitFor("MAIN_GAME_STARTED", null).path("payload");
                assertFalse(started.path("practiceGame").asBoolean());
                assertEquals(main.path("lastResult"), started.path("lastResult"));
                assertEquals(main.path("usedQuestions"), started.path("usedQuestions"));
            }

            host.send("SELECT_QUESTION", "select", 0, Map.of("questionId", "C1Q1"));
            host.waitFor("COMMAND_RESULT", "select");
            var hidden = players.getFirst().snapshot("hidden");
            assertTrue(hidden.path("question").isNull());
            assertFalse(hidden.has("musicQuestionId"));
            var hostHidden = host.snapshot("host-hidden");
            assertTrue(hostHidden.path("question").isNull());
            assertEquals("C1Q1", hostHidden.path("musicQuestionId").asText());
            Client chatting = players.getFirst();
            chatting.send("CHAT", "hello", 0, Map.of("message", "함께 풀어요"));
            var chatReply = chatting.waitFor("CHAT_RESULT", "hello");
            assertTrue(chatReply.path("payload").path("accepted").asBoolean());
            assertEquals("함께 풀어요", players.get(1).waitFor("CHAT_MESSAGE", null).path("payload").path("message").asText());
            chatting.send("CHAT", "filtered-chat", 0, Map.of("message", "씨 발"));
            assertEquals("CONTENT_BLOCKED", chatting.waitFor("CHAT_RESULT", "filtered-chat").path("payload").path("code").asText());
            assertFalse(host.snapshot("filtered-chat-check").path("recentChats").toString().contains("씨 발"));
            String firstMessageId = chatReply.path("payload").path("messageId").asText();
            chatting.send("REACT", "react-hello", 0, Map.of("messageId", firstMessageId, "kind", "SKULL"));
            var reaction = chatting.waitFor("REACTION_UPDATED", "react-hello").path("payload");
            assertEquals(1, reaction.path("counts").path("SKULL").asInt());
            assertEquals("SKULL", reaction.path("mine").asText());
            var hostReaction = host.waitFor("REACTION_UPDATED", null).path("payload");
            assertEquals(1, hostReaction.path("counts").path("SKULL").asInt());
            assertTrue(hostReaction.path("mine").isNull());
            assertEquals(reaction, chatting.snapshot("react-restore").path("reactions").path(firstMessageId));
            chatting.send("REACT", "react-hello", 0, Map.of("messageId", firstMessageId, "kind", "SKULL"));
            assertEquals(reaction, chatting.waitFor("REACTION_UPDATED", "react-hello").path("payload"));
            chatting.send("CHAT", "hello", 0, Map.of("message", "다른 내용"));
            assertEquals(chatReply.path("payload"), chatting.waitFor("CHAT_RESULT", "hello").path("payload"));
            host.send("START_QUESTION", "start", 0, Map.of());
            host.waitFor("COMMAND_RESULT", "start");
            long countdownObserved = System.nanoTime();
            var countdown = players.getFirst().snapshot("countdown");
            assertEquals("COUNTDOWN", countdown.path("phase").asText());
            assertEquals("DISABLED", countdown.path("chatMode").asText());
            assertTrue(countdown.path("question").isNull());
            Client previousConnection = players.get(59);
            var lastIdentity = previousConnection.all.stream().filter(e -> e.path("type").asText().equals("JOINED"))
                    .findFirst().orElseThrow().path("payload");
            Client countdownReconnect = new Client(null);
            players.set(59, countdownReconnect);
            countdownReconnect.send("RECONNECT", "restore-countdown", 0, Map.of("playerId", lastIdentity.path("playerId").asText(), "token", lastIdentity.path("token").asText()));
            countdownReconnect.waitFor("RECONNECTED", "restore-countdown");
            var restoredCountdown = countdownReconnect.snapshot("countdown-restored");
            assertEquals("COUNTDOWN", restoredCountdown.path("phase").asText());
            assertEquals(countdown.path("countdown"), restoredCountdown.path("countdown"));
            chatting.send("CHAT", "disabled-chat", 0, Map.of("message", "금지"));
            assertEquals("CHAT_DISABLED", chatting.waitFor("CHAT_RESULT", "disabled-chat").path("payload").path("code").asText());
            chatting.send("SUBMIT_ANSWER", "early-answer", 1, Map.of("answer", "1"));
            assertEquals("QUESTION_NOT_OPEN", chatting.waitFor("ANSWER_RESULT", "early-answer").path("payload").path("code").asText());
            chatting.send("REVEAL_QUESTION", "forged-reveal", 0, Map.of());
            assertEquals("BAD_REQUEST", chatting.waitFor("ERROR", "forged-reveal").path("payload").path("code").asText());
            host.waitFor("QUESTION_STARTED", null);
            assertTrue(System.nanoTime() - countdownObserved >= 2_500_000_000L, "server countdown cannot be skipped");
            var open = players.getFirst().snapshot("open");
            long round = open.path("roundId").asLong();
            assertEquals(practiceRound + 1, round);
            assertFalse(open.path("question").has("acceptedAnswers"));
            assertEquals(open.path("question"), host.snapshot("host-open").path("question"));
            assertEquals("1번", open.path("question").path("prompt").asText());
            assertFalse(open.path("question").has("imageUrl"));
            assertEquals(404, request("/api/question-image/C1Q1", null).statusCode());
            assertFalse(open.has("players"));
            Client p = players.getFirst();
            p.send("SUBMIT_ANSWER", "filtered-answer", round, Map.of("answer", "f.u.c.k"));
            assertEquals("CONTENT_BLOCKED", p.waitFor("ANSWER_RESULT", "filtered-answer").path("payload").path("code").asText());
            assertFalse(host.snapshot("filtered-answer-check").path("recentChats").toString().contains("f.u.c.k"));
            p.send("SUBMIT_ANSWER", "long", round, Map.of("answer", "x".repeat(101)));
            assertEquals("BAD_REQUEST", p.waitFor("ERROR", "long").path("payload").path("code").asText());
            p.send("SUBMIT_ANSWER", "wrong", round, Map.of("answer", "wrong-private-answer"));
            var wrong = p.waitFor("ANSWER_RESULT", "wrong");
            assertEquals("WRONG_ANSWER", wrong.path("payload").path("code").asText());
            assertEquals(-1, wrong.path("payload").path("remainingAttempts").asInt());
            p.send("SUBMIT_ANSWER", "wrong", round, Map.of("answer", "1"));
            assertEquals(wrong.path("payload"), p.waitFor("ANSWER_RESULT", "wrong").path("payload"));
            var identity = p.all.stream().filter(e -> e.path("type").asText().equals("JOINED")).findFirst().orElseThrow().path("payload");
            try (Client restored = new Client(null)) {
                restored.send("RECONNECT", "bad-token", 0, Map.of("playerId", identity.path("playerId").asText(), "token", "fake"));
                assertEquals("INVALID_TOKEN", restored.waitFor("ERROR", "bad-token").path("payload").path("code").asText());
                restored.send("RECONNECT", "restore", 0, Map.of("playerId", identity.path("playerId").asText(), "token", identity.path("token").asText()));
                restored.waitFor("RECONNECTED", "restore");
                assertEquals(4001, p.closeCode.get(5, TimeUnit.SECONDS));
                var current = restored.snapshot("restored");
                assertEquals(-1, current.path("remainingAttempts").asInt());
                assertEquals(identity.path("playerId"), current.path("me").path("playerId"));
                assertEquals("OPEN", current.path("phase").asText());
                players.set(0, restored);
                Thread.sleep(110);
                simultaneousAnswers(players, round, "answer-", "1");
                var closed = host.snapshot("closed");
                assertEquals("CLOSED", closed.path("phase").asText());
                assertEquals("/api/question-image/C1Q1", closed.path("question").path("imageUrl").asText());
                assertEquals(200, request("/api/question-image/C1Q1", null).statusCode());
                var winnersOnBoard = closed.path("questionWinners");
                assertEquals(2, winnersOnBoard.size());
                assertEquals("PQ1", winnersOnBoard.get(0).path("questionId").asText());
                assertEquals(practiceWinner, winnersOnBoard.get(0).path("playerId").asText());
                assertEquals("C1Q1", winnersOnBoard.get(1).path("questionId").asText());
                assertFalse(winnersOnBoard.get(1).path("nickname").asText().isBlank());
                assertEquals(closed.path("lastResult").path("winnerPlayerId"), winnersOnBoard.get(1).path("playerId"));
                assertEquals(closed.path("lastResult").path("winnerTeamId"), winnersOnBoard.get(1).path("teamId"));
                var winnerHistory = closed.path("winnerHistory");
                assertEquals(round, winnerHistory.path("roundId").asLong());
                assertEquals(closed.path("lastResult").path("winnerPlayerId"), winnerHistory.path("playerId"));
                var winningMessage = winnerHistory.path("messages").get(winnerHistory.path("messages").size() - 1);
                assertEquals(winnerHistory.path("correctMessageId"), winningMessage.path("messageId"));
                assertEquals("1", winningMessage.path("message").asText());
                for (var message : winnerHistory.path("messages")) assertEquals(winnerHistory.path("playerId"), message.path("playerId"));
                int sum = 0;
                for (var team : closed.path("scoreboard")) sum += team.path("score").asInt();
                assertEquals(100, sum);
                var individual = closed.path("individualScoreboard");
                assertEquals(60, individual.size());
                assertEquals(100, individual.get(0).path("score").asInt());
                assertEquals(closed.path("lastResult").path("winnerPlayerId"), individual.get(0).path("playerId"));
                assertEquals(individual, restored.snapshot("individual-restored").path("individualScoreboard"));
                for (Client player : players) {
                    var history = player.snapshot("public-history").path("recentChats");
                    assertEquals(1, player.all.stream().filter(event -> event.path("type").asText().equals("ROUND_WINNER_HISTORY") && event.path("payload").path("roundId").asLong() == round).count());
                    assertTrue(player.all.stream().anyMatch(event -> event.path("type").asText().equals("ROUND_WINNER_HISTORY") && event.path("payload").equals(winnerHistory)));
                    long originals = java.util.stream.StreamSupport.stream(history.spliterator(), false)
                            .filter(message -> message.path("message").asText().equals("wrong-private-answer")).count();
                    assertEquals(1, originals, "duplicate answer request has one public message");
                    for (var message : history) {
                        assertTrue(message.has("nickname"));
                        assertFalse(message.has("code"));
                        assertFalse(message.has("status"));
                    }
                }
                assertTrue(host.snapshot("host-public-history").path("recentChats").toString().contains("wrong-private-answer"));
                String winnerId = winnerHistory.path("playerId").asText();
                Client winnerClient = players.stream().filter(client -> client.all.stream().anyMatch(event ->
                        (event.path("type").asText().equals("JOINED") || event.path("type").asText().equals("RECONNECTED"))
                                && winnerId.equals(event.path("payload").path("playerId").asText()))).findFirst().orElseThrow();
                winnerClient.send("CHAT", "winner-live-chat", 0, Map.of("message", "❤️ 정답 소감"));
                assertEquals("CHAT_ACCEPTED", winnerClient.waitFor("CHAT_RESULT", "winner-live-chat").path("payload").path("code").asText());
                var winnerLive = host.waitFor("CHAT_MESSAGE", null, event -> event.path("payload").path("message").asText().equals("❤️ 정답 소감")).path("payload");
                assertEquals(winnerId, winnerLive.path("playerId").asText());
                var refreshedWinner = host.snapshot("winner-live-restore").path("winnerHistory");
                assertEquals(winnerHistory.path("correctMessageId"), refreshedWinner.path("correctMessageId"));
                assertEquals(winnerLive, refreshedWinner.path("messages").get(refreshedWinner.path("messages").size() - 1));
                String historyPlayerId = identity.path("playerId").asText();
                host.send("GET_CHAT_HISTORY", "host-player-history", 0, Map.of("playerId", historyPlayerId));
                var individualHistory = host.waitFor("CHAT_HISTORY", "host-player-history").path("payload");
                assertEquals(historyPlayerId, individualHistory.path("playerId").asText());
                assertTrue(individualHistory.path("messages").toString().contains("wrong-private-answer"));
                for (var message : individualHistory.path("messages")) {
                    assertEquals(historyPlayerId, message.path("playerId").asText());
                    assertTrue(message.path("serverTime").asLong() > 0);
                }
                restored.send("GET_CHAT_HISTORY", "player-history", 0, Map.of("playerId", historyPlayerId));
                assertEquals(individualHistory, restored.waitFor("CHAT_HISTORY", "player-history").path("payload"));
                try (Client guest = new Client(null)) {
                    guest.send("GET_CHAT_HISTORY", "guest-history", 0, Map.of("playerId", historyPlayerId));
                    assertEquals("UNAUTHORIZED", guest.waitFor("ERROR", "guest-history").path("payload").path("code").asText());
                }
                restored.send("SHOW_CHAT_HISTORY", "unauthorized-share", 0, Map.of("playerId", historyPlayerId));
                assertEquals("UNAUTHORIZED", restored.waitFor("ERROR", "unauthorized-share").path("payload").path("code").asText());
                host.send("SHOW_CHAT_HISTORY", "share", 0, Map.of("playerId", historyPlayerId));
                var shared = host.waitFor("SHARED_CHAT_HISTORY", "share").path("payload");
                assertEquals(historyPlayerId, shared.path("playerId").asText());
                assertEquals(individualHistory.path("messages"), shared.path("messages"));
                for (Client participant : players) assertEquals(shared, participant.waitFor("SHARED_CHAT_HISTORY", null, event -> event.path("payload").has("playerId")).path("payload"));
                try (Client late = new Client(null)) {
                    late.snapshot("late-shared");
                    assertEquals(shared, late.waitFor("SHARED_CHAT_HISTORY", null).path("payload"));
                }
                host.send("HIDE_CHAT_HISTORY", "hide-share", 0, Map.of());
                assertTrue(host.waitFor("SHARED_CHAT_HISTORY", "hide-share").path("payload").isEmpty());
                host.send("SHOW_CHAT_HISTORY", "share-again", 0, Map.of("playerId", historyPlayerId));
                host.waitFor("SHARED_CHAT_HISTORY", "share-again");
                host.send("SELECT_QUESTION", "next", 0, Map.of("questionId", "C1Q2"));
                host.waitFor("COMMAND_RESULT", "next");
                host.send("START_QUESTION", "next-start", 0, Map.of());
                host.waitFor("COMMAND_RESULT", "next-start");
                host.waitFor("QUESTION_STARTED", null);
                host.snapshot("share-cleared-state");
                assertTrue(host.waitFor("SHARED_CHAT_HISTORY", null, event -> event.path("payload").isEmpty()).path("payload").isEmpty());
                restored.send("SUBMIT_ANSWER", "past", round, Map.of("answer", "1"));
                assertEquals("ROUND_MISMATCH", restored.waitFor("ERROR", "past").path("payload").path("code").asText());
                var nextState = host.snapshot("next-state");
                long nextRound = nextState.path("roundId").asLong();
                assertEquals("/api/question-image/C1Q2", nextState.path("question").path("imageUrl").asText());
                assertEquals(200, request("/api/question-image/C1Q2", null).statusCode());
                assertTrue(nextState.path("question").path("hasAdditionalImage").asBoolean());
                assertFalse(nextState.path("question").has("additionalImageUrl"));
                assertEquals(404, request("/api/question-hint/C1Q2", null).statusCode());
                host.send("REVEAL_IMAGE_HINT", "reveal-hint", nextRound, Map.of());
                assertEquals("IMAGE_HINT_REVEALED", host.waitFor("COMMAND_RESULT", "reveal-hint").path("payload").path("code").asText());
                assertEquals("/api/question-hint/C1Q2", restored.snapshot("hint-revealed").path("question").path("additionalImageUrl").asText());
                assertEquals(200, request("/api/question-hint/C1Q2", null).statusCode());
                host.send("END_ROUND", "end", nextRound, Map.of());
                host.waitFor("COMMAND_RESULT", "end");
                assertEquals(0, host.snapshot("manual").path("lastResult").path("points").asInt());
                host.send("SELECT_QUESTION", "unopened", 0, Map.of("questionId", "C1Q3"));
                host.waitFor("COMMAND_RESULT", "unopened");
                host.send("FINISH_GAME", "finish", 0, Map.of());
                host.waitFor("COMMAND_RESULT", "finish");
                assertTrue(restored.snapshot("finished-hidden").path("question").isNull());
                host.send("CONFIRM_RESULTS", "confirm-final", 0, Map.of());
                host.waitFor("COMMAND_RESULT", "confirm-final");
                var confirmed = host.waitFor("RESULTS_CONFIRMED", null).path("payload").path("finalResults");
                assertFalse(confirmed.path("confirmationId").asText().isBlank());
                assertFalse(confirmed.path("individualPodium").isEmpty());
                for (Client player : players) assertEquals(confirmed, player.waitFor("RESULTS_CONFIRMED", null).path("payload").path("finalResults"));
                assertEquals(confirmed, restored.snapshot("final-restored").path("finalResults"));
                try (Client late = new Client(null)) {
                    assertEquals(confirmed, late.snapshot("late-final").path("finalResults"));
                }
                host.send("START_BONUS_GAME", "bonus-start", 0, Map.of());
                host.waitFor("COMMAND_RESULT", "bonus-start");
                var bonusState = host.snapshot("bonus-board");
                assertTrue(bonusState.path("bonusGame").asBoolean());
                assertEquals("LOBBY", bonusState.path("phase").asText());
                assertEquals(confirmed, bonusState.path("finalResults"));
                assertEquals(404, request("/api/question-image/BQ1/0", null).statusCode());
                for (Client player : players) assertTrue(player.snapshot("bonus-board-player").path("bonusGame").asBoolean());
                host.send("SELECT_QUESTION", "bonus-select", 0, Map.of("questionId", "BQ1"));
                host.waitFor("COMMAND_RESULT", "bonus-select");
                host.send("START_QUESTION", "bonus-question-start", 0, Map.of());
                host.waitFor("COMMAND_RESULT", "bonus-question-start");
                host.waitFor("QUESTION_STARTED", null);
                var bonusOpen = host.snapshot("bonus-open");
                assertEquals("BQ1", bonusOpen.path("question").path("id").asText());
                assertFalse(bonusOpen.path("question").has("acceptedAnswers"));
                var gallery = bonusOpen.path("question").path("imageUrls");
                assertEquals(5, gallery.size());
                assertEquals(gallery, restored.snapshot("bonus-gallery").path("question").path("imageUrls"));
                for (int i = 0; i < 5; i++) {
                    String url = "/api/question-image/BQ1/" + i;
                    assertEquals(url, gallery.get(i).asText());
                    var photo = http.send(HttpRequest.newBuilder(URI.create(base() + url)).GET().build(), HttpResponse.BodyHandlers.ofByteArray());
                    assertEquals(200, photo.statusCode());
                    assertEquals("image/png", photo.headers().firstValue("Content-Type").orElseThrow());
                    assertTrue(photo.body().length > 0);
                }
                assertEquals(404, request("/api/question-image/BQ1/5", null).statusCode());
                restored.send("SUBMIT_ANSWER", "bonus-answer", bonusOpen.path("roundId").asLong(), Map.of("answer", "한기철정유진 성민주김도훈 정예진"));
                assertEquals("CORRECT_ANSWER", restored.waitFor("ANSWER_RESULT", "bonus-answer").path("payload").path("code").asText());
                var bonusClosed = host.snapshot("bonus-closed");
                assertEquals(gallery, bonusClosed.path("question").path("imageUrls"));
                assertEquals(confirmed, bonusClosed.path("finalResults"));
                assertEquals(bonusState.path("scoreboard"), bonusClosed.path("scoreboard"));
                assertEquals(bonusState.path("individualScoreboard"), bonusClosed.path("individualScoreboard"));
                try (Client replacement = new Client(cookie)) {
                    replacement.send("HOST_AUTH", "replace", 0, Map.of());
                    replacement.waitFor("HOST_AUTHENTICATED", "replace");
                    host.send("FINISH_GAME", "old-host", 0, Map.of());
                    assertEquals("UNAUTHORIZED", host.waitFor("ERROR", "old-host").path("payload").path("code").asText());
                }
            }
        } finally { players.forEach(Client::close); }
    }
}

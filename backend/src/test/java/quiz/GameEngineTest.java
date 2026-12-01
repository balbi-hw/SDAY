package quiz;

import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicBoolean;

import static quiz.GameCommand.Type.*;
import static quiz.GameState.*;

/** Executable regression suite, using real threads and a controllable monotonic clock. */
public final class GameEngineTest {
    private static QuestionCatalog catalog;
    private static int checks;
    private static long request;
    private static final Map<GameEngine, AtomicLong> clocks = new IdentityHashMap<>();
    private static GameEngine testEngine() { return testEngine(new AtomicLong()); }
    private static GameEngine testEngine(AtomicLong clock) {
        var engine = new GameEngine(catalog, clock::get);
        clocks.put(engine, clock);
        return engine;
    }
    private static void reveal(GameEngine engine) throws Exception {
        clocks.get(engine).addAndGet(GameEngine.COUNTDOWN_NANOS);
        code(send(engine, GameCommand.reveal(engine.snapshot().countdown().countdownId())), Code.QUESTION_STARTED);
    }

    private static String id() { return "request-" + ++request; }
    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
        checks++;
    }
    private static Result await(Future<Result> future) throws Exception {
        return future.get(5, TimeUnit.SECONDS);
    }
    private static Result send(GameEngine engine, GameCommand command) throws Exception {
        return await(engine.submit(command));
    }
    private static void code(Result result, Code expected) {
        check(result.code() == expected, "Expected " + expected + " but got " + result);
    }
    private static void register(GameEngine engine, String player, String team) throws Exception {
        code(send(engine, GameCommand.register(id(), player, player, team)), Code.PLAYER_REGISTERED);
    }
    private static long open(GameEngine engine, String question) throws Exception {
        code(send(engine, GameCommand.select(id(), question)), Code.QUESTION_SELECTED);
        code(send(engine, GameCommand.host(START_QUESTION, id(), 0)), Code.QUESTION_COUNTDOWN);
        reveal(engine);
        return engine.snapshot().roundId();
    }
    private static int score(GameEngine engine, String team) {
        return engine.snapshot().scoreboard().stream().filter(row -> row.teamId().equals(team)).findFirst().orElseThrow().score();
    }
    private static int individualScore(GameEngine engine, String playerId) {
        return engine.snapshot().individualScoreboard().stream().filter(row -> row.playerId().equals(playerId)).findFirst().orElseThrow().score();
    }

    private static void reactionsAndFloodGuard() {
        var guard = new ChatFloodGuard();
        for (int i = 0; i < 10; i++) check(guard.admit("p", "msg-" + i, i * 100_000_000L) == 0, "first 10 admitted");
        check(guard.admit("p", "msg-1", 1_000_000_000L) == 0, "duplicate does not count");
        check(guard.admit("p", "flood", 1_000_000_000L) == 20_000, "11th input blocks for 20s");
        check(guard.admit("other", "msg", 1_000_000_000L) == 0, "penalty belongs to a single player");
        check(guard.admit("p", "still-blocked", 20_900_000_000L) == 100, "blocked until deadline");
        check(guard.admit("p", "resume", 21_000_000_000L) == 0, "automatically resumes after 20s");
        for (int i = 0; i < 10; i++) check(guard.admit("slow", "s-" + i, i * 400_000_000L) == 0, "rolling window expires older input");
        var reactions = new ChatReactions();
        reactions.register("m");
        check(reactions.toggle("p", "no-message", ChatReactions.Kind.UP, "r0", 0) == ChatReactions.Result.UNKNOWN_MESSAGE, "unknown message cannot react");
        check(reactions.toggle("p", "m", ChatReactions.Kind.UP, "r1", 0) == ChatReactions.Result.UPDATED, "react");
        check(reactions.toggle("p", "m", ChatReactions.Kind.UP, "r1", 1) == ChatReactions.Result.DUPLICATE, "retry does not toggle");
        check(reactions.toggle("p", "m", ChatReactions.Kind.SKULL, "r2", 1) == ChatReactions.Result.RATE_LIMITED, "reaction interval");
        reactions.toggle("p2", "m", ChatReactions.Kind.UP, "r2", 0);
        check(reactions.summary("m", "p").counts().get(ChatReactions.Kind.UP) == 2, "aggregated counts");
        reactions.toggle("p", "m", ChatReactions.Kind.SKULL, "r3", 100_000_000L);
        check(reactions.summary("m", "p").mine() == ChatReactions.Kind.SKULL, "switch one reaction");
        check(reactions.summary("m", "p2").counts().get(ChatReactions.Kind.UP) == 1, "switch removes former count");
        reactions.toggle("p", "m", ChatReactions.Kind.SKULL, "r4", 200_000_000L);
        check(reactions.summary("m", "p").mine() == null, "same reaction cancels");
        check(reactions.snapshot("p2").get("m").mine() == ChatReactions.Kind.UP, "snapshot restores own reaction");
    }

    private static void transitionsAndValidation() throws Exception {
        try (var engine = testEngine()) {
            check(engine.snapshot().phase() == Phase.LOBBY, "initial phase");
            check(engine.snapshot().scoreboard().size() == 10, "all teams visible");
            check(engine.snapshot().scoreboard().stream().map(Standing::teamName).toList().equals(List.of("A301", "A302", "A303", "A305", "A306", "A307", "A308", "F103", "F104", "팀 없는 사람")), "room team names");
            check(engine.snapshot().scoreboard().stream().allMatch(row -> row.rank() == 1 && row.score() == 0), "initial tied rank");
            code(send(engine, null), Code.BAD_REQUEST);
            code(send(engine, GameCommand.select(id(), null)), Code.BAD_REQUEST);
            code(send(engine, GameCommand.select(id(), "missing")), Code.QUESTION_NOT_FOUND);
            code(send(engine, GameCommand.host(START_QUESTION, id(), 0)), Code.INVALID_STATE);
            code(send(engine, GameCommand.register(id(), "p", " ", "T1")), Code.BAD_REQUEST);
            code(send(engine, GameCommand.register(id(), "p", "p", "T11")), Code.INVALID_TEAM);
            register(engine, "p", "T1");
            code(send(engine, GameCommand.register(id(), "p", "other", "T2")), Code.PLAYER_EXISTS);
            code(send(engine, GameCommand.register(id(), "other", "p", "T2")), Code.NICKNAME_TAKEN);
            code(send(engine, GameCommand.select(id(), "C1Q1")), Code.QUESTION_SELECTED);
            code(send(engine, GameCommand.select(id(), "C1Q2")), Code.QUESTION_SELECTED);
            check(engine.snapshot().usedQuestions().isEmpty(), "preview is not used");
            code(send(engine, GameCommand.host(START_QUESTION, id(), 0)), Code.QUESTION_COUNTDOWN);
        reveal(engine);
            long round = engine.snapshot().roundId();
            long version = engine.snapshot().version();
            code(send(engine, GameCommand.host(START_QUESTION, id(), 0)), Code.INVALID_STATE);
            code(send(engine, GameCommand.select(id(), "C2Q1")), Code.INVALID_STATE);
            code(send(engine, GameCommand.host(FINISH_GAME, id(), 0)), Code.INVALID_STATE);
            code(send(engine, GameCommand.answer(id(), "unknown", round, "2")), Code.PLAYER_NOT_FOUND);
            code(send(engine, GameCommand.answer(id(), "p", round + 1, "2")), Code.ROUND_MISMATCH);
            code(send(engine, GameCommand.answer(id(), "p", round, " ")), Code.BAD_REQUEST);
            code(send(engine, GameCommand.answer(id(), "p", round, "x".repeat(101))), Code.BAD_REQUEST);
            check(engine.snapshot().version() == version, "rejections must not mutate version");
            check(engine.snapshot().attempts().isEmpty(), "rejections must not consume attempts");
            code(send(engine, GameCommand.host(END_ROUND, id(), round + 1)), Code.ROUND_MISMATCH);
            code(send(engine, GameCommand.host(END_ROUND, id(), round)), Code.ROUND_ENDED);
            check(engine.snapshot().rounds().getFirst().winnerPlayerId() == null, "manual no winner");
            code(send(engine, GameCommand.answer(id(), "p", round, "2")), Code.ROUND_CLOSED);
            code(send(engine, GameCommand.select(id(), "C1Q2")), Code.QUESTION_USED);
            code(send(engine, GameCommand.select(id(), "C1Q1")), Code.QUESTION_SELECTED);
            code(send(engine, GameCommand.host(FINISH_GAME, id(), 0)), Code.GAME_FINISHED);
            check(!engine.snapshot().usedQuestions().contains("C1Q1"), "finish does not consume preview");
            code(send(engine, GameCommand.select(id(), "C2Q1")), Code.INVALID_STATE);
            try { engine.snapshot().players().clear(); throw new AssertionError("mutable snapshot"); }
            catch (UnsupportedOperationException expected) { checks++; }
        }
    }

    private static void timingAndIdempotency() throws Exception {
        AtomicLong clock = new AtomicLong(-500_000_000L); // nanoTime may be negative.
        try (var engine = testEngine(clock)) {
            register(engine, "p", "T1");
            register(engine, "teammate", "T1");
            long round = open(engine, "C1Q1");
            String firstId = id();
            Result first = send(engine, GameCommand.answer(firstId, "p", round, "01"));
            code(first, Code.WRONG_ANSWER);
            check(first.remainingAttempts() == GameEngine.UNLIMITED_ATTEMPTS && score(engine, "T1") == 0, "no wrong-answer penalty");
            code(send(engine, GameCommand.answer(id(), "teammate", round, "1番")), Code.WRONG_ANSWER);
            clock.addAndGet(99_000_000L);
            String rejectedId = id();
            Result rejected = send(engine, GameCommand.answer(rejectedId, "p", round, "1"));
            code(rejected, Code.RATE_LIMITED);
            check(rejected.remainingAttempts() == GameEngine.UNLIMITED_ATTEMPTS, "rate rejection keeps unlimited attempts");
            clock.addAndGet(1_000_000L);
            check(send(engine, GameCommand.answer(firstId, "p", round, "1")).equals(first), "replay original even with changed payload");
            check(send(engine, GameCommand.answer(rejectedId, "p", round, "1")).equals(rejected), "rejected request replay");
            code(send(engine, GameCommand.answer(id(), "p", round, "1번")), Code.WRONG_ANSWER);
            check(engine.snapshot().attempts().get("p").count() == 2, "100ms boundary allowed");
            clock.addAndGet(100_000_000L);
            String winningId = id();
            Result winner = send(engine, GameCommand.answer(winningId, "p", round, " 1 "));
            code(winner, Code.CORRECT_ANSWER);
            check(winner.remainingAttempts() == GameEngine.UNLIMITED_ATTEMPTS && winner.scoreDelta() == 100, "third attempt win");
            check(score(engine, "T1") == 100 && engine.snapshot().phase() == Phase.CLOSED, "atomic score and close");
            check(send(engine, GameCommand.answer(winningId, "p", round, "1")).equals(winner), "winning replay after close");
            code(send(engine, GameCommand.answer(id(), "teammate", round, "1")), Code.ROUND_CLOSED);
            long next = open(engine, "C1Q2");
            check(send(engine, GameCommand.answer(winningId, "p", round, "1")).equals(winner), "winning replay in later round");
            check(engine.snapshot().phase() == Phase.OPEN && engine.snapshot().attempts().isEmpty(), "replay does not affect next round");
            code(send(engine, GameCommand.answer(id(), "p", round, "1")), Code.ROUND_MISMATCH);
            for (int i = 0; i < 5; i++) {
                clock.addAndGet(100_000_000L);
                code(send(engine, GameCommand.answer(id(), "p", next, "wrong")), Code.WRONG_ANSWER);
            }
            clock.addAndGet(100_000_000L);
            check(score(engine, "T1") == 100, "five wrong answers preserve team score");
            code(send(engine, GameCommand.answer(id(), "p", next, "2")), Code.CORRECT_ANSWER);
            check(score(engine, "T1") == 300, "sixth attempt can win");
            check(individualScore(engine, "p") == 300 && individualScore(engine, "teammate") == 0, "only winner receives personal points; retries do not duplicate");
        }
    }

    private static void concurrentAnswers() throws Exception {
        try (var engine = testEngine(); var pool = Executors.newFixedThreadPool(60)) {
            for (int i = 0; i < 60; i++) register(engine, "p" + i, "T" + (i % 10 + 1));
            var questions = new ArrayList<>(catalog.questions());
            Collections.shuffle(questions, new Random(42));
            for (var question : questions) {
                long round = open(engine, question.id());
                var ready = new CountDownLatch(60);
                var start = new CountDownLatch(1);
                List<Future<Result>> futures = new ArrayList<>();
                for (int i = 0; i < 60; i++) {
                    String player = "p" + i;
                    String requestId = id();
                    futures.add(pool.submit(() -> {
                        ready.countDown();
                        if (!start.await(5, TimeUnit.SECONDS)) throw new AssertionError("start timeout");
                        return send(engine, GameCommand.answer(requestId, player, round, String.valueOf(question.number())));
                    }));
                }
                check(ready.await(5, TimeUnit.SECONDS), "all 60 clients ready");
                start.countDown();
                List<Result> results = new ArrayList<>();
                for (var future : futures) results.add(await(future));
                check(results.stream().filter(r -> r.code() == Code.CORRECT_ANSWER).count() == 1, "exactly one winner");
                check(results.stream().allMatch(r -> r.code() == Code.CORRECT_ANSWER || r.code() == Code.ROUND_CLOSED), "no busy or other error");
                Result winner = results.stream().filter(r -> r.code() == Code.CORRECT_ANSWER).findFirst().orElseThrow();
                check(winner.sequence() == results.stream().mapToLong(Result::sequence).min().orElseThrow(), "first admitted wins");
                var recorded = engine.snapshot().rounds().getLast();
                check(recorded.points() == question.points(), "one payout");
                check(recorded.winnerTeamId().equals(engine.snapshot().players().get(recorded.winnerPlayerId()).teamId()), "server-owned team");
                check(engine.snapshot().individualScoreboard().stream().mapToInt(IndividualStanding::score).sum() == engine.snapshot().scoreboard().stream().mapToInt(Standing::score).sum(), "individual and team sums match after every concurrent round");
            }
            check(engine.snapshot().rounds().size() == 25 && engine.snapshot().usedQuestions().size() == 25, "25 questions completed");
            check(engine.snapshot().scoreboard().stream().mapToInt(Standing::score).sum() == 7500, "score sum equals payouts");
            check(engine.metrics().busyRejected() == 0, "no saturation in normal play");
            code(send(engine, GameCommand.host(FINISH_GAME, id(), 0)), Code.GAME_FINISHED);
        }
    }

    private static void rankingsAndManualRace() throws Exception {
        try (var engine = testEngine(); var pool = Executors.newFixedThreadPool(2)) {
            register(engine, "p1", "T1");
            register(engine, "p2", "T2");
            register(engine, "p3", "T1");
            long round = open(engine, "C1Q1");
            code(send(engine, GameCommand.answer(id(), "p1", round, "1")), Code.CORRECT_ANSWER);
            round = open(engine, "C2Q1");
            code(send(engine, GameCommand.answer(id(), "p2", round, "1")), Code.CORRECT_ANSWER);
            var standings = engine.snapshot().scoreboard();
            check(standings.get(0).rank() == 1 && standings.get(1).rank() == 1 && standings.get(2).rank() == 3, "competition ranks 1,1,3");
            check(standings.get(0).teamId().equals("T1") && standings.get(1).teamId().equals("T2"), "stable team tie order");
            var individuals = engine.snapshot().individualScoreboard();
            check(individuals.size() == 3 && individuals.get(0).rank() == 1 && individuals.get(1).rank() == 1 && individuals.get(2).rank() == 3, "individual competition ranks 1,1,3 including zero-score player");
            check(individuals.get(0).playerId().equals("p1") && individuals.get(2).playerId().equals("p3"), "individual ranking independent of team score");
            for (int number = 2; number <= 5; number++) {
                for (int category = 1; category <= 5; category++) {
                    long current = open(engine, "C" + category + "Q" + number);
                    var gate = new CountDownLatch(1);
                    String answerId = id(), endId = id();
                    String answer = String.valueOf(number);
                    Future<Result> first = pool.submit(() -> { gate.await(); return send(engine, GameCommand.answer(answerId, "p1", current, answer)); });
                    Future<Result> second = pool.submit(() -> { gate.await(); return send(engine, GameCommand.host(END_ROUND, endId, current)); });
                    gate.countDown();
                    Result submission = await(first), ending = await(second);
                    if (submission.sequence() < ending.sequence()) {
                        code(submission, Code.CORRECT_ANSWER);
                        code(ending, Code.INVALID_STATE);
                    } else {
                        code(ending, Code.ROUND_ENDED);
                        code(submission, Code.ROUND_CLOSED);
                    }
                    check(engine.snapshot().rounds().getLast().roundId() == current, "one result per race");
                }
            }
        }
    }

    private static void saturationAndShutdown() throws Exception {
        var gate = new CountDownLatch(1);
        var engine = new GameEngine(catalog, System::nanoTime, () -> {
            try { gate.await(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        });
        List<Future<Result>> pending = new ArrayList<>();
        try {
            for (int i = 0; i < GameEngine.QUEUE_CAPACITY; i++) {
                pending.add(engine.submit(GameCommand.register(id(), "p" + i, "p" + i, "T1")));
            }
            Result busy = send(engine, GameCommand.select(id(), "C1Q1"));
            code(busy, Code.SERVER_BUSY);
            check(busy.sequence() == 0 && engine.snapshot().version() == 0, "busy is not admitted");
            check(engine.metrics().queueDepth() == 1024 && engine.metrics().busyRejected() == 1, "bounded queue metrics");
            gate.countDown();
            long last = 0;
            for (var future : pending) {
                Result result = await(future);
                code(result, Code.PLAYER_REGISTERED);
                check(result.sequence() == ++last, "fifo sequence");
            }
            check(engine.metrics().processed() == 1024 && engine.metrics().maxWaitNanos() >= 0, "processing metrics");
        } finally { gate.countDown(); engine.close(); }
        code(send(engine, GameCommand.select(id(), "C1Q1")), Code.ENGINE_STOPPED);
        engine.close();

        var blocked = new CountDownLatch(1);
        var stopping = new GameEngine(catalog, System::nanoTime, () -> {
            try { blocked.await(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        });
        List<Future<Result>> unresolved = new ArrayList<>();
        for (int i = 0; i < 100; i++) unresolved.add(stopping.submit(GameCommand.select(id(), "C1Q1")));
        stopping.close();
        for (var future : unresolved) code(await(future), Code.ENGINE_STOPPED);
        check(stopping.metrics().queueDepth() == 0, "shutdown drains pending replies");
    }

    private static void delayedProcessingUsesReceiveTime() throws Exception {
        var clock = new AtomicLong(0);
        var pause = new AtomicBoolean(false);
        var entered = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        try (var engine = new GameEngine(catalog, () -> {
            if (Thread.currentThread().getName().equals("quiz-game-engine") && pause.get()) {
                entered.countDown();
                try { release.await(); }
                catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            }
            return clock.get();
        })) {
            clocks.put(engine, clock);
            register(engine, "p", "T1");
            long round = open(engine, "C1Q1");
            clock.set(0);
            pause.set(true);
            Future<Result> first = engine.submit(GameCommand.answer(id(), "p", round, "wrong"));
            check(entered.await(5, TimeUnit.SECONDS), "worker paused after receiving first command");
            clock.set(99_000_000L);
            Future<Result> second = engine.submit(GameCommand.answer(id(), "p", round, "wrong"));
            clock.set(100_000_000L);
            Future<Result> third = engine.submit(GameCommand.answer(id(), "p", round, "1"));
            // All three are processed at the same later instant, but admission times differ.
            clock.set(1_000_000_000L);
            release.countDown();
            code(await(first), Code.WRONG_ANSWER);
            code(await(second), Code.RATE_LIMITED);
            code(await(third), Code.CORRECT_ANSWER);
            check(engine.snapshot().attempts().get("p").count() == 2, "processing delay does not change interval");
            check(engine.metrics().maxWaitNanos() >= 900_000_000L, "waiting time observed");
        } finally { release.countDown(); }
    }

    private static void normalRetriesAndConcurrentShutdown() throws Exception {
        AtomicLong clock = new AtomicLong(0);
        try (var engine = testEngine(clock); var pool = Executors.newFixedThreadPool(60)) {
            for (int i = 0; i < 60; i++) register(engine, "p" + i, "T" + (i % 10 + 1));
            long round = open(engine, "C1Q1");
            for (int attempt = 0; attempt < 3; attempt++) {
                clock.set(attempt * GameEngine.SUBMISSION_INTERVAL_NANOS);
                var gate = new CountDownLatch(1);
                List<Future<Result>> futures = new ArrayList<>();
                for (int i = 0; i < 60; i++) {
                    String player = "p" + i, requestId = id();
                    futures.add(pool.submit(() -> {
                        gate.await();
                        return send(engine, GameCommand.answer(requestId, player, round, "wrong"));
                    }));
                }
                gate.countDown();
                for (var future : futures) code(await(future), Code.WRONG_ANSWER);
            }
            check(engine.metrics().busyRejected() == 0, "180 normal submissions without saturation");
            check(engine.snapshot().attempts().values().stream().allMatch(a -> a.count() == 3), "60 players independently get three attempts");
            check(engine.snapshot().scoreboard().stream().allMatch(team -> team.score() == 0), "180 wrong answers do not change scores");
        }

        var engine = testEngine();
        try (var pool = Executors.newFixedThreadPool(8)) {
            var gate = new CountDownLatch(1);
            List<Future<Result>> replies = new ArrayList<>();
            for (int i = 0; i < 60; i++) {
                String requestId = id();
                replies.add(pool.submit(() -> {
                    gate.await();
                    return send(engine, GameCommand.select(requestId, "C1Q1"));
                }));
            }
            gate.countDown();
            engine.close();
            for (var reply : replies) {
                Code value = await(reply).code();
                check(value == Code.QUESTION_SELECTED || value == Code.ENGINE_STOPPED, "shutdown race resolves every reply");
            }
        } finally { engine.close(); }
    }

    public static void main(String[] args) throws Exception {
        catalog = QuestionCatalog.load(Path.of("backend/src/test/resources/questions-fixture.json"));
        transitionsAndValidation();
        timingAndIdempotency();
        concurrentAnswers();
        rankingsAndManualRace();
        saturationAndShutdown();
        delayedProcessingUsesReceiveTime();
        normalRetriesAndConcurrentShutdown();
        countdownAndChat();
        contentModeration();
        reactionsAndFloodGuard();
        confirmedResults();
        practiceRound();
        System.out.println("PASS: GameEngine " + checks + " checks, 25 rounds x 60 simultaneous answers");
    }

    private static void practiceRound() throws Exception {
        var production = QuestionCatalog.load(Path.of("outputs/questions.json"));
        var clock = new AtomicLong();
        try (var engine = new GameEngine(production, clock::get)) {
            clocks.put(engine, clock);
            check(engine.snapshot().practiceGame(), "practice board is active on startup");
            var practice = production.practiceQuestion().orElseThrow();
            check(!engine.snapshot().canRevealQuestionImage(practice), "practice image hidden in lobby");
            register(engine, "practice-winner", "T1");
            register(engine, "other", "T2");
            code(send(engine, GameCommand.select(id(), "C1Q1")), Code.QUESTION_NOT_FOUND);
            code(send(engine, GameCommand.host(START_MAIN_GAME, id(), 0)), Code.INVALID_STATE);
            code(send(engine, GameCommand.host(CONFIRM_RESULTS, id(), 0)), Code.INVALID_STATE);
            long round = open(engine, "PQ1");
            check(!engine.snapshot().canRevealQuestionImage(practice), "practice image hidden while accepting answers");
            code(send(engine, GameCommand.host(START_MAIN_GAME, id(), 0)), Code.INVALID_STATE);
            code(send(engine, GameCommand.answer(id(), "other", round, "wrong")), Code.WRONG_ANSWER);
            check(!engine.snapshot().canRevealQuestionImage(practice), "incorrect answer does not reveal image");
            var answer = send(engine, GameCommand.answer(id(), "practice-winner", round, "BAD"));
            code(answer, Code.CORRECT_ANSWER);
            check(engine.snapshot().canRevealQuestionImage(practice), "correct practice answer reveals image");
            code(send(engine, GameCommand.answer(id(), "other", round, "BAD")), Code.ROUND_CLOSED);
            check(answer.scoreDelta() == 0 && score(engine,"T1") == 0 && individualScore(engine,"practice-winner") == 0, "practice does not score");
            code(send(engine, GameCommand.host(START_MAIN_GAME, id(), 0)), Code.MAIN_GAME_STARTED);
            check(!engine.snapshot().practiceGame() && engine.snapshot().phase() == Phase.LOBBY && engine.snapshot().selectedQuestion() == null, "main board opens");
            check(engine.snapshot().rounds().getLast().winnerPlayerId().equals("practice-winner"), "practice winner retained for first pick");
            check(engine.snapshot().usedQuestions().stream().noneMatch(q -> q.startsWith("C")), "all 25 main questions remain");
            code(send(engine, GameCommand.select(id(), "PQ1")), Code.QUESTION_NOT_FOUND);
            code(send(engine, GameCommand.host(START_MAIN_GAME, id(), 0)), Code.INVALID_STATE);
            long mainRound = open(engine, "C1Q1");
            var first = production.find("C1Q1").orElseThrow();
            check(!engine.snapshot().canRevealQuestionImage(first), "main music image hidden while open");
            check(mainRound == round + 1, "main starts a fresh round");
            code(send(engine, GameCommand.answer(id(), "other", mainRound, "NEON")), Code.CORRECT_ANSWER);
            check(engine.snapshot().canRevealQuestionImage(first), "music image revealed after correct answer");
            check(score(engine,"T2") == 100 && individualScore(engine,"other") == 100, "main scores normally");
            long unsolvedRound = open(engine, "C1Q2");
            code(send(engine, GameCommand.host(END_ROUND, id(), unsolvedRound)), Code.ROUND_ENDED);
            check(!engine.snapshot().canRevealQuestionImage(production.find("C1Q2").orElseThrow()), "unsolved music image remains hidden");
            open(engine, "C4Q1");
            check(engine.snapshot().canRevealQuestionImage(production.find("C4Q1").orElseThrow()), "ordinary photo question still reveals at opening");
        }
    }

    private static void countdownAndChat() throws Exception {
        var clock = new AtomicLong(0);
        try (var engine = testEngine(clock)) {
            register(engine, "p", "T1");
            Result firstChat = send(engine, GameCommand.chat("chat-id", "p", " hello "));
            code(firstChat, Code.CHAT_ACCEPTED);
            check(engine.snapshot().recentChats().getFirst().message().equals("hello"), "trimmed public chat");
            check(send(engine, GameCommand.chat("chat-id", "p", "changed")).equals(firstChat), "chat replay");
            check(engine.snapshot().recentChats().size() == 1, "duplicate chat never rebroadcasts");
            code(send(engine, GameCommand.chat(id(), "p", "fast")), Code.CHAT_RATE_LIMITED);
            clock.set(99_000_000L);
            code(send(engine, GameCommand.chat(id(), "p", "99ms")), Code.CHAT_RATE_LIMITED);
            clock.set(100_000_000L);
            code(send(engine, GameCommand.chat(id(), "p", "👍")), Code.CHAT_ACCEPTED);
            check(engine.snapshot().attempts().isEmpty() && score(engine, "T1") == 0, "chat does not consume answer allowance");
            code(send(engine, GameCommand.select(id(), "C1Q1")), Code.QUESTION_SELECTED);
            code(send(engine, GameCommand.host(START_QUESTION, id(), 0)), Code.QUESTION_COUNTDOWN);
            String countdownId = engine.snapshot().countdown().countdownId();
            check(engine.snapshot().roundId() == 0 && engine.snapshot().usedQuestions().isEmpty(), "countdown does not consume question or round");
            code(send(engine, GameCommand.host(START_QUESTION, id(), 0)), Code.INVALID_STATE);
            code(send(engine, GameCommand.select(id(), "C2Q1")), Code.INVALID_STATE);
            code(send(engine, GameCommand.host(FINISH_GAME, id(), 0)), Code.INVALID_STATE);
            code(send(engine, GameCommand.chat(id(), "p", "blocked")), Code.CHAT_DISABLED);
            code(send(engine, GameCommand.answer(id(), "p", 1, "1")), Code.QUESTION_NOT_OPEN);
            clock.set(3_099_000_000L);
            code(send(engine, GameCommand.reveal(countdownId)), Code.COUNTDOWN_NOT_READY);
            check(engine.snapshot().phase() == Phase.COUNTDOWN, "2999ms must not open");
            clock.set(3_100_000_000L);
            code(send(engine, GameCommand.reveal("stale")), Code.INVALID_STATE);
            code(send(engine, GameCommand.reveal(countdownId)), Code.QUESTION_STARTED);
            code(send(engine, GameCommand.reveal(countdownId)), Code.INVALID_STATE);
            code(send(engine, GameCommand.chat(id(), "p", "open-blocked")), Code.CHAT_DISABLED);
            code(send(engine, GameCommand.answer(id(), "p", 1, "1")), Code.CORRECT_ANSWER);
            check(score(engine, "T1") == 100, "chat timing is separate from answer timing");
            for (int i = 0; i < 105; i++) {
                clock.addAndGet(GameEngine.CHAT_INTERVAL_NANOS);
                code(send(engine, GameCommand.chat(id(), "p", "message-" + i)), Code.CHAT_ACCEPTED);
            }
            check(engine.snapshot().recentChats().size() == 100, "chat history bounded");
            check(engine.snapshot().recentChats().getFirst().message().equals("message-5"), "oldest chats removed");
            code(send(engine, GameCommand.chat(id(), "p", "x".repeat(201))), Code.BAD_REQUEST);
            code(send(engine, GameCommand.host(FINISH_GAME, id(), 0)), Code.GAME_FINISHED);
            code(send(engine, GameCommand.chat(id(), "p", "finished")), Code.CHAT_DISABLED);
        }
    }

    private static void contentModeration() throws Exception {
        for (String text : List.of("씨발", "시.발", "개 새 끼", "ㅅㅂ", "ㅂㅅㅋㅋ", "ㅅ ㅣ ㅂ ㅏ ㄹ", "씨\u200b발", "ＦＵＣＫ", "f.u.c.k", "kill yourself", "죽어버려", "니애미")) {
            check(ChatContentFilter.isBlocked(text), "blocked language: " + text);
        }
        for (String text : List.of("함께 풀어요", "시발점", "정답 보지 마세요", "조지", "class", "assessment", "Dickens", "ㅋㅋㅋ", "🤨", "오늘만 I LOVE YOU")) {
            check(!ChatContentFilter.isBlocked(text), "normal language: " + text);
        }
        var production = QuestionCatalog.load(Path.of("outputs/questions.json"));
        var questions = new ArrayList<>(production.questions());
        questions.addAll(production.bonusQuestions());
        production.practiceQuestion().ifPresent(questions::add);
        for (var question : questions) for (String answer : question.acceptedAnswers()) {
            check(!ChatContentFilter.isBlocked(answer), "configured answer remains allowed: " + question.id());
        }
        try (var engine = testEngine()) {
            code(send(engine, GameCommand.register(id(), "bad", "시발", "T1")), Code.CONTENT_BLOCKED);
            register(engine, "p", "T1");
            code(send(engine, GameCommand.chat(id(), "p", "씨발")), Code.CONTENT_BLOCKED);
            check(engine.snapshot().recentChats().isEmpty(), "blocked chat not stored");
            code(send(engine, GameCommand.chat(id(), "p", "안녕하세요")), Code.CHAT_ACCEPTED);
            long round = open(engine, "C1Q1");
            code(send(engine, GameCommand.answer(id(), "p", round, "f.u.c.k")), Code.CONTENT_BLOCKED);
            check(engine.snapshot().attempts().isEmpty(), "blocked answer does not consume a submission");
            code(send(engine, GameCommand.answer(id(), "p", round, "1")), Code.CORRECT_ANSWER);
        }
    }

    private static void confirmedResults() throws Exception {
        try (var engine = testEngine()) {
            register(engine, "p1", "T1"); register(engine, "p2", "T2"); register(engine, "p3", "T3");
            long round = open(engine, "C1Q3");
            code(send(engine, GameCommand.answer(id(), "p1", round, "3")), Code.CORRECT_ANSWER);
            round = open(engine, "C1Q2");
            code(send(engine, GameCommand.answer(id(), "p2", round, "2")), Code.CORRECT_ANSWER);
            round = open(engine, "C1Q1");
            code(send(engine, GameCommand.answer(id(), "p3", round, "1")), Code.CORRECT_ANSWER);
            long active = open(engine, "C2Q5");
            code(send(engine, GameCommand.host(CONFIRM_RESULTS, id(), 0)), Code.RESULTS_CONFIRMED);
            var result = engine.snapshot().finalResults();
            check(engine.snapshot().phase() == Phase.FINISHED, "confirmation is terminal");
            check(result.podium().stream().map(Standing::teamId).toList().equals(List.of("T1", "T2", "T3")), "top three frozen");
            check(result.individualPodium().stream().map(IndividualStanding::playerId).toList().equals(List.of("p1", "p2", "p3")), "individual top three frozen");
            code(send(engine, GameCommand.answer(id(), "p3", active, "5")), Code.ROUND_CLOSED);
            long version = engine.snapshot().version();
            code(send(engine, GameCommand.host(CONFIRM_RESULTS, id(), 0)), Code.RESULTS_CONFIRMED);
            check(engine.snapshot().version() == version && engine.snapshot().finalResults().equals(result), "confirmation is idempotent");
            check(score(engine, "T3") == 100, "late answer cannot change podium");
            code(send(engine, GameCommand.host(START_BONUS_GAME, id(), 0)), Code.BONUS_GAME_STARTED);
            check(engine.snapshot().bonusGame() && engine.snapshot().phase() == Phase.LOBBY, "bonus board opens after confirmation");
            code(send(engine, GameCommand.host(START_BONUS_GAME, id(), 0)), Code.INVALID_STATE);
            code(send(engine, GameCommand.select(id(), "C1Q2")), Code.QUESTION_NOT_FOUND);
            long bonusRound = open(engine, "BQ1");
            code(send(engine, GameCommand.answer(id(), "p3", bonusRound, "김도훈 정유진 정예진 성민주")), Code.WRONG_ANSWER);
            code(send(engine, GameCommand.answer(id(), "p1", bonusRound, "한기철성민주정예진 김도훈 정유진")), Code.CORRECT_ANSWER);
            check(engine.snapshot().rounds().getLast().winnerPlayerId().equals("p1"), "bonus winner recorded");
            check(score(engine, "T3") == 100 && engine.snapshot().finalResults().equals(result), "bonus preserves main results");
            check(individualScore(engine, "p1") == 300 && individualScore(engine, "p3") == 100, "bonus preserves individual scores");
        }
        try (var engine = testEngine()) {
            register(engine, "zero", "T1");
            code(send(engine, GameCommand.select(id(), "C1Q1")), Code.QUESTION_SELECTED);
            code(send(engine, GameCommand.host(START_QUESTION, id(), 0)), Code.QUESTION_COUNTDOWN);
            String countdownId = engine.snapshot().countdown().countdownId();
            code(send(engine, GameCommand.host(CONFIRM_RESULTS, id(), 0)), Code.RESULTS_CONFIRMED);
            check(engine.snapshot().countdown() == null, "confirmation cancels countdown");
            check(engine.snapshot().finalResults().podium().size() == 10, "all tied first teams retained");
            check(engine.snapshot().finalResults().individualPodium().isEmpty(), "zero-score participants not awarded");
            code(send(engine, GameCommand.reveal(countdownId)), Code.INVALID_STATE);
        }
    }
}

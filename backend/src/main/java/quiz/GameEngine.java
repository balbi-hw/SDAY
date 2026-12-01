package quiz;

import java.util.*;
import java.util.concurrent.*;
import java.util.function.LongSupplier;

import static quiz.GameCommand.Type.*;
import static quiz.GameState.*;

/** Single-writer engine. Network I/O, persistence and authentication stay outside this class. */
public final class GameEngine implements AutoCloseable {
    public static final int QUEUE_CAPACITY = 1024;
    public static final long SUBMISSION_INTERVAL_NANOS = 100_000_000L;
    public static final int UNLIMITED_ATTEMPTS = -1;
    public static final long COUNTDOWN_NANOS = 3_000_000_000L;
    public static final long CHAT_INTERVAL_NANOS = 100_000_000L;
    private static final List<String> TEAM_NAMES = List.of("A301", "A302", "A303", "A305", "A306", "A307", "A308", "F103", "F104", "팀 없는 사람");

    private record AnswerKey(String playerId, long roundId, String requestId) {}
    private record Pending(GameCommand command, long sequence, long receivedNanos,
                           CompletableFuture<Outcome> completion) {}

    /** Future intentionally exposes no callback API: external callbacks cannot block the worker. */
    private record Reply<T>(CompletableFuture<T> completion) implements Future<T> {
        public boolean cancel(boolean mayInterruptIfRunning) { return false; }
        public boolean isCancelled() { return false; }
        public boolean isDone() { return completion.isDone(); }
        public T get() throws InterruptedException, ExecutionException { return completion.get(); }
        public T get(long timeout, TimeUnit unit)
                throws InterruptedException, ExecutionException, TimeoutException {
            return completion.get(timeout, unit);
        }
    }

    private final QuestionCatalog catalog;
    private final LongSupplier nanoClock;
    private final BlockingQueue<Pending> queue = new ArrayBlockingQueue<>(QUEUE_CAPACITY);
    private final Object admissionLock = new Object();
    private final Thread worker;
    private boolean accepting = true;
    private long sequence;
    private long busyRejected;
    private int peakQueueDepth;
    private volatile long processed;
    private volatile long lastWaitNanos;
    private volatile long maxWaitNanos;
    private volatile Snapshot published;

    // The following mutable fields are owned exclusively by the worker.
    private Phase phase = Phase.LOBBY;
    private long version;
    private long roundId;
    private QuestionCatalog.Question selected;
    private boolean additionalImageRevealed;
    private final Set<String> used = new HashSet<>();
    private final Map<String, Player> players = new LinkedHashMap<>();
    private final Map<String, Integer> scores = new LinkedHashMap<>();
    private final Map<String, Integer> individualScores = new HashMap<>();
    private final Map<String, Attempt> attempts = new HashMap<>();
    private final Map<AnswerKey, Result> answerResults = new HashMap<>();
    private final List<RoundResult> rounds = new ArrayList<>();
    private Countdown countdown;
    private FinalResults finalResults;
    private boolean bonusGame;
    private boolean practiceGame;
    private long countdownStartedNanos;
    private record ChatKey(String playerId, String requestId) {}
    private final Map<ChatKey, Result> chatResults = new HashMap<>();
    private final Map<String, Long> lastChats = new HashMap<>();
    private final List<ChatMessage> recentChats = new ArrayList<>();

    public GameEngine(QuestionCatalog catalog) {
        this(catalog, System::nanoTime);
    }

    public GameEngine(QuestionCatalog catalog, LongSupplier nanoClock) {
        this(catalog, nanoClock, () -> {});
    }

    // Deterministic worker gate for saturation/shutdown tests, not exposed to production adapters.
    GameEngine(QuestionCatalog catalog, LongSupplier nanoClock, Runnable beforeProcessing) {
        this.catalog = Objects.requireNonNull(catalog);
        this.practiceGame = catalog.practiceQuestion().isPresent();
        this.nanoClock = Objects.requireNonNull(nanoClock);
        for (int i = 1; i <= TEAM_NAMES.size(); i++) scores.put("T" + i, 0);
        publish();
        worker = new Thread(() -> run(beforeProcessing), "quiz-game-engine");
        worker.start();
    }

    /** The lock couples successful insertion, sequence allocation and server receive time. */
    public record Outcome(Result result, Snapshot snapshot, boolean changed) {}

    public Future<Result> submit(GameCommand command) {
        Future<Outcome> outcome = submitOutcome(command);
        return new Future<>() {
            public boolean cancel(boolean interrupt) { return false; }
            public boolean isCancelled() { return false; }
            public boolean isDone() { return outcome.isDone(); }
            public Result get() throws InterruptedException, ExecutionException { return outcome.get().result(); }
            public Result get(long timeout, TimeUnit unit) throws InterruptedException, ExecutionException, TimeoutException {
                return outcome.get(timeout, unit).result();
            }
        };
    }

    /** Atomically pairs each command result with its exact published state for network events. */
    public Future<Outcome> submitOutcome(GameCommand command) {
        synchronized (admissionLock) {
            var completion = new CompletableFuture<Outcome>();
            var reply = new Reply<>(completion);
            if (!accepting) {
                completion.complete(new Outcome(unregistered(command, Code.ENGINE_STOPPED), published, false));
                return reply;
            }
            if (queue.remainingCapacity() == 0) {
                busyRejected++;
                completion.complete(new Outcome(unregistered(command, Code.SERVER_BUSY), published, false));
                return reply;
            }
            var pending = new Pending(command, sequence + 1, nanoClock.getAsLong(), completion);
            if (!queue.offer(pending)) throw new IllegalStateException("Serialized admission failed");
            sequence++;
            peakQueueDepth = Math.max(peakQueueDepth, queue.size());
            return reply;
        }
    }

    public Snapshot snapshot() { return published; }

    public Metrics metrics() {
        synchronized (admissionLock) {
            return new Metrics(QUEUE_CAPACITY, queue.size(), peakQueueDepth, sequence, busyRejected,
                    processed, lastWaitNanos, maxWaitNanos);
        }
    }

    private Result unregistered(GameCommand command, Code code) {
        var snapshot = published;
        return new Result(code, command == null ? null : command.requestId(), 0,
                snapshot.version(), snapshot.roundId(), UNLIMITED_ATTEMPTS, 0, 0);
    }

    private void run(Runnable beforeProcessing) {
        Pending current = null;
        try {
            beforeProcessing.run();
            while (!Thread.currentThread().isInterrupted()) {
                current = queue.take();
                lastWaitNanos = Math.max(0, nanoClock.getAsLong() - current.receivedNanos());
                maxWaitNanos = Math.max(maxWaitNanos, lastWaitNanos);
                long before = version;
                Result result = handle(current);
                publish();
                processed++;
                current.completion().complete(new Outcome(result, published, version != before));
                current = null;
            }
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } finally {
            // Stop admission before draining, so racing callers cannot leave unresolved replies.
            synchronized (admissionLock) {
                accepting = false;
                if (current != null) current.completion().complete(new Outcome(unregistered(current.command(), Code.INTERNAL_ERROR), published, false));
                Pending pending;
                while ((pending = queue.poll()) != null) {
                    pending.completion().complete(new Outcome(unregistered(pending.command(), Code.ENGINE_STOPPED), published, false));
                }
            }
        }
    }

    private Result handle(Pending pending) {
        GameCommand command = pending.command();
        if (command == null || command.type() == null || blank(command.requestId())) {
            return result(pending, Code.BAD_REQUEST, 0);
        }
        if (command.type() == SUBMIT_ANSWER) {
            var key = new AnswerKey(command.playerId(), command.roundId(), command.requestId());
            Result cached = answerResults.get(key);
            if (cached != null) return cached;
            Result reply = answer(pending);
            answerResults.put(key, reply);
            return reply;
        }
        if (command.type() == CHAT) {
            var key = new ChatKey(command.playerId(), command.requestId());
            Result cached = chatResults.get(key);
            if (cached != null) return cached;
            Result reply = chat(pending);
            chatResults.put(key, reply);
            return reply;
        }
        if (command.type() == CONFIRM_RESULTS) return confirmResults(pending);
        if (command.type() == START_BONUS_GAME) return startBonus(pending);
        if (phase == Phase.FINISHED) return result(pending, Code.INVALID_STATE, 0);
        return switch (command.type()) {
            case REGISTER_PLAYER -> register(pending);
            case SELECT_QUESTION -> select(pending);
            case START_QUESTION -> start(pending);
            case REVEAL_QUESTION -> reveal(pending);
            case REVEAL_IMAGE_HINT -> revealImageHint(pending);
            case END_ROUND -> end(pending);
            case START_MAIN_GAME -> startMain(pending);
            case FINISH_GAME -> finish(pending);
            default -> result(pending, Code.BAD_REQUEST, 0);
        };
    }

    private Result register(Pending pending) {
        var command = pending.command();
        if (blank(command.playerId()) || blank(command.nickname()) || command.nickname().length() > 20
                || command.nickname().chars().anyMatch(Character::isISOControl)) {
            return result(pending, Code.BAD_REQUEST, 0);
        }
        if (!scores.containsKey(command.teamId())) return result(pending, Code.INVALID_TEAM, 0);
        if (players.containsKey(command.playerId())) return result(pending, Code.PLAYER_EXISTS, 0);
        String nickname = command.nickname().strip();
        if (ChatContentFilter.isBlocked(nickname)) return result(pending, Code.CONTENT_BLOCKED, 0);
        if (players.values().stream().anyMatch(player -> player.nickname().equals(nickname))) {
            return result(pending, Code.NICKNAME_TAKEN, 0);
        }
        players.put(command.playerId(), new Player(command.playerId(), nickname, command.teamId()));
        individualScores.put(command.playerId(), 0);
        version++;
        return result(pending, Code.PLAYER_REGISTERED, 0);
    }

    private Result select(Pending pending) {
        if (phase == Phase.OPEN || phase == Phase.COUNTDOWN) return result(pending, Code.INVALID_STATE, 0);
        if (blank(pending.command().questionId())) return result(pending, Code.BAD_REQUEST, 0);
        String id = pending.command().questionId();
        var question = (practiceGame ? catalog.practiceQuestion().filter(q -> q.id().equals(id))
                : bonusGame ? catalog.findBonus(id) : catalog.find(id)).orElse(null);
        if (question == null) return result(pending, Code.QUESTION_NOT_FOUND, 0);
        if (used.contains(question.id())) return result(pending, Code.QUESTION_USED, 0);
        selected = question;
        additionalImageRevealed = false;
        phase = Phase.READY;
        version++;
        return result(pending, Code.QUESTION_SELECTED, 0);
    }

    private Result start(Pending pending) {
        if (phase != Phase.READY) return result(pending, Code.INVALID_STATE, 0);
        long now = System.currentTimeMillis();
        countdown = new Countdown(UUID.randomUUID().toString(), now, now + 3000);
        countdownStartedNanos = nanoClock.getAsLong();
        phase = Phase.COUNTDOWN;
        version++;
        return result(pending, Code.QUESTION_COUNTDOWN, 0);
    }

    private Result reveal(Pending pending) {
        if (phase != Phase.COUNTDOWN || countdown == null
                || !countdown.countdownId().equals(pending.command().questionId())) {
            return result(pending, Code.INVALID_STATE, 0);
        }
        if (nanoClock.getAsLong() - countdownStartedNanos < COUNTDOWN_NANOS) {
            return result(pending, Code.COUNTDOWN_NOT_READY, 0);
        }
        roundId++;
        attempts.clear();
        used.add(selected.id());
        phase = Phase.OPEN;
        countdown = null;
        version++;
        return result(pending, Code.QUESTION_STARTED, 0);
    }

    private Result chat(Pending pending) {
        var command = pending.command();
        Player player = players.get(command.playerId());
        if (player == null) return result(pending, Code.PLAYER_NOT_FOUND, 0);
        if (blank(command.answer()) || command.answer().strip().length() > 200) return result(pending, Code.BAD_REQUEST, 0);
        if (ChatContentFilter.isBlocked(command.answer())) return result(pending, Code.CONTENT_BLOCKED, 0);
        if (phase != Phase.LOBBY && phase != Phase.READY && phase != Phase.CLOSED) return result(pending, Code.CHAT_DISABLED, 0);
        Long previous = lastChats.get(player.playerId());
        if (previous != null && pending.receivedNanos() - previous < CHAT_INTERVAL_NANOS) return result(pending, Code.CHAT_RATE_LIMITED, 0);
        lastChats.put(player.playerId(), pending.receivedNanos());
        recentChats.add(new ChatMessage("chat-" + pending.sequence(), player.playerId(), player.nickname(), player.teamId(),
                command.answer().strip(), System.currentTimeMillis()));
        if (recentChats.size() > 100) recentChats.removeFirst();
        version++;
        return result(pending, Code.CHAT_ACCEPTED, 0);
    }

    private Result revealImageHint(Pending pending) {
        if (pending.command().roundId() != roundId) return result(pending, Code.ROUND_MISMATCH, 0);
        if (phase != Phase.OPEN || selected == null || selected.musicClip() != null || selected.additionalImageFile() == null)
            return result(pending, Code.INVALID_STATE, 0);
        if (!additionalImageRevealed) {
            additionalImageRevealed = true;
            version++;
        }
        return result(pending, Code.IMAGE_HINT_REVEALED, 0);
    }

    private Result answer(Pending pending) {
        var command = pending.command();
        if (blank(command.playerId()) || command.roundId() <= 0 || blank(command.answer())
                || command.answer().length() > 100) return result(pending, Code.BAD_REQUEST, 0);
        if (!players.containsKey(command.playerId())) return result(pending, Code.PLAYER_NOT_FOUND, 0);
        if (ChatContentFilter.isBlocked(command.answer())) return result(pending, Code.CONTENT_BLOCKED, 0);
        if (phase == Phase.COUNTDOWN) return result(pending, Code.QUESTION_NOT_OPEN, 0);
        if (command.roundId() != roundId) return result(pending, Code.ROUND_MISMATCH, 0);
        if (phase != Phase.OPEN) return result(pending, Code.ROUND_CLOSED, 0);
        var previous = attempts.get(command.playerId());
        if (previous != null && pending.receivedNanos() - previous.lastAcceptedNanos() < SUBMISSION_INTERVAL_NANOS) {
            return result(pending, Code.RATE_LIMITED, 0);
        }
        attempts.put(command.playerId(), new Attempt(previous == null ? 1 : previous.count() + 1, pending.receivedNanos()));
        version++;
        if (!selected.matchesAnswer(command.answer())) {
            return result(pending, Code.WRONG_ANSWER, 0);
        }
        String teamId = players.get(command.playerId()).teamId();
        int points = selected.points();
        scores.merge(teamId, points, Integer::sum);
        individualScores.merge(command.playerId(), points, Integer::sum);
        rounds.add(new RoundResult(roundId, selected.id(), command.playerId(), teamId, points));
        phase = Phase.CLOSED;
        return result(pending, Code.CORRECT_ANSWER, points);
    }

    private Result end(Pending pending) {
        if (pending.command().roundId() != roundId) return result(pending, Code.ROUND_MISMATCH, 0);
        if (phase != Phase.OPEN) return result(pending, Code.INVALID_STATE, 0);
        rounds.add(new RoundResult(roundId, selected.id(), null, null, 0));
        phase = Phase.CLOSED;
        version++;
        return result(pending, Code.ROUND_ENDED, 0);
    }

    private Result finish(Pending pending) {
        if (practiceGame || phase == Phase.OPEN || phase == Phase.COUNTDOWN) return result(pending, Code.INVALID_STATE, 0);
        phase = Phase.FINISHED;
        version++;
        return result(pending, Code.GAME_FINISHED, 0);
    }

    /** Confirmation is a terminal cut through the same FIFO as answers and countdown commands. */
    private Result confirmResults(Pending pending) {
        if (practiceGame) return result(pending, Code.INVALID_STATE, 0);
        if (finalResults != null) return result(pending, Code.RESULTS_CONFIRMED, 0);
        if (phase == Phase.OPEN) rounds.add(new RoundResult(roundId, selected.id(), null, null, 0));
        countdown = null;
        finalResults = new FinalResults(UUID.randomUUID().toString(), System.currentTimeMillis(),
                standings().stream().filter(team -> team.rank() <= 3).toList(),
                individualStandings().stream().filter(player -> player.rank() <= 3 && player.score() > 0).toList());
        phase = Phase.FINISHED;
        version++;
        return result(pending, Code.RESULTS_CONFIRMED, 0);
    }

    private Result startBonus(Pending pending) {
        if (finalResults == null || phase != Phase.FINISHED || bonusGame || catalog.bonusQuestions().isEmpty()) return result(pending, Code.INVALID_STATE, 0);
        bonusGame = true;
        selected = null;
        additionalImageRevealed = false;
        countdown = null;
        attempts.clear();
        phase = Phase.LOBBY;
        version++;
        return result(pending, Code.BONUS_GAME_STARTED, 0);
    }

    private Result startMain(Pending pending) {
        if (!practiceGame || phase != Phase.CLOSED) return result(pending, Code.INVALID_STATE, 0);
        practiceGame = false;
        selected = null;
        additionalImageRevealed = false;
        countdown = null;
        attempts.clear();
        phase = Phase.LOBBY;
        version++;
        return result(pending, Code.MAIN_GAME_STARTED, 0);
    }

    private Result result(Pending pending, Code code, int delta) {
        var command = pending.command();
        String playerId = command == null ? null : command.playerId();
        Player player = players.get(playerId);
        return new Result(code, command == null ? null : command.requestId(), pending.sequence(), version,
                roundId, UNLIMITED_ATTEMPTS, delta,
                player == null ? 0 : scores.get(player.teamId()));
    }

    private List<Standing> standings() {
        var sorted = new ArrayList<>(scores.entrySet());
        sorted.sort(Map.Entry.<String, Integer>comparingByValue().reversed()
                .thenComparingInt(entry -> Integer.parseInt(entry.getKey().substring(1))));
        List<Standing> scoreboard = new ArrayList<>();
        int rank = 0;
        Integer previous = null;
        for (int i = 0; i < sorted.size(); i++) {
            var team = sorted.get(i);
            if (!team.getValue().equals(previous)) rank = i + 1;
            scoreboard.add(new Standing(team.getKey(), TEAM_NAMES.get(Integer.parseInt(team.getKey().substring(1)) - 1), team.getValue(), rank));
            previous = team.getValue();
        }
        return List.copyOf(scoreboard);
    }

    private void publish() {
        QuestionView question = selected == null ? null : new QuestionView(selected.id(), selected.categoryId(),
                selected.number(), selected.prompt(), selected.points(), additionalImageRevealed);
        published = new Snapshot(version, phase, roundId, question, used, players, attempts, standings(), individualStandings(), rounds, countdown, recentChats, finalResults, bonusGame, practiceGame);
    }

    private List<IndividualStanding> individualStandings() {
        var sorted = new ArrayList<>(players.values());
        sorted.sort(Comparator.<Player>comparingInt(player -> individualScores.get(player.playerId()))
                .reversed().thenComparing(Player::nickname).thenComparing(Player::playerId));
        List<IndividualStanding> standings = new ArrayList<>();
        int rank = 0;
        int previous = -1;
        for (int i = 0; i < sorted.size(); i++) {
            Player player = sorted.get(i);
            int score = individualScores.get(player.playerId());
            if (score != previous) rank = i + 1;
            standings.add(new IndividualStanding(player.playerId(), player.nickname(), player.teamId(), score, rank));
            previous = score;
        }
        return List.copyOf(standings);
    }

    private static boolean blank(String text) { return text == null || text.isBlank(); }

    /** In-flight work completes; queued requests receive ENGINE_STOPPED. Safe to call repeatedly. */
    @Override
    public void close() {
        synchronized (admissionLock) {
            accepting = false;
            worker.interrupt();
        }
        try {
            worker.join(5000);
            if (worker.isAlive()) throw new IllegalStateException("Engine worker did not stop");
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted while stopping engine", interrupted);
        }
    }
}

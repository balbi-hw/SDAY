package quiz;

import java.util.List;
import java.util.Map;
import java.util.Set;

/** Immutable snapshots can safely be read outside the engine worker. No answer keys are exposed. */
public final class GameState {
    private GameState() {}

    public enum Phase { LOBBY, READY, COUNTDOWN, OPEN, CLOSED, FINISHED }
    public enum Code {
        PLAYER_REGISTERED, QUESTION_SELECTED, QUESTION_STARTED, WRONG_ANSWER, CORRECT_ANSWER,
        ROUND_ENDED, GAME_FINISHED, BAD_REQUEST, PLAYER_NOT_FOUND, PLAYER_EXISTS, NICKNAME_TAKEN,
        INVALID_TEAM, INVALID_STATE, QUESTION_NOT_FOUND, QUESTION_USED, ROUND_MISMATCH,
        ROUND_CLOSED, RATE_LIMITED, SERVER_BUSY, ENGINE_STOPPED, INTERNAL_ERROR,
        QUESTION_COUNTDOWN, COUNTDOWN_NOT_READY, QUESTION_NOT_OPEN, CHAT_ACCEPTED, CHAT_DISABLED, CHAT_RATE_LIMITED, CONTENT_BLOCKED, RESULTS_CONFIRMED, BONUS_GAME_STARTED, IMAGE_HINT_REVEALED, MAIN_GAME_STARTED
    }

    public record Player(String playerId, String nickname, String teamId) {}
    public record Standing(String teamId, String teamName, int score, int rank) {}
    public record IndividualStanding(String playerId, String nickname, String teamId, int score, int rank) {}
    public record Attempt(int count, long lastAcceptedNanos) {}
    public record RoundResult(long roundId, String questionId, String winnerPlayerId,
                              String winnerTeamId, int points) {}
    public record QuestionView(String id, String categoryId, int number, String prompt, int points, boolean additionalImageRevealed) {}
    public record Countdown(String countdownId, long countdownStartedAt, long questionOpensAt) {}
    public record ChatMessage(String messageId, String playerId, String nickname, String teamId,
                              String message, long serverTime) {}
    public record FinalResults(String confirmationId, long confirmedAt, List<Standing> podium,
                               List<IndividualStanding> individualPodium) {
        public FinalResults {
            podium = List.copyOf(podium);
            individualPodium = List.copyOf(individualPodium);
        }
    }

    public record Snapshot(long version, Phase phase, long roundId, QuestionView selectedQuestion,
                           Set<String> usedQuestions, Map<String, Player> players,
                           Map<String, Attempt> attempts, List<Standing> scoreboard, List<IndividualStanding> individualScoreboard,
                           List<RoundResult> rounds, Countdown countdown, List<ChatMessage> recentChats, FinalResults finalResults, boolean bonusGame, boolean practiceGame) {
        public Snapshot {
            usedQuestions = Set.copyOf(usedQuestions);
            players = Map.copyOf(players);
            attempts = Map.copyOf(attempts);
            scoreboard = List.copyOf(scoreboard);
            individualScoreboard = List.copyOf(individualScoreboard);
            rounds = List.copyOf(rounds);
            recentChats = List.copyOf(recentChats);
        }

        /** Music question photos are rewards, not clues. Other photos appear when the question opens. */
        public boolean canRevealQuestionImage(QuestionCatalog.Question question) {
            return usedQuestions.contains(question.id()) && (question.musicClip() == null ||
                    rounds.stream().anyMatch(round -> round.questionId().equals(question.id()) && round.winnerPlayerId() != null));
        }
    }

    /** sequence is zero only for requests that never entered the queue. Duplicate answers replay it. */
    public record Result(Code code, String requestId, long sequence, long stateVersion,
                         long roundId, int remainingAttempts, int scoreDelta, int teamScore) {
        public boolean accepted() {
            return switch (code) {
                case PLAYER_REGISTERED, QUESTION_SELECTED, QUESTION_STARTED, WRONG_ANSWER,
                     CORRECT_ANSWER, ROUND_ENDED, GAME_FINISHED, QUESTION_COUNTDOWN, CHAT_ACCEPTED, RESULTS_CONFIRMED, BONUS_GAME_STARTED, IMAGE_HINT_REVEALED, MAIN_GAME_STARTED -> true;
                default -> false;
            };
        }
    }

    public record Metrics(int capacity, int queueDepth, int peakQueueDepth, long admitted,
                          long busyRejected, long processed, long lastWaitNanos, long maxWaitNanos) {}
}

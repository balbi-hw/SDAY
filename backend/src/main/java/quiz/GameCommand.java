package quiz;

/** Commands passed by a trusted server adapter. Host authentication belongs to stage three. */
public record GameCommand(Type type, String requestId, String playerId, String nickname,
                          String teamId, String questionId, long roundId, String answer) {
    public enum Type { REGISTER_PLAYER, SELECT_QUESTION, START_QUESTION, REVEAL_QUESTION, REVEAL_IMAGE_HINT, CHAT, SUBMIT_ANSWER, END_ROUND, FINISH_GAME, CONFIRM_RESULTS, START_BONUS_GAME, START_MAIN_GAME }

    public static GameCommand reveal(String countdownId) {
        return new GameCommand(Type.REVEAL_QUESTION, "reveal-" + countdownId, null, null, null, countdownId, 0, null);
    }

    public static GameCommand chat(String requestId, String playerId, String message) {
        return new GameCommand(Type.CHAT, requestId, playerId, null, null, null, 0, message);
    }

    public static GameCommand register(String requestId, String playerId, String nickname, String teamId) {
        return new GameCommand(Type.REGISTER_PLAYER, requestId, playerId, nickname, teamId, null, 0, null);
    }

    public static GameCommand select(String requestId, String questionId) {
        return new GameCommand(Type.SELECT_QUESTION, requestId, null, null, null, questionId, 0, null);
    }

    public static GameCommand host(Type type, String requestId, long roundId) {
        return new GameCommand(type, requestId, null, null, null, null, roundId, null);
    }

    public static GameCommand answer(String requestId, String playerId, long roundId, String answer) {
        return new GameCommand(Type.SUBMIT_ANSWER, requestId, playerId, null, null, null, roundId, answer);
    }
}

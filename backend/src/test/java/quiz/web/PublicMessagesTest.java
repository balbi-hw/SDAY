package quiz.web;

import java.nio.file.Path;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import quiz.*;
import static org.junit.jupiter.api.Assertions.*;

class PublicMessagesTest {
    @Test
    void sharedTimelineKeepsOneHundredMessagesAndPlayerHistoryRetainsAll() throws Exception {
        try (var engine = new GameEngine(QuestionCatalog.load(Path.of("src/test/resources/questions-fixture.json")))) {
            engine.submit(GameCommand.register("join", "p", "닉네임", "T1")).get(5, TimeUnit.SECONDS);
            var messages = new PublicMessages();
            assertNull(messages.append(GameCommand.chat("blocked-chat", "p", "씨 발"), engine.snapshot()));
            assertNull(messages.append(GameCommand.answer("blocked-answer", "p", 1, "f.u.c.k"), engine.snapshot()));
            assertTrue(messages.snapshot().isEmpty());
            assertTrue(messages.historyFor("p").isEmpty());
            var chat = GameCommand.chat("same-id", "p", "hello");
            assertEquals("hello", messages.append(chat, engine.snapshot()).message());
            assertNull(messages.append(chat, engine.snapshot()));
            var answer = GameCommand.answer("same-id", "p", 1, "wrong");
            assertEquals("wrong", messages.append(answer, engine.snapshot()).message());
            assertNull(messages.append(GameCommand.answer("same-id", "p", 1, "changed"), engine.snapshot()));
            for (int i = 0; i < 105; i++) messages.append(GameCommand.answer("id-" + i, "p", 2, "message-" + i), engine.snapshot());
            assertEquals(100, messages.snapshot().size());
            assertEquals("message-5", messages.snapshot().getFirst().message());
            assertEquals("닉네임", messages.snapshot().getLast().nickname());
            assertEquals("p", messages.snapshot().getLast().playerId());
            assertEquals(107, messages.historyFor("p").size());
            assertEquals("hello", messages.historyFor("p").getFirst().message());
            assertTrue(messages.historyFor("p").getFirst().serverTime() > 0);
            engine.submit(GameCommand.register("join-2", "p2", "다른 참가자", "T2")).get(5, TimeUnit.SECONDS);
            messages.append(GameCommand.chat("other-id", "p2", "other"), engine.snapshot());
            assertEquals(107, messages.historyFor("p").size());
            assertEquals("other", messages.historyFor("p2").getFirst().message());
            assertTrue(messages.historyFor("unknown").isEmpty());
            var winningMessage = messages.append(GameCommand.answer("winning", "p", 3, "correct"), engine.snapshot());
            var winningHistory = messages.winningHistory(new GameState.RoundResult(3, "C1Q1", "p", "T1", 100), winningMessage);
            assertEquals(108, winningHistory.messages().size());
            assertEquals(winningMessage.messageId(), winningHistory.correctMessageId());
            assertEquals(winningMessage, winningHistory.messages().getLast());
            messages.append(GameCommand.chat("after-answer", "p", "after"), engine.snapshot());
            assertEquals(108, winningHistory.messages().size());
            assertEquals(109, messages.historyFor("p").size());
            var refreshed = messages.refreshWinnerHistory(winningHistory);
            assertEquals(109, refreshed.messages().size());
            assertEquals("after", refreshed.messages().getLast().message());
            assertEquals(winningHistory.correctMessageId(), refreshed.correctMessageId());
        }
    }
}

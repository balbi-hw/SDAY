package quiz.web;

import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class OutboundChannelTest {
    @Test
    void slowConnectionDoesNotBlockOtherWritersAndOverflowDisconnects() throws Exception {
        var blocked = new CountDownLatch(1);
        var entered = new CountDownLatch(1);
        var disconnected = new CountDownLatch(1);
        var received = new LinkedBlockingQueue<String>();
        try (var slow = new OutboundChannel(text -> {
            entered.countDown();
            try { blocked.await(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        }, disconnected::countDown);
             var fast = new OutboundChannel(received::add, () -> {})) {
            slow.offer("blocked");
            assertTrue(entered.await(2, TimeUnit.SECONDS));
            for (int i = 0; i < 300; i++) slow.offer("message");
            assertTrue(disconnected.await(2, TimeUnit.SECONDS));
            for (int i = 0; i < 20; i++) fast.offer("message-" + i);
            for (int i = 0; i < 20; i++) assertEquals("message-" + i, received.poll(2, TimeUnit.SECONDS));
        } finally { blocked.countDown(); }
    }
}

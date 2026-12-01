package quiz.web;

import java.util.concurrent.*;
import java.util.function.Consumer;

/** One bounded FIFO and one virtual writer per connection; no network I/O on the game worker. */
final class OutboundChannel implements AutoCloseable {
    private final BlockingQueue<String> queue = new ArrayBlockingQueue<>(256);
    private final Consumer<String> send;
    private final Runnable disconnect;
    private final Thread writer;
    private volatile boolean closed;

    OutboundChannel(Consumer<String> send, Runnable disconnect) {
        this.send = send;
        this.disconnect = disconnect;
        writer = Thread.ofVirtual().name("quiz-session-writer").start(this::run);
    }

    void offer(String message) {
        if (!closed && !queue.offer(message)) fail();
    }

    private void run() {
        try {
            while (!closed) send.accept(queue.take());
        } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        catch (RuntimeException e) { fail(); }
    }

    private synchronized void fail() {
        if (closed) return;
        close();
        Thread.startVirtualThread(disconnect);
    }

    public void close() { closed = true; writer.interrupt(); queue.clear(); }
}

package com.rsdp.officeproduct.importer.service.render;

import com.rsdp.officeproduct.importer.config.RenderProperties;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

@Slf4j
@Component
public final class RenderTaskScheduler implements SmartLifecycle, AutoCloseable {
    public enum RejectionReason { FULL, TIMEOUT, STOPPED }

    private record Job(String modelId, String previewId, long deadline, Runnable task,
                       Consumer<RejectionReason> onRejected) {
        void reject(RejectionReason reason) {
            try { onRejected.accept(reason); }
            catch (RuntimeException failure) {
                log.warn("Could not finalize rejected render {} ({}): {}", previewId, reason, failure.getClass().getSimpleName());
            }
        }
    }

    private final Clock clock;
    private final int maxConcurrency;
    private final int defaultLimit;
    private final int capacity;
    private final long timeoutMillis;
    private final Map<String, Integer> limits = new HashMap<>();
    private final Map<String, Integer> active = new HashMap<>();
    private final ArrayDeque<Job> waiting = new ArrayDeque<>();
    private final ThreadPoolExecutor workers;
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor(
        Thread.ofPlatform().daemon().name("render-expiry").factory());
    private int running;
    private boolean started;
    private boolean closed;

    @Autowired
    public RenderTaskScheduler(RenderProperties properties) {
        this(properties, Clock.systemUTC());
    }

    RenderTaskScheduler(RenderProperties properties, Clock clock) {
        this.clock = clock;
        var config = properties.getScheduler();
        maxConcurrency = config.getMaxConcurrency();
        defaultLimit = config.getDefaultModelConcurrency();
        capacity = config.getQueueCapacity();
        timeoutMillis = TimeUnit.SECONDS.toMillis(config.getQueueTimeoutSeconds());
        if (maxConcurrency <= 0 || defaultLimit <= 0 || defaultLimit > maxConcurrency || capacity < 0 || timeoutMillis <= 0) {
            throw new IllegalArgumentException("rsdp.render.scheduler 并发上限、队列容量或等待时限无效");
        }
        for (var group : List.of(properties.getMinimax(), properties.getOpenAi())) {
            for (var definition : group) {
                Integer limit = definition.getMaxConcurrency();
                if (limit == null) continue;
                String id = RenderImageModelRegistry.modelId(definition);
                if (limit <= 0 || limit > maxConcurrency) {
                    throw new IllegalArgumentException("生图模型 max-concurrency 超出全局范围：" + id);
                }
                limits.put(id, limit);
            }
        }
        workers = new ThreadPoolExecutor(maxConcurrency, maxConcurrency, 0, TimeUnit.MILLISECONDS,
            new LinkedBlockingQueue<>(maxConcurrency), Thread.ofPlatform().daemon().name("render-worker-", 1).factory());
    }

    public long deadline(long queuedAt) { return queuedAt + timeoutMillis; }

    public boolean schedule(String modelId, String previewId, Runnable task, Consumer<RejectionReason> onRejected) {
        return schedule(modelId, previewId, deadline(clock.millis()), task, onRejected);
    }

    public boolean schedule(String modelId, String previewId, long deadline, Runnable task, Consumer<RejectionReason> onRejected) {
        Job job = new Job(modelId, previewId, deadline, task, onRejected);
        List<Job> expired = new ArrayList<>();
        RejectionReason rejection = null;
        synchronized (this) {
            long now = clock.millis();
            removeExpired(now, expired);
            if (closed) rejection = RejectionReason.STOPPED;
            else if (deadline <= now) rejection = RejectionReason.TIMEOUT;
            else if (eligible(job)) {
                if (!dispatch(job)) rejection = RejectionReason.STOPPED;
            } else if (waiting.size() >= capacity) rejection = RejectionReason.FULL;
            else waiting.addLast(job);
        }
        expired.forEach(item -> item.reject(RejectionReason.TIMEOUT));
        if (rejection != null) job.reject(rejection);
        return rejection == null;
    }

    private boolean eligible(Job job) {
        return running < maxConcurrency && active.getOrDefault(job.modelId(), 0) < limits.getOrDefault(job.modelId(), defaultLimit);
    }

    private boolean dispatch(Job job) {
        running++;
        active.merge(job.modelId(), 1, Integer::sum);
        try {
            workers.execute(() -> {
                try {
                    boolean stopped;
                    synchronized (this) { stopped = closed; }
                    if (stopped) job.reject(RejectionReason.STOPPED);
                    else if (clock.millis() >= job.deadline()) job.reject(RejectionReason.TIMEOUT);
                    else job.task().run();
                } catch (RuntimeException failure) {
                    log.warn("Could not finalize render {} ({})", job.previewId(), failure.getClass().getSimpleName());
                }
                finally { complete(job); }
            });
            return true;
        } catch (RejectedExecutionException rejected) {
            release(job);
            return false;
        }
    }

    private void release(Job job) {
        running--;
        active.compute(job.modelId(), (id, count) -> count == 1 ? null : count - 1);
    }

    private void complete(Job job) {
        List<Job> expired = new ArrayList<>();
        List<Job> rejected = new ArrayList<>();
        synchronized (this) {
            release(job);
            removeExpired(clock.millis(), expired);
            var iterator = waiting.iterator();
            while (running < maxConcurrency && iterator.hasNext()) {
                Job next = iterator.next();
                if (!eligible(next)) continue;
                iterator.remove();
                if (!dispatch(next)) rejected.add(next);
            }
        }
        expired.forEach(item -> item.reject(RejectionReason.TIMEOUT));
        rejected.forEach(item -> item.reject(RejectionReason.STOPPED));
    }

    private void removeExpired(long now, List<Job> expired) {
        var iterator = waiting.iterator();
        while (iterator.hasNext()) {
            Job job = iterator.next();
            if (job.deadline() > now) continue;
            iterator.remove();
            expired.add(job);
        }
    }

    void expire() {
        List<Job> expired = new ArrayList<>();
        synchronized (this) { removeExpired(clock.millis(), expired); }
        expired.forEach(item -> item.reject(RejectionReason.TIMEOUT));
    }

    @Override public synchronized void start() {
        if (started || closed) return;
        timer.scheduleWithFixedDelay(this::expire, 1, 1, TimeUnit.SECONDS);
        started = true;
    }

    @Override public synchronized boolean isRunning() { return started && !closed; }
    @Override public void stop() { close(); }

    @Override public void close() {
        List<Job> pending;
        synchronized (this) {
            if (closed) return;
            closed = true;
            pending = List.copyOf(waiting);
            waiting.clear();
            timer.shutdown();
            workers.shutdown();
        }
        long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(30);
        pending.forEach(job -> job.reject(RejectionReason.STOPPED));
        try {
            if (!workers.awaitTermination(end - System.nanoTime(), TimeUnit.NANOSECONDS)) workers.shutdownNow();
            if (!timer.awaitTermination(end - System.nanoTime(), TimeUnit.NANOSECONDS)) timer.shutdownNow();
        } catch (InterruptedException interrupted) {
            workers.shutdownNow();
            timer.shutdownNow();
            Thread.currentThread().interrupt();
        }
    }
}

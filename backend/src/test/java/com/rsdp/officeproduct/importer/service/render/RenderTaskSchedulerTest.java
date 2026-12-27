package com.rsdp.officeproduct.importer.service.render;

import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.service.render.RenderTaskScheduler.RejectionReason;
import org.junit.jupiter.api.Test;
import java.time.Clock;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class RenderTaskSchedulerTest {
    private final RenderProperties properties = new RenderProperties();
    private final List<RejectionReason> rejections = new CopyOnWriteArrayList<>();

    private static void await(CountDownLatch latch) {
        try { assertTrue(latch.await(5, TimeUnit.SECONDS)); }
        catch (InterruptedException interrupted) { throw new AssertionError(interrupted); }
    }

    @Test void capsTenModelsAtSixWorkersAndTenWaiting() {
        var entered = new CountDownLatch(6);
        var finish = new CountDownLatch(1);
        var done = new CountDownLatch(16);
        var running = new AtomicInteger();
        var peak = new AtomicInteger();
        try (var scheduler = new RenderTaskScheduler(properties)) {
            Runnable task = () -> {
                peak.accumulateAndGet(running.incrementAndGet(), Math::max);
                entered.countDown();
                await(finish);
                running.decrementAndGet();
                done.countDown();
            };
            try {
                for (int index = 0; index < 16; index++) {
                    assertTrue(scheduler.schedule("model-" + index % 10, "id-" + index, task, rejections::add));
                }
                await(entered);
                assertFalse(scheduler.schedule("extra", "overflow", task, rejections::add));
                assertEquals(List.of(RejectionReason.FULL), rejections);
            } finally { finish.countDown(); }
            await(done);
            assertEquals(6, peak.get());
        }
    }

    @Test void keepsTwoSlotsPerModelAndBypassesBlockedHeadEvenWhenQueueIsFull() {
        properties.getScheduler().setQueueCapacity(3);
        var entered = new CountDownLatch(2);
        var finish = new CountDownLatch(1);
        var other = new CountDownLatch(1);
        var done = new CountDownLatch(5);
        try (var scheduler = new RenderTaskScheduler(properties)) {
            try {
                for (int index = 0; index < 5; index++) {
                    assertTrue(scheduler.schedule("hot", "id-" + index, () -> {
                        entered.countDown();
                        await(finish);
                        done.countDown();
                    }, rejections::add));
                }
                await(entered);
                assertFalse(scheduler.schedule("hot", "overflow", () -> {}, rejections::add));
                assertTrue(scheduler.schedule("other", "free", other::countDown, rejections::add));
                await(other);
                assertEquals(List.of(RejectionReason.FULL), rejections);
            } finally { finish.countDown(); }
            await(done);
        }
    }

    @Test void respectsExplicitModelIdOverrideAndZeroQueueCapacity() {
        var config = new RenderProperties.ModelConfig();
        config.setModelName("upstream");
        config.setModelId("custom");
        config.setMaxConcurrency(4);
        properties.getOpenAi().add(config);
        properties.getScheduler().setQueueCapacity(0);
        var entered = new CountDownLatch(4);
        var finish = new CountDownLatch(1);
        try (var scheduler = new RenderTaskScheduler(properties)) {
            try {
                for (int index = 0; index < 4; index++) {
                    assertTrue(scheduler.schedule("custom", "id-" + index, () -> {
                        entered.countDown();
                        await(finish);
                    }, rejections::add));
                }
                await(entered);
                assertFalse(scheduler.schedule("custom", "overflow", () -> {}, rejections::add));
                assertEquals(List.of(RejectionReason.FULL), rejections);
            } finally { finish.countDown(); }
        }
    }

    @Test void skipsIneligibleQueueHeadAndReleasesQuotaAfterExceptionAndInterrupt() {
        properties.getScheduler().setMaxConcurrency(2);
        properties.getScheduler().setDefaultModelConcurrency(1);
        var finishFirst = new CountDownLatch(1);
        var finishSecond = new CountDownLatch(1);
        var skipped = new CountDownLatch(1);
        var done = new CountDownLatch(2);
        List<String> order = new CopyOnWriteArrayList<>();
        try (var scheduler = new RenderTaskScheduler(properties)) {
            scheduler.schedule("first", "1", () -> {
                await(finishFirst);
                throw new IllegalStateException("simulated");
            }, rejections::add);
            scheduler.schedule("second", "2", () -> {
                await(finishSecond);
                Thread.currentThread().interrupt();
            }, rejections::add);
            for (String id : List.of("3", "4")) {
                scheduler.schedule("first", id, () -> { order.add(id); done.countDown(); }, rejections::add);
            }
            scheduler.schedule("second", "5", skipped::countDown, rejections::add);
            finishSecond.countDown();
            try { await(skipped); }
            finally { finishFirst.countDown(); }
            await(done);
            assertEquals(List.of("3", "4"), order);
            assertTrue(rejections.isEmpty());
        }
    }

    @Test void expiresWaitingTasksWithoutRunningThemAndRejectsPendingJobsOnStop() {
        properties.getScheduler().setDefaultModelConcurrency(1);
        properties.getScheduler().setQueueCapacity(1);
        Clock clock = mock(Clock.class);
        when(clock.millis()).thenReturn(100L);
        var entered = new CountDownLatch(1);
        var finish = new CountDownLatch(1);
        Runnable pending = mock(Runnable.class);
        try (var scheduler = new RenderTaskScheduler(properties, clock)) {
            scheduler.start();
            assertTrue(scheduler.schedule("model", "running", () -> {
                entered.countDown();
                await(finish);
            }, rejections::add));
            await(entered);
            assertTrue(scheduler.schedule("model", "expired", pending, rejections::add));
            when(clock.millis()).thenReturn(900_100L);
            scheduler.expire();
            assertEquals(List.of(RejectionReason.TIMEOUT), rejections);
            assertTrue(scheduler.schedule("model", "pending", pending, reason -> {
                rejections.add(reason);
                finish.countDown();
            }));
            scheduler.stop();
            assertFalse(scheduler.isRunning());
            assertFalse(scheduler.schedule("model", "late", pending, rejections::add));
            assertEquals(List.of(RejectionReason.TIMEOUT, RejectionReason.STOPPED, RejectionReason.STOPPED), rejections);
            verifyNoInteractions(pending);
        }
    }

    @Test void rejectsInvalidLimitsBeforeStartingWorkers() {
        var config = properties.getScheduler();
        config.setMaxConcurrency(1);
        assertThrows(IllegalArgumentException.class, () -> new RenderTaskScheduler(properties));
        config.setMaxConcurrency(6);
        config.setQueueCapacity(-1);
        assertThrows(IllegalArgumentException.class, () -> new RenderTaskScheduler(properties));
        config.setQueueCapacity(10);
        config.setQueueTimeoutSeconds(0);
        assertThrows(IllegalArgumentException.class, () -> new RenderTaskScheduler(properties));
        config.setQueueTimeoutSeconds(900);
        var model = new RenderProperties.ModelConfig();
        model.setModelName("test");
        properties.getMinimax().add(model);
        for (int limit : List.of(0, 7)) {
            model.setMaxConcurrency(limit);
            assertThrows(IllegalArgumentException.class, () -> new RenderTaskScheduler(properties));
        }
    }
}

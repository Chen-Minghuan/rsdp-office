package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.mapper.RenderPreviewMapper;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.Set;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

@Component
@RequiredArgsConstructor
@Slf4j
class DecorRenderMonitor {
    private final RenderPreviewMapper previews;
    private final RenderPreviewService service;
    private final Set<String> active = ConcurrentHashMap.newKeySet();
    private final ThreadPoolExecutor workers = new ThreadPoolExecutor(4,4,0,TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(24),Thread.ofVirtual().name("decor-monitor-",1).factory());

    @Scheduled(fixedDelay = 5000)
    void check() {
        for (var entry : previews.dueDecor(System.currentTimeMillis(),java.time.LocalDateTime.now())) {
            String id = entry.getPreviewId();
            if (!active.add(id)) continue;
            try {
                workers.execute(() -> {
                    try { service.advanceDecor(entry.getProjectId(),id); }
                    catch (RuntimeException failure) {
                        log.warn("Decor status check failed for {} ({})",id,failure.getClass().getSimpleName());
                    } finally { active.remove(id); }
                });
            } catch (RejectedExecutionException busy) {
                active.remove(id);
                break;
            }
        }
    }

    @PreDestroy void stop() { workers.shutdownNow(); }
}

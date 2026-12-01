package com.rsdp.officeproduct.importer.office.product;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.DependsOn;
import org.springframework.stereotype.Service;

import java.util.HashSet;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/** Managed with the backend lifecycle, using a separate worker from review delivery. */
@Slf4j
@Service
@DependsOn("schemaInitializer")
@RequiredArgsConstructor
public class ProductSyncService {
    private final ProductSyncProperties config;
    private final ProductSyncClient client;
    private final ProductSyncStore store;
    private final AtomicBoolean running = new AtomicBoolean();
    private ScheduledExecutorService worker;

    @PostConstruct
    void start() {
        if (!config.isEnabled()) return;
        client.validateConfiguration();
        store.requireLocalActor();
        worker = Executors.newSingleThreadScheduledExecutor(task -> new Thread(task, "office-product-sync"));
        worker.scheduleWithFixedDelay(this::syncOnce, 5_000, config.getDelayMs(), TimeUnit.MILLISECONDS);
    }

    @PreDestroy
    void stop() {
        if (worker != null) worker.shutdownNow();
    }

    public void syncOnce() {
        if (!config.isEnabled() || !running.compareAndSet(false, true)) return;
        boolean started = false;
        try {
            if (!store.beginRun()) return;
            started = true;
            client.verifyWorkspace();
            var seen = new HashSet<String>();
            int applied = 0;
            int attempted = 0;
            boolean failed = false;
            for (int page = 1; page <= 168; page++) {
                var rows = client.page(page);
                if (rows.products() == null || (rows.products().isEmpty() && rows.hasMore())) {
                    throw new ProductSyncClient.SyncException("INVALID_SOURCE_PAGE");
                }
                for (var row : rows.products()) {
                    if (row == null) throw new ProductSyncClient.SyncException("INVALID_SOURCE_PRODUCT");
                    if (!seen.add(row.id()) || !store.needsSync(row.id(), row.revision())) continue;
                    attempted++;
                    try {
                        store.apply(client.snapshot(row.id()));
                        applied++;
                    } catch (RuntimeException error) {
                        String code = code(error);
                        if (code.equals("SOURCE_WORKSPACE_MISMATCH") || code.equals("LOCAL_ACTOR_UNAVAILABLE")
                            || code.equals("SOURCE_HTTP_401") || code.equals("SOURCE_HTTP_403") || code.equals("SOURCE_HTTP_429")
                            || code.startsWith("SOURCE_HTTP_5")
                            || code.equals("SOURCE_UNAVAILABLE") || code.equals("SYNC_INTERRUPTED")) throw error;
                        store.failedProduct(row.id(), code);
                        failed = true;
                        log.warn("商品同步 {} 失败，将重试：{}", row.id(), code);
                    }
                    if (attempted >= 100) break;
                }
                if (!rows.hasMore() || attempted >= 100) break;
                if (page == 168) throw new ProductSyncClient.SyncException("SOURCE_CATALOG_TOO_LARGE");
            }
            client.verifyWorkspace();
            store.finishRun(false, failed ? "PRODUCTS_PENDING_RETRY" : null);
            if (applied > 0) log.info("Office 商品同步完成：{}，写入 {} 件", config.getSource(), applied);
        } catch (RuntimeException error) {
            String code = code(error);
            log.warn("Office 商品同步暂未完成：{}", code);
            if (started) {
                try { store.finishRun(true, code); }
                catch (RuntimeException ignored) { log.warn("商品同步状态暂时无法保存"); }
            }
        } finally { running.set(false); }
    }

    static String code(RuntimeException error) {
        return error instanceof ProductSyncClient.SyncException ? error.getMessage() : "LOCAL_SYNC_FAILED";
    }
}

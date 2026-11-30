package com.rsdp.officeproduct.importer.office.product;

import com.rsdp.officeproduct.importer.common.BusinessException;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.DependsOn;
import org.springframework.core.io.ClassPathResource;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

@Slf4j
@Component
@DependsOn("schemaInitializer")
class LocalProductVectorIndex {
    private static final String PROFILE = LocalProductEmbeddingClient.PROFILE;
    private final JdbcTemplate jdbc;
    private final DataSource dataSource;
    private final LocalProductEmbeddingClient client;
    private final boolean enabled;
    private volatile boolean ready;
    private ScheduledExecutorService scheduler;

    LocalProductVectorIndex(JdbcTemplate jdbc, DataSource dataSource, LocalProductEmbeddingClient client,
                            @Value("${rsdp.local-product-vectors.enabled}") boolean enabled) {
        this.jdbc = jdbc;
        this.dataSource = dataSource;
        this.client = client;
        this.enabled = enabled;
    }

    @PostConstruct
    void initialize() {
        if (!enabled) return;
        if (!client.configured()) {
            log.warn("Office 本地商品向量未启用，缺少编码服务密钥");
            return;
        }
        try (var connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try (var statement = connection.createStatement()) {
                statement.execute("select pg_advisory_xact_lock(hashtext('office-local-product-vectors'))");
            }
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261127_office_local_product_vectors.sql"));
            connection.commit();
            ready = true;
        } catch (Exception error) {
            log.warn("Office 本地商品向量不可用，请检查 Office 数据库的 pgvector 扩展及迁移权限：{}", error.getClass().getSimpleName());
            return;
        }
        scheduler = Executors.newSingleThreadScheduledExecutor(task -> new Thread(task, "office-product-vectors"));
        scheduler.scheduleWithFixedDelay(this::backfillSafely, 5, 5, TimeUnit.SECONDS);
    }

    boolean ready() {
        return ready;
    }

    @PreDestroy
    void stop() {
        if (scheduler != null) scheduler.shutdownNow();
    }

    private void backfillSafely() {
        try {
            backfill();
        } catch (DataAccessException error) {
            log.warn("Office 本地商品向量后台同步暂时失败：{}", error.getClass().getSimpleName());
        }
    }

    private void backfill() {
        jdbc.update("""
            delete from office_product_image_embedding e using office_product_image i
            where e.image_id = i.image_id and i.position is null
            """);
        UUID claim = UUID.randomUUID();
        var jobs = jdbc.query("""
            with pending as (
                select i.image_id, i.content
                from office_product_image i
                left join office_product_image_embedding e on e.image_id = i.image_id and e.profile = ?
                where i.position is not null and e.embedding is null
                  and (e.next_attempt_at is null or e.next_attempt_at <= now())
                order by e.next_attempt_at nulls first, i.image_id
                limit 3 for update of i skip locked
            ), claimed as (
                insert into office_product_image_embedding(image_id, profile, claim_id, next_attempt_at)
                select image_id, ?, ?, now() + interval '3 minutes' from pending
                on conflict (image_id, profile) do update set claim_id = excluded.claim_id, next_attempt_at = excluded.next_attempt_at
                    where office_product_image_embedding.embedding is null and office_product_image_embedding.next_attempt_at <= now()
                returning image_id
            )
            select p.image_id, p.content from pending p join claimed c using (image_id)
            """, (r, i) -> new ImageJob(r.getString(1), r.getBytes(2)), PROFILE, PROFILE, claim);
        for (var job : jobs) embed(job, claim);
    }

    private void embed(ImageJob job, UUID claim) {
        String embedding;
        try {
            embedding = client.image(job.content());
        } catch (BusinessException error) {
            jdbc.update("""
                update office_product_image_embedding set claim_id = null, next_attempt_at = now() + interval '10 minutes'
                where image_id = ? and profile = ? and claim_id = ?
                """, job.id(), PROFILE, claim);
            return;
        }
        jdbc.update("""
            update office_product_image_embedding e set embedding = cast(? as vector), claim_id = null
            from office_product_image i where e.image_id = i.image_id and i.position is not null
              and e.image_id = ? and e.profile = ? and e.claim_id = ?
            """, embedding, job.id(), PROFILE, claim);
    }

    private record ImageJob(String id, byte[] content) {}
}

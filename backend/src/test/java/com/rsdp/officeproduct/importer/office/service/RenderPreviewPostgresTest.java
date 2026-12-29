package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.config.SchemaInitializer;
import com.rsdp.officeproduct.importer.office.entity.RenderPreview;
import com.rsdp.officeproduct.importer.office.mapper.RenderPreviewMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;

import java.time.LocalDateTime;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

/** Uses an isolated real PostgreSQL schema; no application data is read or modified. */
@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class RenderPreviewPostgresTest {
    @Test
    void timingAndAuditSnapshotsSurviveMapperUpdateAndFreshQuery() throws Exception {
        String url=System.getenv("RSDP_TEST_POSTGRES_URL");
        String username=System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER","postgres");
        String password=System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD","");
        var database=new DriverManagerDataSource(url,username,password);
        String schema="render_preview_test_"+UUID.randomUUID().toString().replace("-","");
        try(var connection=database.getConnection();var statement=connection.createStatement()) {
            statement.execute("create schema "+schema);
        }
        try {
            var scoped=new DriverManagerDataSource(url+(url.contains("?")?"&":"?")+"currentSchema="+schema,username,password);
            new SchemaInitializer(scoped).init();
            try (var connection = scoped.getConnection(); var statement = connection.createStatement()) {
                statement.execute("alter table office_render_preview drop column provider_image_url, drop column download_attempts, "
                    + "drop column download_lease_until, drop column next_download_at, drop column download_token");
                var migration = new ClassPathResource("db/migrations/20261227_render_preview_download.sql");
                ScriptUtils.executeSqlScript(connection, migration);
                ScriptUtils.executeSqlScript(connection, migration);
            }
            var configuration=new MybatisConfiguration();configuration.setMapUnderscoreToCamelCase(true);configuration.addMapper(RenderPreviewMapper.class);
            var factory=new MybatisSqlSessionFactoryBean();factory.setDataSource(scoped);factory.setConfiguration(configuration);
            factory.setTransactionFactory(new org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory());
            factory.afterPropertiesSet();
            try(var session=factory.getObject().openSession(true)) {
                RenderPreviewMapper mapper=session.getMapper(RenderPreviewMapper.class);ObjectMapper json=new ObjectMapper();
                RenderPreview entry=new RenderPreview();entry.setPreviewId("RPRE-PERSISTENCE");entry.setProjectId("PROJECT");entry.setZoneId("ROOM");
                entry.setZoneName("会议室");entry.setCanvasRevision(3);entry.setModel("qwen-image-3.0-pro");entry.setStyle("现代办公");entry.setView("ISOMETRIC");
                entry.setInstructions("");entry.setStatus("PENDING");entry.setClientChangeId("CHANGE-PERSISTENCE");entry.setContentHash("a".repeat(64));
                var snapshot = json.createObjectNode();
                snapshot.putObject("zone").put("id", "ROOM");
                var references = snapshot.putObject("renderProductReferences");
                references.putObject("generationTiming").put("requestStartedAt", 1000);
                references.putObject("promptMetadata").put("version", CompiledRenderPrompt.VERSION).put("negativePrompt", " 低清晰度\n");
                entry.setSnapshotJson(snapshot.toString());
                entry.setPrompt(" 保持机位\n图1与图2\n");entry.setProviderBaseUrl("https://example.com");entry.setCreatedAt(LocalDateTime.now());entry.setUpdatedAt(entry.getCreatedAt());
                assertEquals(1,mapper.insert(entry));
                assertTrue(mapper.dueDecor(System.currentTimeMillis(),LocalDateTime.now()).isEmpty());
                var decor = new RenderPreview();
                org.springframework.beans.BeanUtils.copyProperties(entry,decor);
                decor.setPreviewId("RPRE-DECOR");
                decor.setClientChangeId("CHANGE-DECOR");
                decor.setStatus("SUBMITTING");
                decor.setPrompt("");
                var queued=snapshot.deepCopy();
                queued.withObject("/renderProductReferences").put("decorWorkflow","v1");
                queued.withObject("/renderProductReferences/generationTiming").put("deadlineAt",2000);
                decor.setSnapshotJson(queued.toString());
                assertEquals(1,mapper.insert(decor));
                assertTrue(mapper.dueDecor(1999,LocalDateTime.now()).isEmpty());
                assertEquals("RPRE-DECOR",mapper.dueDecor(2000,LocalDateTime.now()).getFirst().getPreviewId());
                decor.setPrompt("最终提示词");
                decor.setReferenceUrl("/uploads/render-previews/plan.png");
                assertEquals(1,mapper.finishPreparation(decor));
                assertEquals(0,mapper.finishPreparation(decor));
                assertEquals(decor.getPrompt(),mapper.byId(decor.getPreviewId()).getPrompt());
                assertEquals(decor.getReferenceUrl(),mapper.byId(decor.getPreviewId()).getReferenceUrl());
                RenderPreview loaded=mapper.byChange("PROJECT","CHANGE-PERSISTENCE");assertNotNull(loaded);
                ObjectNode stored=(ObjectNode)json.readTree(loaded.getSnapshotJson());ObjectNode timing=(ObjectNode)stored.path("renderProductReferences").path("generationTiming");
                timing.put("submitStartedAt",1100).put("submittedAt",1200).put("lastPolledAt",1300).put("failedAt",1400);
                loaded.setSnapshotJson(json.writeValueAsString(stored));loaded.setStatus("FAILED");loaded.setErrorMessage("提交失败");loaded.setUpdatedAt(LocalDateTime.now());
                assertEquals(1,mapper.update(loaded));
                loaded.setSnapshotJson("{}");session.clearCache();
                RenderPreview reread=mapper.byChange("PROJECT","CHANGE-PERSISTENCE");assertNotNull(reread);assertNotSame(loaded,reread);
                assertEquals(entry.getPrompt(), reread.getPrompt());
                assertEquals(references.path("promptMetadata"), json.readTree(reread.getSnapshotJson()).at("/renderProductReferences/promptMetadata"));
                ObjectNode persisted=(ObjectNode)json.readTree(reread.getSnapshotJson()).path("renderProductReferences").path("generationTiming");
                assertEquals(1100,persisted.path("submitStartedAt").asLong());assertEquals(1200,persisted.path("submittedAt").asLong());
                assertEquals(1300,persisted.path("lastPolledAt").asLong());assertEquals(1400,persisted.path("failedAt").asLong());
                assertEquals("FAILED",reread.getStatus());assertEquals("提交失败",reread.getErrorMessage());

                ObjectNode withAudit=(ObjectNode)json.readTree(reread.getSnapshotJson());withAudit.withObject("/renderProductReferences").putObject("qualityAudit").put("status","UNCERTAIN");
                reread.setSnapshotJson(json.writeValueAsString(withAudit));reread.setUpdatedAt(LocalDateTime.now());assertEquals(1,mapper.updateSnapshot(reread));
                reread.setSnapshotJson("{}");session.clearCache();
                assertEquals("UNCERTAIN",json.readTree(mapper.byChange("PROJECT","CHANGE-PERSISTENCE").getSnapshotJson())
                    .path("renderProductReferences").path("qualityAudit").path("status").asText());
            }
            try (var owner = factory.getObject().openSession(false); var contender = factory.getObject().openSession(false)) {
                var mapper = owner.getMapper(RenderPreviewMapper.class);
                var locked = mapper.lock("PROJECT", "RPRE-PERSISTENCE");
                assertEquals(0, locked.getDownloadAttempts());
                locked.setStatus("DOWNLOADING");
                locked.setProviderImageUrl("https://example.com/image?sig=private");
                locked.setDownloadAttempts(2);
                locked.setDownloadToken(UUID.randomUUID().toString());
                locked.setDownloadLeaseUntil(LocalDateTime.now().plusMinutes(2).withNano(0));
                assertEquals(1, mapper.update(locked));
                try (var statement = contender.getConnection().createStatement()) {
                    statement.execute("set local lock_timeout = '250ms'");
                }
                var reader = contender.getMapper(RenderPreviewMapper.class);
                var failure = assertThrows(org.apache.ibatis.exceptions.PersistenceException.class,
                    () -> reader.lock("PROJECT", "RPRE-PERSISTENCE"));
                assertEquals("55P03", ((java.sql.SQLException) failure.getCause()).getSQLState());
                contender.rollback(true);
                owner.commit();
                var loaded = reader.lock("PROJECT", "RPRE-PERSISTENCE");
                assertEquals(locked.getProviderImageUrl(), loaded.getProviderImageUrl());
                assertEquals(locked.getDownloadToken(), loaded.getDownloadToken());
                assertEquals(locked.getDownloadLeaseUntil(), loaded.getDownloadLeaseUntil());
                assertEquals(2, loaded.getDownloadAttempts());
                contender.rollback(true);
            }
        } finally {
            try(var connection=database.getConnection();var statement=connection.createStatement()) {
                statement.execute("drop schema "+schema+" cascade");
            }
        }
    }
}

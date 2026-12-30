package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.config.SchemaInitializer;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.office.dto.CanvasDto;
import com.rsdp.officeproduct.importer.office.dto.RenderPreviewRequest;
import com.rsdp.officeproduct.importer.office.entity.RenderPreview;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.office.mapper.RenderPreviewMapper;
import com.rsdp.officeproduct.importer.service.MiniMaxImageModel;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import com.rsdp.officeproduct.importer.service.render.*;
import org.mockito.ArgumentCaptor;
import org.mybatis.spring.SqlSessionTemplate;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;

import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Uses an isolated real PostgreSQL schema; no application data is read or modified. */
@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class RenderPreviewPostgresTest {
    @Test void queuedJobChecksDesignAndMergesConcurrentLocationUnderLock() throws Exception {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String username = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER","postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD","");
        var database = new DriverManagerDataSource(url,username,password);
        String schema = "render_queue_test_" + UUID.randomUUID().toString().replace("-","");
        try (var connection = database.getConnection(); var statement = connection.createStatement()) {
            statement.execute("create schema " + schema);
            try {
                var scoped = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema,username,password);
                new SchemaInitializer(scoped).init();
                var configuration = new MybatisConfiguration();
                configuration.setMapUnderscoreToCamelCase(true);
                configuration.addMapper(RenderPreviewMapper.class);
                configuration.addMapper(OfficeWorkspaceLockMapper.class);
                var factory = new MybatisSqlSessionFactoryBean();
                factory.setDataSource(scoped);
                factory.setConfiguration(configuration);
                factory.afterPropertiesSet();
                var session = new SqlSessionTemplate(factory.getObject());
                var transactions = new TransactionTemplate(new DataSourceTransactionManager(scoped));
                exerciseQueue(session,transactions);
            } finally { statement.execute("drop schema " + schema + " cascade"); }
        }
    }

    private void exerciseQueue(SqlSessionTemplate session, TransactionTemplate transactions) throws Exception {
        var mapper = session.getMapper(RenderPreviewMapper.class);
        var json = new ObjectMapper().findAndRegisterModules();
        var office = mock(OfficeService.class);
        var canvas = new CanvasDto();
        canvas.setRevision(1);
        var objects = json.readTree("""
            [{"kind":"zone","id":"ROOM","name":"会议室","reviewUnit":"mm","polygon":[[0,0],[5000,0],[5000,4000],[0,4000]]},
            {"kind":"furniture","id":"F1","zoneId":"ROOM","label":"桌","x":500,"y":500,"w":900,"h":600,"rotation":0}]
            """);
        canvas.setObjects(json.convertValue(objects,new com.fasterxml.jackson.core.type.TypeReference<List<Object>>(){}));
        when(office.getCanvas("PROJECT")).thenReturn(canvas);
        var products = mock(RenderProductReferences.class);
        when(products.prepare(any(),any(RenderFurnitureBindings.Prepared.class))).thenReturn(RenderProductReferences.Prepared.empty());
        var audit = mock(RenderProductAuditService.class);
        var files = mock(RenderPreviewFiles.class);
        var assets = new HashMap<String,byte[]>();
        when(files.reference(anyString(),any())).thenAnswer(call -> {
            String name = call.getArgument(0);
            assets.put(name,call.getArgument(1));
            return name;
        });
        when(files.read(anyString())).thenAnswer(call -> assets.getOrDefault(call.getArgument(0),new byte[]{1}));
        when(files.savePngResult(anyString(),any())).thenReturn("/uploads/render-previews/image.png");
        var scheduler = mock(RenderTaskScheduler.class);
        when(scheduler.deadline(anyLong())).thenAnswer(call -> call.<Long>getArgument(0) + 900_000L);
        when(scheduler.schedule(anyString(),anyString(),anyLong(),any(),any())).thenReturn(true);
        var config = new RenderProperties.ModelConfig();
        config.setModelName("mini");
        config.setBaseUrl("https://api.minimax.cn/v1");
        var settings = RenderImageModelRegistry.settings(new MiniMaxImageModel.Factory(json),config);
        var client = mock(RenderImageModel.class);
        when(client.settings()).thenReturn(settings);
        when(client.option()).thenReturn(settings.option());
        when(client.capabilities()).thenReturn(settings.option().capabilities());
        when(client.submit(any())).thenReturn(RenderImageModel.Result.generated("request",new byte[]{1},null));
        var resolver = mock(RenderImageModelResolver.class);
        when(resolver.requestedId("mini")).thenReturn("mini");
        when(resolver.resolve("mini")).thenReturn(client);
        when(resolver.leaseMinutes("mini")).thenReturn(12);
        var service = new RenderPreviewService(office,products,audit,null,null,new RenderLayoutContext(null),
            session.getMapper(OfficeWorkspaceLockMapper.class),mapper,resolver,scheduler,null,files,json,null,
            mock(OfficeProjectAccessService.class),transactions,null,null);
        var input = new RenderPreviewRequest();
        input.setModel("mini"); input.setCanvasRevision(1); input.setZoneId("ROOM"); input.setView("AUTO");
        input.setExpectedSnapshot(RenderPreviewScene.snapshot(objects,"ROOM"));
        input.setClientChangeId("first");
        String id = service.create("PROJECT",input).path("previewId").asText();
        var worker = ArgumentCaptor.forClass(Runnable.class);
        verify(scheduler).schedule(eq("mini"),eq(id),anyLong(),worker.capture(),any());
        var entered = new CountDownLatch(1);
        var resume = new CountDownLatch(1);
        when(audit.audit(any(),any(),anyList(),any(),any(),any(),anyBoolean())).thenAnswer(call -> {
            entered.countDown();
            assertTrue(resume.await(10,TimeUnit.SECONDS));
            return json.createObjectNode().put("status","PASS");
        });
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var running = executor.submit(worker.getValue());
            try {
                assertTrue(entered.await(10,TimeUnit.SECONDS));
                worker.getValue().run();
                transactions.executeWithoutResult(status -> {
                    var current = mapper.lock("PROJECT",id);
                    assertEquals("SUCCEEDED",current.getStatus());
                    ObjectNode updated;
                    try { updated = json.readValue(current.getSnapshotJson(),ObjectNode.class); }
                    catch (com.fasterxml.jackson.core.JsonProcessingException invalid) { throw new AssertionError(invalid); }
                    updated.withObject("/renderProductReferences").putObject("locationRun").put("id","new-batch");
                    current.setSnapshotJson(updated.toString());
                    assertEquals(1,mapper.updateSnapshot(current));
                });
            } finally { resume.countDown(); }
            running.get(10,TimeUnit.SECONDS);
        }
        var refs = json.readTree(mapper.byId(id).getSnapshotJson()).path("renderProductReferences");
        assertEquals("new-batch",refs.at("/locationRun/id").asText());
        assertEquals("PASS",refs.at("/qualityAudit/status").asText());
        input.setClientChangeId("second");
        var second = service.create("PROJECT",input).path("previewId").asText();
        verify(scheduler).schedule(eq("mini"),eq(second),anyLong(),worker.capture(),any());
        canvas.setObjects(List.of());
        worker.getValue().run();
        worker.getValue().run();
        assertEquals("FAILED",mapper.byId(second).getStatus());
        verify(client,times(1)).submit(any());
    }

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

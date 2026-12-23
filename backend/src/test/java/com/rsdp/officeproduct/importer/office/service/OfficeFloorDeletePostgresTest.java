package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.config.SchemaInitializer;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.mapper.FloorPlanAnalysisMapper;
import com.rsdp.officeproduct.importer.mapper.FloorPlanRoomMapper;
import com.rsdp.officeproduct.importer.mapper.FloorPlanSceneRevisionMapper;
import com.rsdp.officeproduct.importer.mapper.ImageAssetsMapper;
import com.rsdp.officeproduct.importer.mapper.OfficeUserMapper;
import com.rsdp.officeproduct.importer.mapper.SpaceTemplateMapper;
import com.rsdp.officeproduct.importer.mapper.spatial.FloorPlanCalibrationMapper;
import com.rsdp.officeproduct.importer.mapper.spatial.FloorPlanConfirmationMapper;
import com.rsdp.officeproduct.importer.mapper.spatial.FloorPlanDesignRevisionMapper;
import com.rsdp.officeproduct.importer.mapper.spatial.FloorPlanDesignSceneMapper;
import com.rsdp.officeproduct.importer.mapper.spatial.FloorPlanDocumentMapper;
import com.rsdp.officeproduct.importer.mapper.spatial.FloorPlanOperationReceiptMapper;
import com.rsdp.officeproduct.importer.mapper.spatial.FloorPlanPageMapper;
import com.rsdp.officeproduct.importer.mapper.spatial.FloorPlanSourceSceneMapper;
import com.rsdp.officeproduct.importer.office.controller.OfficeProjectController;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectMemberMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProposalConfirmationMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import com.rsdp.officeproduct.importer.office.mapper.RenderPreviewMapper;
import com.rsdp.officeproduct.importer.office.product.LocalOfficeProductCatalog;
import com.rsdp.officeproduct.importer.service.CadParseClient;
import com.rsdp.officeproduct.importer.service.FloorPlanDesignCorrectionService;
import com.rsdp.officeproduct.importer.service.FloorPlanDimensionService;
import com.rsdp.officeproduct.importer.service.FloorPlanService;
import com.rsdp.officeproduct.importer.service.SpaceFunctionalZoneClassifier;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import com.rsdp.officeproduct.importer.service.VisionRecognitionClient;
import com.rsdp.officeproduct.importer.service.spatial.SpatialGeometryService;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 删除楼层时新增清理语句的真实数据库验证。
 * 覆盖：效果图/空间模板按楼层删除、方案确认按楼层删除（先 retired 再硬删后楼层行可删）、
 * 遗留空间链路按 scene_id 的批量删除语句在 Postgres 下可执行。
 */
@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class OfficeFloorDeletePostgresTest {
    @Test void floorCleanupStatementsClearRelatedRowsAndUnblockFloorDelete() throws Exception {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String user = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        var database = new DriverManagerDataSource(url, user, password);
        String schema = "floor_delete_" + UUID.randomUUID().toString().replace("-", "");
        try (var connection = database.getConnection(); var statement = connection.createStatement()) {
            statement.execute("create schema " + schema);
        }
        try {
            var scoped = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, user, password);
            try (var connection = scoped.getConnection(); var statement = connection.createStatement()) {
                statement.execute("""
                    create table office_design_floor (
                        floor_id varchar(64) primary key, project_id varchar(64) not null,
                        name text not null, sort_order int default 0, reference_images text,
                        created_at timestamp default now(), updated_at timestamp default now())
                    """);
                // 方案确认对楼层行的 FK 与生产一致（无级联），验证先删确认行后楼层可删。
                statement.execute("""
                    create table office_proposal_confirmation (
                        confirmation_id varchar(64) primary key, floor_id varchar(64) not null
                            references office_design_floor(floor_id),
                        canvas_revision int, fingerprint text, snapshot_json jsonb,
                        confirmed_by varchar(64), confirmed_at timestamp default now(), retired boolean default false)
                    """);
                statement.execute("""
                    create table office_render_preview (
                        preview_id varchar(64) primary key, project_id varchar(64) not null, zone_id varchar(64),
                        status varchar(32), created_at timestamp default now(), updated_at timestamp default now())
                    """);
                statement.execute("""
                    create table office_space_template (
                        template_id varchar(64) primary key, project_id varchar(64) not null,
                        name text, client_change_id varchar(64), created_at timestamp default now())
                    """);
                statement.execute("""
                    create table floor_plan_design_revision (
                        scene_id varchar(64) not null, revision bigint not null, parent_revision bigint,
                        client_change_id varchar(64), action varchar(64), snapshot_json jsonb,
                        created_by varchar(64), created_at timestamp default now(),
                        primary key (scene_id, revision))
                    """);
                statement.execute("""
                    create table floor_plan_calibration (
                        scene_id varchar(64) not null, calibration_revision bigint not null, page_id varchar(64),
                        reference_points jsonb, reference_length_mm numeric, mm_per_source_unit numeric,
                        source_to_world jsonb, basis text, status varchar(32),
                        created_by varchar(64), created_at timestamp default now(),
                        primary key (scene_id, calibration_revision))
                    """);
                statement.execute("""
                    create table floor_plan_operation_receipt (
                        receipt_id bigserial primary key, actor_id varchar(64), scope_key varchar(128),
                        client_change_id varchar(64), action varchar(64), request_hash varchar(128),
                        http_status int, response_json jsonb, scene_id varchar(64), scene_revision bigint,
                        created_at timestamp default now())
                    """);
                statement.execute("""
                    insert into office_design_floor(floor_id, project_id, name) values ('OFLR-DEL', 'OPRJ-1', '二层')
                    """);
                statement.execute("""
                    insert into office_proposal_confirmation(confirmation_id, floor_id, snapshot_json)
                    values ('OCFM-DEL', 'OFLR-DEL', '{}'::jsonb)
                    """);
                statement.execute("""
                    insert into office_render_preview(preview_id, project_id, zone_id, status)
                    values ('ORPV-DEL', 'OFLR-DEL', 'ZONE-1', 'succeeded')
                    """);
                statement.execute("""
                    insert into office_space_template(template_id, project_id, name)
                    values ('OTPL-DEL', 'OFLR-DEL', '模板')
                    """);
                statement.execute("""
                    insert into floor_plan_design_revision(scene_id, revision) values ('OSCN-DEL', 1)
                    """);
                statement.execute("""
                    insert into floor_plan_calibration(scene_id, calibration_revision) values ('OSCN-DEL', 1)
                    """);
                statement.execute("""
                    insert into floor_plan_operation_receipt(scene_id, scene_revision) values ('OSCN-DEL', 1)
                    """);
            }
            var configuration = new MybatisConfiguration();
            configuration.setMapUnderscoreToCamelCase(true);
            configuration.addMapper(RenderPreviewMapper.class);
            configuration.addMapper(SpaceTemplateMapper.class);
            configuration.addMapper(OfficeProposalConfirmationMapper.class);
            configuration.addMapper(FloorPlanDesignRevisionMapper.class);
            configuration.addMapper(FloorPlanCalibrationMapper.class);
            configuration.addMapper(FloorPlanOperationReceiptMapper.class);
            var factory = new MybatisSqlSessionFactoryBean();
            factory.setConfiguration(configuration);
            factory.setDataSource(scoped);
            factory.afterPropertiesSet();
            try (var session = factory.getObject().openSession(true)) {
                String floorId = "OFLR-DEL";
                List<String> sceneIds = List.of("OSCN-DEL");
                assertEquals(1, session.getMapper(FloorPlanOperationReceiptMapper.class).deleteBySceneIds(sceneIds));
                assertEquals(1, session.getMapper(FloorPlanCalibrationMapper.class).deleteBySceneIds(sceneIds));
                assertEquals(1, session.getMapper(FloorPlanDesignRevisionMapper.class).deleteBySceneIds(sceneIds));
                assertEquals(1, session.getMapper(RenderPreviewMapper.class).deleteByProject(floorId));
                assertEquals(1, session.getMapper(SpaceTemplateMapper.class).deleteByProject(floorId));
                assertEquals(1, session.getMapper(OfficeProposalConfirmationMapper.class).deleteByFloor(floorId));

                // 确认行删除后，楼层行的 FK 不再阻止删除。
                try (var connection = scoped.getConnection(); var statement = connection.createStatement()) {
                    assertEquals(1, statement.executeUpdate("delete from office_design_floor where floor_id = 'OFLR-DEL'"));
                    var counts = statement.executeQuery("""
                        select
                          (select count(*) from office_proposal_confirmation) +
                          (select count(*) from office_render_preview) +
                          (select count(*) from office_space_template) +
                          (select count(*) from floor_plan_design_revision) +
                          (select count(*) from floor_plan_calibration) +
                          (select count(*) from floor_plan_operation_receipt) as remaining
                        """);
                    assertTrue(counts.next());
                    assertEquals(0, counts.getLong("remaining"));
                }
            }
        } finally {
            try (var connection = database.getConnection(); var statement = connection.createStatement()) {
                statement.execute("drop schema " + schema + " cascade");
            }
        }
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void defaultInitializationDeletesEmptyFloorThroughApiWithOrWithoutLegacyTables(boolean legacyTablesExist) throws Exception {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String user = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        var database = new DriverManagerDataSource(url, user, password);
        String schema = "floor_delete_init_" + UUID.randomUUID().toString().replace("-", "");
        try (var connection = database.getConnection(); var statement = connection.createStatement()) {
            statement.execute("create schema " + schema);
        }
        try {
            var scoped = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, user, password);
            if (legacyTablesExist) {
                // 模拟仍有旧空间表的库：默认启动初始化必须兼容既有结构并安全重放。
                try (var connection = scoped.getConnection()) {
                    ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/schema.sql"));
                    ScriptUtils.executeSqlScript(connection,
                        new ClassPathResource("db/migrations/V20261014__spatial_scene_initial.sql"));
                    ScriptUtils.executeSqlScript(connection,
                        new ClassPathResource("db/migrations/V20261015__space_template.sql"));
                }
            }
            var initializer = new SchemaInitializer(scoped);
            initializer.init();
            try (var connection = scoped.getConnection(); var statement = connection.createStatement()) {
                try (var tables = statement.executeQuery("""
                    select to_regclass('floor_plan_design_scene') is not null
                       and to_regclass('floor_plan_document') is not null
                       and to_regclass('office_space_template') is not null
                    """)) {
                    assertTrue(tables.next());
                    assertTrue(tables.getBoolean(1), "默认初始化必须创建完整的空间场景与空间模板表");
                }
                statement.execute("insert into office_design_project(project_id, name) values ('OPRJ-INIT', '新库删除回归')");
                statement.execute("""
                    insert into office_design_floor(floor_id, project_id, name)
                    values ('OFLR-INIT-A', 'OPRJ-INIT', '一层'), ('OFLR-INIT-B', 'OPRJ-INIT', '二层')
                    """);
            }

            // 模拟重复启动：迁移可重放，且不能清空初始化的业务数据。
            initializer.init();
            try (var connection = scoped.getConnection(); var statement = connection.createStatement();
                 var rows = statement.executeQuery("""
                     select (select count(*) from office_design_project where project_id = 'OPRJ-INIT') as projects,
                            (select count(*) from office_design_floor where project_id = 'OPRJ-INIT') as floors
                     """)) {
                assertTrue(rows.next());
                assertEquals(1, rows.getLong("projects"));
                assertEquals(2, rows.getLong("floors"));
            }

            var configuration = new MybatisConfiguration();
            configuration.setMapUnderscoreToCamelCase(true);
            configuration.addMapper(OfficeDesignProjectMapper.class);
            configuration.addMapper(OfficeDesignFloorMapper.class);
            configuration.addMapper(OfficeWorkspaceLockMapper.class);
            configuration.addMapper(FloorPlanAnalysisMapper.class);
            configuration.addMapper(FloorPlanDesignSceneMapper.class);
            configuration.addMapper(FloorPlanDocumentMapper.class);
            configuration.addMapper(RenderPreviewMapper.class);
            configuration.addMapper(SpaceTemplateMapper.class);
            configuration.addMapper(OfficeCartMapper.class);
            configuration.addMapper(OfficeCanvasMapper.class);
            configuration.addMapper(OfficeProposalConfirmationMapper.class);
            var factory = new MybatisSqlSessionFactoryBean();
            factory.setConfiguration(configuration);
            factory.setDataSource(scoped);
            factory.afterPropertiesSet();
            var sqlSession = new SqlSessionTemplate(factory.getObject());

            // 删除链路实际触达的 Mapper 使用真实 SQL；空数据下不进入的子表分支及外围依赖使用 mock。
            var service = new OfficeProjectService(sqlSession.getMapper(OfficeDesignProjectMapper.class),
                sqlSession.getMapper(OfficeDesignFloorMapper.class),
                mock(OfficeProjectMemberMapper.class), mock(OfficeProjectTeamService.class), mock(OfficeUserMapper.class),
                mock(OfficeProjectAccessService.class), mock(OfficeAuditService.class), mock(OfficeProjectActivityWriter.class), new ObjectMapper(),
                sqlSession.getMapper(OfficeCartMapper.class),
                new QuotationCatalog(mock(RsdpCatalogGateway.class), mock(LocalOfficeProductCatalog.class),
                    mock(OfficeCatalogLinks.class), mock(SharedCatalogService.class), mock(OfficePricingService.class)), mock(SharedCatalogService.class),
                sqlSession.getMapper(OfficeProposalConfirmationMapper.class),
                sqlSession.getMapper(OfficeCanvasMapper.class),
                sqlSession.getMapper(OfficeWorkspaceLockMapper.class),
                sqlSession.getMapper(RenderPreviewMapper.class),
                sqlSession.getMapper(SpaceTemplateMapper.class),
                sqlSession.getMapper(FloorPlanAnalysisMapper.class),
                mock(FloorPlanRoomMapper.class), mock(FloorPlanSceneRevisionMapper.class),
                sqlSession.getMapper(FloorPlanDocumentMapper.class),
                mock(FloorPlanPageMapper.class), mock(FloorPlanSourceSceneMapper.class),
                sqlSession.getMapper(FloorPlanDesignSceneMapper.class),
                mock(FloorPlanDesignRevisionMapper.class), mock(FloorPlanCalibrationMapper.class),
                mock(FloorPlanConfirmationMapper.class), mock(FloorPlanOperationReceiptMapper.class),
                mock(ApplicationEventPublisher.class), mock(OfficeWorkspaceMapper.class));

            var mvc = MockMvcBuilders.standaloneSetup(new OfficeProjectController(service)).build();
            assertUploadWaitsForFloorDeletion(scoped, sqlSession, mvc);

            try (var connection = scoped.getConnection(); var statement = connection.createStatement();
                 var rows = statement.executeQuery("select floor_id from office_design_floor where project_id = 'OPRJ-INIT'")) {
                assertTrue(rows.next());
                assertEquals("OFLR-INIT-A", rows.getString(1));
                assertFalse(rows.next(), "两层项目删除一个空楼层后必须保留另一层");
            }
        } finally {
            try (var connection = database.getConnection(); var statement = connection.createStatement()) {
                statement.execute("drop schema " + schema + " cascade");
            }
        }
    }

    private void assertUploadWaitsForFloorDeletion(DriverManagerDataSource scoped, SqlSessionTemplate sqlSession,
                                                   MockMvc mvc) throws Exception {
        var assets = mock(ImageAssetsMapper.class);
        var recognition = new FloorPlanService(sqlSession.getMapper(FloorPlanAnalysisMapper.class),
            sqlSession.getMapper(OfficeDesignFloorMapper.class), mock(OfficeProjectAccessService.class),
            mock(FloorPlanRoomMapper.class), mock(FloorPlanSceneRevisionMapper.class), assets,
            mock(CadParseClient.class), mock(VisionRecognitionClient.class), mock(FloorPlanDimensionService.class),
            mock(FloorPlanDesignCorrectionService.class), new ObjectMapper(), new SpatialGeometryService(), mock(SpaceFunctionalZoneClassifier.class));
        var transactions = new TransactionTemplate(new DataSourceTransactionManager(scoped));
        var jdbc = new JdbcTemplate(scoped);
        var uploadPid = new CompletableFuture<Integer>();
        var deletedFloor = "OFLR-INIT-B";
        try (var thread = Executors.newSingleThreadExecutor()) {
            var upload = transactions.execute(tx -> {
                assertDoesNotThrow(() -> mvc.perform(delete(
                        "/api/v1/office/projects/{projectId}/floors/{floorId}", "OPRJ-INIT", deletedFloor))
                    .andExpect(status().isOk()));
                // 此时删除已执行但事务尚未提交，另一个连接还看得到楼层的旧行。
                var task = thread.submit(() -> assertThrows(BusinessException.class, () ->
                    transactions.execute(uploadTx -> {
                        jdbc.execute("set local lock_timeout = '8s'");
                        uploadPid.complete(jdbc.queryForObject("select pg_backend_pid()", Integer.class));
                        return recognition.beginBackground(
                            new MockMultipartFile("image", "floor.png", "image/png", new byte[]{1}),
                            deletedFloor, "楼层图纸", "http://test", 1);
                    })).getMessage());
                int pid = assertDoesNotThrow(() -> uploadPid.get(5, TimeUnit.SECONDS));
                boolean blocked = false;
                for (int attempt = 0; attempt < 100 && !task.isDone(); attempt++) {
                    blocked = Boolean.TRUE.equals(jdbc.queryForObject(
                        "select cardinality(pg_blocking_pids(?)) > 0", Boolean.class, pid));
                    if (blocked) break;
                    assertDoesNotThrow(() -> Thread.sleep(20));
                }
                assertTrue(blocked, "同楼层上传必须等待删除事务释放行锁");
                return task;
            });
            assertNotNull(upload);
            assertEquals("楼层不存在，请先创建项目和楼层", upload.get(10, TimeUnit.SECONDS));
            verifyNoInteractions(assets);
            assertEquals(0L, jdbc.queryForObject(
                "select count(*) from floor_plan_analysis where project_id = ?", Long.class, deletedFloor));
        }
    }
}

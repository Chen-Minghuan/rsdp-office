package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.mapper.FloorPlanAnalysisMapper;
import com.rsdp.officeproduct.importer.mapper.FloorPlanRoomMapper;
import com.rsdp.officeproduct.importer.mapper.FloorPlanSceneRevisionMapper;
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
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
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
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 末层保护的并发回归（真实 PostgreSQL，双连接）。
 * 项目仅剩两层时并发删除两个不同楼层：项目级 advisory lock 必须串行化两个事务，
 * 后到者在锁内重新计数并拒绝删除——恰好一个成功，项目最终剩余一层。
 * 修复前（计数在锁外、锁 key 为楼层 ID）两个请求会都通过校验，把项目删成零层。
 */
@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class OfficeFloorDeleteConcurrencyPostgresTest {

    @Test void concurrentDeletesOfLastTwoFloorsLeaveExactlyOne() throws Exception {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String user = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        var database = new DriverManagerDataSource(url, user, password);
        String schema = "floor_delete_conc_" + UUID.randomUUID().toString().replace("-", "");
        try (var connection = database.getConnection(); var statement = connection.createStatement()) {
            statement.execute("create schema " + schema);
        }
        try {
            var scoped = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, user, password);
            try (var connection = scoped.getConnection(); var statement = connection.createStatement()) {
                // deleteFloor 无条件触达的最小表集；条件分支（识别/图纸子表）为空不执行，无需建表。
                statement.execute("""
                    create table office_design_floor (
                        floor_id varchar(64) primary key, project_id varchar(64) not null,
                        name text not null, sort_order int default 0,
                        space_mode varchar(32) not null default 'UNDECIDED', reference_images text,
                        created_at timestamp default now(), updated_at timestamp default now())
                    """);
                statement.execute("create table floor_plan_analysis (analysis_id varchar(64) primary key, project_id varchar(64), deleted_at timestamp)");
                statement.execute("create table floor_plan_design_scene (scene_id varchar(64) primary key, project_id varchar(64))");
                statement.execute("create table floor_plan_document (asset_id varchar(64) primary key, project_id varchar(64))");
                statement.execute("create table office_render_preview (preview_id varchar(64) primary key, project_id varchar(64))");
                statement.execute("create table office_space_template (template_id varchar(64) primary key, project_id varchar(64))");
                statement.execute("create table office_cart (line_id varchar(64) primary key, project_id varchar(64))");
                statement.execute("create table office_canvas (canvas_id bigint primary key, project_id varchar(64))");
                statement.execute("create table office_room_scheme (scheme_id varchar(64) primary key, floor_id varchar(64))");
                statement.execute("""
                    create table office_proposal_confirmation (
                        confirmation_id varchar(64) primary key, floor_id varchar(64), retired boolean default false)
                    """);
                statement.execute("""
                    insert into office_design_floor(floor_id, project_id, name)
                    values ('OFLR-A', 'OPRJ-CONC', '一层'), ('OFLR-B', 'OPRJ-CONC', '二层')
                    """);
            }

            var configuration = new MybatisConfiguration();
            configuration.setMapUnderscoreToCamelCase(true);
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

            OfficeDesignProjectMapper projectMapper = mock(OfficeDesignProjectMapper.class);
            when(projectMapper.selectById(anyString())).thenAnswer(call -> {
                var project = new OfficeDesignProject();
                project.setProjectId(call.getArgument(0));
                return project;
            });
            // 删除链路无条件触达的 Mapper 走真实 SQL；条件分支（子表为空不执行）与权限/审计等外围依赖用 mock。
            var service = new OfficeProjectService(projectMapper,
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

            String projectId = "OPRJ-CONC";
            // 控制连接预先持有项目级 advisory lock，保证两个删除线程都阻塞在 lockProject 上、形成真实争用后再放行。
            var control = scoped.getConnection();
            control.setAutoCommit(false);
            try (var lock = control.prepareStatement("SELECT pg_advisory_xact_lock(hashtextextended(?, 73001))")) {
                lock.setString(1, projectId);
                lock.execute();
            }
            var txTemplate = new TransactionTemplate(new DataSourceTransactionManager(scoped));
            var ready = new CountDownLatch(2);
            var start = new CountDownLatch(1);
            var pool = Executors.newFixedThreadPool(2);
            var futures = new ArrayList<Future<String>>();
            try {
                for (String floorId : List.of("OFLR-A", "OFLR-B")) {
                    futures.add(pool.submit(() -> {
                        ready.countDown();
                        start.await();
                        try {
                            txTemplate.execute(status -> {
                                service.deleteFloor(projectId, floorId);
                                return null;
                            });
                            return "ok";
                        } catch (BusinessException rejected) {
                            return rejected.getMessage();
                        }
                    }));
                }
                assertTrue(ready.await(10, TimeUnit.SECONDS), "删除线程未能就绪");
                start.countDown();
                Thread.sleep(800); // 等两个线程都阻塞在项目锁上
                control.commit(); // 释放项目锁：两个事务串行进入临界区，后到者在锁内重新计数
                var results = new ArrayList<String>();
                for (var future : futures) {
                    results.add(future.get(30, TimeUnit.SECONDS));
                }
                assertEquals(1, Collections.frequency(results, "ok"), "恰好一个删除成功: " + results);
                assertEquals(1, Collections.frequency(results, "项目至少需要保留一个楼层"),
                    "另一个删除必须被末层保护拒绝: " + results);
                try (var connection = scoped.getConnection(); var statement = connection.createStatement();
                     var count = statement.executeQuery("select count(*) from office_design_floor where project_id = 'OPRJ-CONC'")) {
                    assertTrue(count.next());
                    assertEquals(1, count.getLong(1), "项目必须恰好剩余一个楼层");
                }
            } finally {
                pool.shutdownNow();
                control.close();
            }
        } finally {
            try (var connection = database.getConnection(); var statement = connection.createStatement()) {
                statement.execute("drop schema " + schema + " cascade");
            }
        }
    }
}

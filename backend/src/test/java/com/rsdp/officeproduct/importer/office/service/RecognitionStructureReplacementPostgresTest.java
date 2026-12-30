package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.CanvasCartTransaction;
import com.rsdp.officeproduct.importer.office.dto.CanvasDto;
import com.rsdp.officeproduct.importer.office.dto.CartItemDto;
import com.rsdp.officeproduct.importer.office.dto.SaveCanvasRequest;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectSpaceMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.office.product.LocalOfficeProductCatalog;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class RecognitionStructureReplacementPostgresTest {
    private static final String PROJECT = "OPRJ-STRUCT-REPLACE";
    private static final String FLOOR_1 = "OFLR-STRUCT-1";
    private static final String FLOOR_2 = "OFLR-STRUCT-2";
    private final ObjectMapper json = new ObjectMapper();

    @Test
    void recognitionReplacementReplacesOnlyCurrentFloorStructureAndRollsBackOnFailure() throws Exception {
        withDatabase((jdbc, service, floorModes) -> {
            List<String> firstNames = List.of("总经理办公室", "前台", "接待区", "办公区", "品茗区", "展示台", "新型材料展示",
                "新型材料介绍", "公司简介", "新型材料未来发展方向", "茶水柜", "打印柜", "储物柜", "木格栅");
            CanvasDto firstCanvas = service.saveCanvas(drawing(FLOOR_1, 1, null, firstNames));
            service.saveCanvas(drawing(FLOOR_2, 1, null, List.of("二层会议室")));

            jdbc.update("""
                insert into office_project_space(space_id, project_id, floor_id, name, sort_order, functional_zone)
                values (?, ?, ?, ?, 99, 'FUNC:OTHER')
                """, "OSP-STALE-MANUAL", PROJECT, FLOOR_1, "树上手动规划间");
            assertEquals(15, structureRows(jdbc, FLOOR_1).size());

            List<String> secondNames = List.of("总经理办公室", "前台", "大厅", "茶水间", "会议室", "打印间", "项目部", "行政部",
                "财务部", "吧台", "文化墙", "背景墙", "端景", "暗门", "洽谈室");
            var secondRequest = withStructureReplacement(jdbc, recognitionRequest(FLOOR_1, secondNames, "B2")
                .withBase(firstCanvas));
            var secondCanvas = service.saveCanvasAndCart(FLOOR_1,
                new CanvasCartTransaction(secondRequest, List.of(), List.of())).canvas();
            assertTreeMatchesCanvas(jdbc, FLOOR_1, secondCanvas, secondNames);
            assertEquals("DRAWING_RECOGNITION", jdbc.queryForObject(
                "select space_mode from office_design_floor where floor_id = ?", String.class, FLOOR_1));
            assertEquals(List.of("二层会议室"), structureRows(jdbc, FLOOR_2).stream().map(TreeRow::name).toList());

            List<String> thirdNames = List.of("大厅", "茶水间", "会议室", "打印间", "项目部", "行政部", "财务部", "吧台");
            var thirdRequest = withStructureReplacement(jdbc, recognitionRequest(FLOOR_1, thirdNames, "B3")
                .withBase(secondCanvas));
            var thirdCanvas = service.saveCanvasAndCart(FLOOR_1,
                new CanvasCartTransaction(thirdRequest, List.of(), List.of())).canvas();
            assertTreeMatchesCanvas(jdbc, FLOOR_1, thirdCanvas, thirdNames);
            assertEquals(List.of("二层会议室"), structureRows(jdbc, FLOOR_2).stream().map(TreeRow::name).toList());

            jdbc.execute("alter table office_cart add constraint reject_replace_line check (line_id <> 'REJECTED-LINE')");
            var fourthRequest = withStructureReplacement(jdbc, recognitionRequest(FLOOR_1,
                List.of("新大厅", "新前台", "新会议室"), "B4").withBase(thirdCanvas));
            var rejectedCart = new CartItemDto();
            rejectedCart.setProjectId(FLOOR_1);
            rejectedCart.setLineId("REJECTED-LINE");
            rejectedCart.setZoneId("B4-1");
            rejectedCart.setZoneName("新大厅");
            rejectedCart.setProductId("P-REJECTED");
            rejectedCart.setQty(1);
            assertThrows(DataIntegrityViolationException.class, () -> service.saveCanvasAndCart(FLOOR_1,
                new CanvasCartTransaction(fourthRequest, List.of(), List.of(rejectedCart))));
            jdbc.execute("alter table office_cart drop constraint reject_replace_line");

            assertEquals(thirdCanvas.getRevision(), service.getCanvas(FLOOR_1).getRevision());
            assertTreeMatchesCanvas(jdbc, FLOOR_1, thirdCanvas, thirdNames);
        });
    }

    @Test
    void structureReplacementRequiresAtomicRecognitionTransactionAndNonManualFloor() throws Exception {
        withDatabase((jdbc, service, floorModes) -> {
            CanvasDto base = service.saveCanvas(drawing(FLOOR_1, 1, null, List.of("原空间")));

            var nonTransaction = withStructureReplacement(jdbc, recognitionRequest(FLOOR_1, List.of("误替换"), "N1").withBase(base));
            assertThrows(BusinessException.class, () -> service.saveCanvas(nonTransaction));
            assertEquals(List.of("原空间"), structureRows(jdbc, FLOOR_1).stream().map(TreeRow::name).toList());

            jdbc.update("update office_design_floor set space_mode = 'DOCUMENT_MANUAL' where floor_id = ?", FLOOR_1);
            var manualFloor = withStructureReplacement(jdbc, recognitionRequest(FLOOR_1, List.of("手画楼层误替换"), "N2").withBase(base));
            assertThrows(BusinessException.class, () -> service.saveCanvasAndCart(FLOOR_1,
                new CanvasCartTransaction(manualFloor, List.of(), List.of())));
            assertEquals(List.of("原空间"), structureRows(jdbc, FLOOR_1).stream().map(TreeRow::name).toList());
            assertEquals(base.getRevision(), service.getCanvas(FLOOR_1).getRevision());

            floorModes.resetMode(FLOOR_1);
            jdbc.update("update office_design_floor set space_mode = 'DRAWING_RECOGNITION' where floor_id = ?", FLOOR_1);
            var manualZoneRequest = withStructureReplacement(jdbc, recognitionRequest(FLOOR_1, List.of("普通手画空间"), "N3").withBase(base));
            manualZoneRequest.getObjects().forEach(item -> {
                ((Map<?, ?>) item).remove("source");
                ((Map<?, ?>) item).remove("sourceAnalysisId");
            });
            assertThrows(BusinessException.class, () -> service.saveCanvasAndCart(FLOOR_1,
                new CanvasCartTransaction(manualZoneRequest, List.of(), List.of())));
            assertEquals(List.of("原空间"), structureRows(jdbc, FLOOR_1).stream().map(TreeRow::name).toList());
        });
    }

    @Test
    void rejectsConcurrentPlanningChangesAndRestoresExactRowsOnUndoAndRedo() throws Exception {
        withDatabase((jdbc, service, floorModes) -> {
            CanvasDto base = service.saveCanvas(drawing(FLOOR_1, 1, null, List.of("原会议室")));
            var request = withStructureReplacement(jdbc, recognitionRequest(FLOOR_1, List.of("新会议室"), "NEXT").withBase(base));

            jdbc.update("""
                insert into office_project_space(space_id, project_id, floor_id, name, sort_order, functional_zone)
                values ('PENDING-ROOM', ?, ?, '同事预留间', 4, 'FUNC:MEETING')
                """, PROJECT, FLOOR_1);
            jdbc.update("update office_design_project set space_structure_revision = space_structure_revision + 1 where project_id = ?", PROJECT);
            assertEquals(409, assertThrows(BusinessException.class, () ->
                service.saveCanvasAndCart(FLOOR_1, new CanvasCartTransaction(request, List.of(), List.of()))).getCode());
            assertEquals(base.getCanvasVersion(), service.getCanvas(FLOOR_1).getCanvasVersion());
            assertEquals(List.of("原会议室", "同事预留间"), structureRows(jdbc, FLOOR_1).stream().map(TreeRow::name).toList());

            request.setExpectedStructureRevision(structureRevision(jdbc));
            var replaced = service.saveCanvasAndCart(FLOOR_1, new CanvasCartTransaction(request, List.of(), List.of()));
            var before = replaced.structureChange().previousSpaces();
            var after = replaced.structureChange().currentSpaces();
            assertEquals("PENDING-ROOM", before.getLast().spaceId());
            var undo = historyRequest(replaced.canvas(), base, new CanvasCartTransaction.StructureRestore(after, before));
            var undone = service.saveCanvasAndCart(FLOOR_1, new CanvasCartTransaction(undo, List.of(), List.of()));
            assertEquals(before, undone.structureChange().currentSpaces());
            assertEquals(new TreeRow("同事预留间", null), structureRows(jdbc, FLOOR_1).getLast());

            var redo = historyRequest(undone.canvas(), replaced.canvas(), new CanvasCartTransaction.StructureRestore(before, after));
            var redone = service.saveCanvasAndCart(FLOOR_1, new CanvasCartTransaction(redo, List.of(), List.of()));
            assertEquals(after, redone.structureChange().currentSpaces());
            assertTreeMatchesCanvas(jdbc, FLOOR_1, redone.canvas(), List.of("新会议室"));

            jdbc.update("update office_project_space set sort_order = 7 where floor_id = ?", FLOOR_1);
            var staleUndo = historyRequest(redone.canvas(), base, new CanvasCartTransaction.StructureRestore(after, before));
            assertEquals(409, assertThrows(BusinessException.class, () ->
                service.saveCanvasAndCart(FLOOR_1, new CanvasCartTransaction(staleUndo, List.of(), List.of()))).getCode());
            assertEquals(redone.canvas().getCanvasVersion(), service.getCanvas(FLOOR_1).getCanvasVersion());
        });
    }

    private static SaveCanvasRequest historyRequest(CanvasDto current, CanvasDto historical, CanvasCartTransaction.StructureRestore restore) {
        var request = recognitionRequest(FLOOR_1, List.of(), "HISTORY").withBase(current);
        request.setObjects(historical.getObjects());
        request.setFiles(historical.getFiles());
        request.setRestoreStructure(restore);
        return request;
    }

    private static SaveCanvasRequest drawing(String floorId, int revision, String token, List<String> names) {
        var request = new SaveCanvasRequest();
        request.setProjectId(floorId);
        request.setRevision(revision);
        request.setSchemeToken(token);
        request.setMode("overview");
        request.setFiles(List.of());
        request.setObjects(batchObjects("Z", names));
        return request;
    }

    private static RequestDraft recognitionRequest(String floorId, List<String> names, String prefix) {
        return new RequestDraft(floorId, names, prefix);
    }

    private record RequestDraft(String floorId, List<String> names, String prefix) {
        SaveCanvasRequest withBase(CanvasDto base) {
            var request = new SaveCanvasRequest();
            request.setProjectId(floorId);
            request.setRevision(base.getRevision() + 1);
            request.setSchemeToken(base.getSchemeToken());
            request.setMode("overview");
            request.setFiles(List.of());
            request.setExpectedCanvasRevision(base.getRevision());
            request.setExpectedCanvasVersion(base.getCanvasVersion());
            request.setObjects(batchObjects(prefix, names));
            return request;
        }
    }

    private static List<Object> batchObjects(String prefix, List<String> names) {
        List<Object> zones = new ArrayList<>();
        for (int index = 0; index < names.size(); index++) {
            Map<String, Object> zone = new HashMap<>();
            zone.put("id", prefix + "-" + (index + 1));
            zone.put("kind", "zone");
            zone.put("name", names.get(index));
            zone.put("source", "recognition");
            zone.put("sourceAnalysisId", "ANALYSIS-" + prefix);
            zone.put("displayCategory", "FUNC:OTHER");
            zone.put("x", index * 5000);
            zone.put("y", 0);
            zone.put("w", 4000);
            zone.put("h", 3000);
            zones.add(zone);
        }
        return zones;
    }

    private static SaveCanvasRequest withStructureReplacement(JdbcTemplate jdbc, SaveCanvasRequest request) {
        request.setReplaceStructureSpaces(true);
        request.setExpectedStructureRevision(structureRevision(jdbc));
        return request;
    }

    private static int structureRevision(JdbcTemplate jdbc) {
        return jdbc.queryForObject("select space_structure_revision from office_design_project where project_id = ?", Integer.class, PROJECT);
    }

    private record TreeRow(String name, String canvasZoneId) {}

    private static List<TreeRow> structureRows(JdbcTemplate jdbc, String floorId) {
        return jdbc.query("select name, canvas_zone_id from office_project_space where floor_id = ? order by sort_order, space_id",
            (rs, index) -> new TreeRow(rs.getString("name"), rs.getString("canvas_zone_id")), floorId);
    }

    private static void assertTreeMatchesCanvas(JdbcTemplate jdbc, String floorId, CanvasDto canvas, List<String> expectedNames) {
        var rows = structureRows(jdbc, floorId);
        assertEquals(expectedNames.size(), rows.size(), "结构树空间数量必须与本次识别一致");
        assertEquals(new HashSet<>(expectedNames), rows.stream().map(TreeRow::name).collect(Collectors.toSet()), "结构树名称必须等于本次识别结果");
        Set<String> expectedCanvasIds = canvas.getObjects().stream()
            .map(item -> ((Map<?, ?>) item).get("id")).map(String::valueOf).collect(Collectors.toSet());
        assertTrue(rows.stream().allMatch(row -> row.canvasZoneId() != null), "替换后的结构空间必须全部绑定当前画布空间");
        assertEquals(expectedCanvasIds, rows.stream().map(TreeRow::canvasZoneId).collect(Collectors.toSet()));
    }

    private interface DatabaseCheck {
        void run(JdbcTemplate jdbc, OfficeService service, SpaceFloorModeService floorModes) throws Exception;
    }

    private void withDatabase(DatabaseCheck check) throws Exception {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String user = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        String schema = "structure_replace_" + UUID.randomUUID().toString().replace("-", "");
        var database = new JdbcTemplate(new DriverManagerDataSource(url, user, password));
        database.execute("create schema " + schema);
        try {
            var scoped = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, user, password);
            var jdbc = new JdbcTemplate(scoped);
            createTables(jdbc);

            var configuration = new MybatisConfiguration();
            configuration.setMapUnderscoreToCamelCase(true);
            configuration.addMapper(OfficeCanvasMapper.class);
            configuration.addMapper(OfficeCartMapper.class);
            configuration.addMapper(OfficeWorkspaceLockMapper.class);
            configuration.addMapper(OfficeProjectSpaceMapper.class);
            configuration.addMapper(OfficeDesignFloorMapper.class);
            configuration.addMapper(OfficeDesignProjectMapper.class);
            var factory = new MybatisSqlSessionFactoryBean();
            factory.setConfiguration(configuration);
            factory.setDataSource(scoped);
            factory.afterPropertiesSet();
            var session = new SqlSessionTemplate(factory.getObject());
            var tx = new DataSourceTransactionManager(scoped);

            var locks = session.getMapper(OfficeWorkspaceLockMapper.class);
            var projectService = mock(OfficeProjectService.class);
            var access = mock(OfficeProjectAccessService.class);
            var floorMapper = session.getMapper(OfficeDesignFloorMapper.class);
            var floorModes = new SpaceFloorModeService(floorMapper);
            var synchronizer = new SpaceStructureCanvasSynchronizer(floorMapper, session.getMapper(OfficeProjectSpaceMapper.class),
                session.getMapper(OfficeDesignProjectMapper.class), session.getMapper(OfficeCanvasMapper.class),
                session.getMapper(OfficeCartMapper.class), projectService, locks, json, floorModes);
            var rawService = new OfficeService(locks, projectService, access, session.getMapper(OfficeCanvasMapper.class),
                session.getMapper(OfficeCartMapper.class), mock(RsdpCatalogGateway.class), mock(SharedCatalogService.class),
                mock(OfficeCatalogLinks.class), json, mock(LocalOfficeProductCatalog.class), synchronizer);
            var proxy = new ProxyFactory(rawService);
            proxy.setProxyTargetClass(true);
            proxy.addAdvice(new TransactionInterceptor(tx, new AnnotationTransactionAttributeSource()));
            var service = (OfficeService) proxy.getProxy();

            check.run(jdbc, service, floorModes);
        } finally {
            database.execute("drop schema " + schema + " cascade");
        }
    }

    private static void createTables(JdbcTemplate jdbc) {
        jdbc.execute("create table office_design_project (project_id varchar(64) primary key, space_structure_revision integer default 0, updated_at timestamp)");
        jdbc.execute("""
            create table office_design_floor (
              floor_id varchar(64) primary key, project_id varchar(64) not null, name varchar(200),
              sort_order integer, space_mode varchar(32), reference_images text, created_at timestamp, updated_at timestamp)
            """);
        jdbc.execute("""
            create table office_canvas (
              canvas_id bigserial primary key, project_id varchar(64) not null, revision integer not null,
              scheme_token varchar(64), mode text, design_zone_id varchar(64), objects_json jsonb not null,
              files_json jsonb, blank boolean default false, created_at timestamp)
            """);
        jdbc.execute("""
            create table office_cart (
              line_id varchar(64) primary key, project_id varchar(64), zone_id varchar(64), zone_name varchar(255),
              product_id varchar(64), qty integer, created_at timestamp, updated_at timestamp)
            """);
        jdbc.execute("""
            create table office_project_space (
              space_id varchar(64) primary key, project_id varchar(64) not null, floor_id varchar(64) not null,
              zone_id varchar(64), functional_zone varchar(64), name varchar(200) not null, sort_order integer,
              canvas_zone_id varchar(128), created_at timestamp, updated_at timestamp)
            """);
        jdbc.execute("create table office_project_space_zone (zone_id varchar(64) primary key, project_id varchar(64), floor_id varchar(64))");
        jdbc.execute("create table office_space_category_rule (project_id varchar(64), name varchar(64), generation varchar(64), available boolean)");
        jdbc.execute("create unique index uk_space_name_test on office_project_space(project_id, floor_id, lower(name))");
        jdbc.execute("create table office_proposal_confirmation (confirmation_id varchar(64) primary key, floor_id varchar(64), retired boolean)");
        jdbc.update("insert into office_design_project(project_id, space_structure_revision) values (?, 0)", PROJECT);
        jdbc.update("insert into office_design_floor(floor_id, project_id, name, sort_order, space_mode) values (?, ?, '1F', 1, 'UNDECIDED')", FLOOR_1, PROJECT);
        jdbc.update("insert into office_design_floor(floor_id, project_id, name, sort_order, space_mode) values (?, ?, '2F', 2, 'UNDECIDED')", FLOOR_2, PROJECT);
    }
}

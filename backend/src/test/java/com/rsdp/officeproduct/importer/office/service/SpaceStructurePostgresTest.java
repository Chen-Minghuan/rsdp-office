package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.CanvasCartTransaction;
import com.rsdp.officeproduct.importer.office.dto.CanvasDto;
import com.rsdp.officeproduct.importer.office.dto.CreateOfficeFloorRequest;
import com.rsdp.officeproduct.importer.office.dto.CreateOfficeProjectRequest;
import com.rsdp.officeproduct.importer.office.dto.SaveCanvasRequest;
import com.rsdp.officeproduct.importer.office.dto.SpaceStructureDto;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.support.EncodedResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Connection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE, properties = "rsdp.auth.enabled=false")
@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class SpaceStructurePostgresTest {
    private static final String SCHEMA = "space_structure_" + UUID.randomUUID().toString().replace("-", "");
    private static final String URL = System.getenv("RSDP_TEST_POSTGRES_URL");
    private static final String USER = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
    private static final String PASSWORD = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        new JdbcTemplate(new DriverManagerDataSource(URL, USER, PASSWORD)).execute("create schema " + SCHEMA);
        registry.add("spring.datasource.url", () -> URL + (URL.contains("?") ? "&" : "?") + "currentSchema=" + SCHEMA);
        registry.add("spring.datasource.username", () -> USER);
        registry.add("spring.datasource.password", () -> PASSWORD);
    }

    @AfterAll
    static void removeSchema() {
        new JdbcTemplate(new DriverManagerDataSource(URL, USER, PASSWORD)).execute("drop schema if exists " + SCHEMA + " cascade");
    }

    @Autowired private OfficeProjectService projects;
    @Autowired private OfficeService canvas;
    @Autowired private SpaceStructureService structure;
    @Autowired private OfficeWorkspaceLockMapper locks;
    @Autowired private PlatformTransactionManager transactions;
    @Autowired private JdbcTemplate jdbc;

    @Test
    void treeRenameRejectsStaleCanvasAndPreservesGeometry() {
        Fixture fixture = fixture("空间树改名");
        CanvasDto base = canvas.saveCanvas(drawing(fixture.floorId(), 1, null, "原名"));
        var initial = structure.get(fixture.projectId());
        structure.save(fixture.projectId(), rename(initial, "树内新名称"));

        var stale = drawing(fixture.floorId(), base.getRevision() + 1, base.getSchemeToken(), "原名");
        assertEquals(409, assertThrows(BusinessException.class, () -> canvas.saveCanvas(stale)).getCode());

        var saved = canvas.getCanvas(fixture.floorId());
        assertEquals("树内新名称", ((Map<?, ?>) saved.getObjects().getFirst()).get("name"));
        assertEquals(4000, ((Map<?, ?>) saved.getObjects().getFirst()).get("w"));
        assertNotEquals(base.getSchemeToken(), saved.getSchemeToken());
        assertEquals("树内新名称", onlySpace(structure.get(fixture.projectId())).name());
    }

    @Test
    void canvasBatchRenameAppliesFinalNamesAndSupportsUndoAndSwaps() {
        Fixture fixture = fixture("画布批量改名");
        var base = canvas.saveCanvas(twoRooms(fixture, 1, null, "会议室", "北区-会议室"));
        var initialTree = structure.get(fixture.projectId());

        var renamed = saveBatch(fixture, base, "北区-会议室", "北区-北区-会议室");
        assertRoomNames(fixture, renamed, "北区-会议室", "北区-北区-会议室");
        assertEquals(initialTree.revision() + 1, structure.get(fixture.projectId()).revision());

        var undone = saveBatch(fixture, renamed, "会议室", "北区-会议室");
        assertRoomNames(fixture, undone, "会议室", "北区-会议室");

        var swapped = saveBatch(fixture, undone, "北区-会议室", "会议室");
        assertRoomNames(fixture, swapped, "北区-会议室", "会议室");
    }

    @Test
    void invalidBatchNamesLeaveCanvasAndTreeAtOriginalRevision() {
        Fixture fixture = fixture("画布批量改名回滚");
        String original = "长".repeat(180);
        var base = canvas.saveCanvas(twoRooms(fixture, 1, null, original, "会议室"));
        var initialTree = structure.get(fixture.projectId());

        var collision = assertThrows(BusinessException.class, () -> saveBatch(fixture, base, "会议室", "会议室"));
        assertEquals(409, collision.getCode());
        assertTrue(collision.getMessage().contains("已存在"));
        assertRoomNames(fixture, base, original, "会议室");

        var tooLong = assertThrows(BusinessException.class,
            () -> saveBatch(fixture, base, "北".repeat(40) + "-" + original, "北-会议室"));
        assertTrue(tooLong.getMessage().contains("200"));
        assertRoomNames(fixture, base, original, "会议室");
        assertEquals(initialTree.revision(), structure.get(fixture.projectId()).revision());

        String atLimit = "北".repeat(19) + "-" + original;
        var accepted = saveBatch(fixture, base, atLimit, "北-会议室");
        assertRoomNames(fixture, accepted, atLimit, "北-会议室");
    }

    @Test
    void projectCategoriesArchiveAcrossFloorsAndRejectOldAssignmentsAfterRecreation() {
        var project = fixture("自定义分类跨楼层");
        var other = fixture("独立项目");
        var floor = new CreateOfficeFloorRequest();
        floor.setName("2F");
        String secondFloor = projects.addFloor(project.projectId(), floor).getFloorId();
        String name = "灵活协作区";
        var original = canvas.saveCanvas(categorizedRoom(project.floorId(), 1, name, null));
        canvas.saveCanvas(categorizedRoom(secondFloor, 1, name, null));
        canvas.saveCanvas(categorizedRoom(other.floorId(), 1, name, null));
        var available = projects.listSpaceCategories(project.projectId());
        assertEquals(1, available.size());
        assertEquals(name, available.getFirst().name());
        assertEquals("#506AC0", available.getFirst().color());

        var archived = projects.setSpaceCategoryAvailable(project.projectId(), name, false);
        assertFalse(archived.available());
        assertNotNull(archived.generation());
        assertEquals(archived, projects.setSpaceCategoryAvailable(project.projectId(), name, false));
        var displayed = canvas.getCanvas(project.floorId());
        assertEquals(original.getRevision(), displayed.getRevision());
        assertEquals("MEETING_ROOM", firstRoom(displayed).get("zoneType"));
        assertEquals(4000, firstRoom(displayed).get("w"));
        assertNull(firstRoom(displayed).get("displayCategory"));
        assertNull(firstRoom(canvas.getCanvas(secondFloor)).get("displayCategory"));
        assertEquals("CUSTOM:" + name, firstRoom(canvas.getCanvas(other.floorId())).get("displayCategory"));
        assertEquals("CUSTOM:" + name, jdbc.queryForObject(
            "SELECT objects_json->0->>'displayCategory' FROM office_canvas WHERE project_id = ?", String.class, project.floorId()));

        var recreated = projects.setSpaceCategoryAvailable(project.projectId(), name, true);
        assertTrue(recreated.available());
        assertEquals(archived.generation(), recreated.generation());
        assertNull(firstRoom(canvas.saveCanvas(categorizedRoom(project.floorId(), 2, name, null))).get("displayCategory"));
        assertEquals("CUSTOM:" + name, firstRoom(canvas.saveCanvas(categorizedRoom(project.floorId(), 3, name, recreated.generation()))).get("displayCategory"));
        assertNull(firstRoom(canvas.getCanvas(secondFloor)).get("displayCategory"));
    }

    @Test
    void legacySpaceCategoriesAreSharedAndCannotBypassArchival() {
        var project = fixture("旧版分类");
        var floor = new CreateOfficeFloorRequest();
        floor.setName("2F");
        String secondFloor = projects.addFloor(project.projectId(), floor).getFloorId();
        String name = "员工";
        var saved = canvas.saveCanvas(categorizedRoom(secondFloor, 1, name, null));
        jdbc.update("""
            UPDATE office_canvas SET objects_json = jsonb_set(
                objects_json #- '{0,displayCategory}' #- '{0,displayCategoryColor}', '{0,spaceCategory}', to_jsonb(cast(? as text)))
            WHERE project_id = ?
            """, name, secondFloor);
        assertEquals(List.of(name), projects.listSpaceCategories(project.projectId()).stream().map(rule -> rule.name()).toList());
        var room = firstRoom(canvas.getCanvas(secondFloor));
        assertEquals("CUSTOM:" + name, room.get("displayCategory"));
        assertEquals("MEETING_ROOM", room.get("zoneType"));
        assertEquals(saved.getRevision(), canvas.getCanvas(secondFloor).getRevision());
        assertEquals(name, jdbc.queryForObject(
            "SELECT objects_json->0->>'spaceCategory' FROM office_canvas WHERE project_id = ?", String.class, secondFloor));

        projects.setSpaceCategoryAvailable(project.projectId(), name, false);
        var recreated = projects.setSpaceCategoryAvailable(project.projectId(), name, true);
        assertNotNull(recreated.generation());
        assertNull(firstRoom(canvas.getCanvas(secondFloor)).get("displayCategory"));
        var oldDraft = drawing(secondFloor, 2, saved.getSchemeToken(), "样本会议室");
        oldDraft.setObjects(List.of(Map.of("id", "CZ-1", "kind", "zone", "name", "样本会议室", "zoneType", "MEETING_ROOM",
            "x", 0, "y", 0, "w", 4000, "h", 3000, "spaceCategory", name)));
        var filtered = firstRoom(canvas.saveCanvas(oldDraft));
        assertNull(filtered.get("displayCategory"));
        assertFalse(filtered.containsKey("spaceCategory"));
        assertNull(projects.setSpaceCategoryAvailable(project.projectId(), "全新分类", true).generation());
    }

    @Test
    void renameProjectCategoryUpdatesRulesSpacesAndCanvases() {
        var project = fixture("功能分区改名");
        var other = fixture("独立改名项目");
        String oldName = "展陈区";
        String newName = "展陈展示区";
        var before = canvas.saveCanvas(categorizedRoom(project.floorId(), 1, oldName, null));
        canvas.saveCanvas(categorizedRoom(other.floorId(), 1, oldName, null));

        var renamed = projects.renameSpaceCategory(project.projectId(), oldName, newName);
        assertEquals(newName, renamed.name());
        assertTrue(renamed.available());
        assertEquals("#506AC0", renamed.color());
        assertEquals(List.of(newName), projects.listSpaceCategories(project.projectId()).stream()
            .filter(rule -> rule.available()).map(rule -> rule.name()).toList());
        assertTrue(projects.listSpaceCategories(project.projectId()).stream()
            .anyMatch(rule -> oldName.equals(rule.name()) && !rule.available()));
        var latest = canvas.getCanvas(project.floorId());
        assertEquals(before.getRevision() + 1, latest.getRevision());
        assertNotEquals(before.getSchemeToken(), latest.getSchemeToken());
        var stale = categorizedRoom(project.floorId(), latest.getRevision(), oldName, null);
        stale.setSchemeToken(before.getSchemeToken());
        assertEquals(409, assertThrows(BusinessException.class, () -> canvas.saveCanvas(stale)).getCode());
        var room = firstRoom(canvas.getCanvas(project.floorId()));
        assertEquals("CUSTOM:" + newName, room.get("displayCategory"));
        assertEquals("#506AC0", room.get("displayCategoryColor"));
        assertEquals("CUSTOM:" + oldName, firstRoom(canvas.getCanvas(other.floorId())).get("displayCategory"));
        assertEquals("CUSTOM:" + newName, jdbc.queryForObject(
            "SELECT functional_zone FROM office_project_space WHERE floor_id = ? ORDER BY sort_order LIMIT 1",
            String.class, project.floorId()));

        assertTrue(assertThrows(BusinessException.class,
            () -> projects.renameSpaceCategory(project.projectId(), newName, "办公区")).getMessage().contains("重名"));
        projects.setSpaceCategoryAvailable(project.projectId(), "运营区", true);
        assertTrue(assertThrows(BusinessException.class,
            () -> projects.renameSpaceCategory(project.projectId(), newName, "运营区")).getMessage().contains("已存在"));
        assertEquals(newName, projects.listSpaceCategories(project.projectId()).stream()
            .filter(rule -> rule.available() && !rule.name().equals("运营区")).findFirst().orElseThrow().name());
    }

    @Test
    void flattenedOldDraftDoesNotUnbindLegacyZones() {
        var fixture = fixture("旧楼层保留分区");
        var original = structure.get(fixture.projectId());
        var legacy = new SpaceStructureDto.Zone(null, "旧分区", "#ACBDEF", 0, List.of(
            new SpaceStructureDto.Space(null, "房间甲", 0, null),
            new SpaceStructureDto.Space(null, "房间乙", 1, null)));
        var seeded = structure.save(fixture.projectId(), new SpaceStructureDto(fixture.projectId(), original.revision(),
            List.of(new SpaceStructureDto.Floor(fixture.floorId(), "1F", 0, List.of(legacy), List.of()))));
        var zone = seeded.floors().getFirst().zones().getFirst();
        var first = zone.spaces().getFirst();
        var second = zone.spaces().getLast();
        var saved = structure.save(fixture.projectId(), draft(seeded, List.of(
            new SpaceStructureDto.Space(first.spaceId(), "房间甲更名", 0, null), second), List.of()));
        var retained = saved.floors().getFirst().zones().getFirst();
        assertEquals(zone.zoneId(), retained.zoneId());
        assertEquals(List.of("房间甲更名", "房间乙"), retained.spaces().stream().map(SpaceStructureDto.Space::name).toList());
        assertTrue(saved.floors().getFirst().ungroupedSpaces().isEmpty());
    }

    @Test
    void restoredCategoryGenerationIsSavedWithStructureAndCanvas() {
        var fixture = fixture("分区代次联动");
        String name = "展陈区";
        projects.setSpaceCategoryAvailable(fixture.projectId(), name, false);
        var base = canvas.saveCanvas(drawing(fixture.floorId(), 1, null, "样本会议室"));
        var tree = structure.get(fixture.projectId());
        var updated = new SpaceStructureDto.Space(onlySpace(tree).spaceId(), "样本会议室", 0, null, "CUSTOM:" + name);
        var request = draft(tree, List.of(updated), List.of());
        var rejected = new SpaceStructureDto(request.projectId(), request.revision(),
            request.floors(), List.of(), List.of(), List.of(), List.of("无效保存中的新分区"));
        assertEquals(409, assertThrows(BusinessException.class, () -> structure.save(fixture.projectId(), rejected)).getCode());
        assertTrue(projects.listSpaceCategories(fixture.projectId()).stream()
            .noneMatch(rule -> rule.name().equals("无效保存中的新分区")));
        var saved = structure.save(fixture.projectId(), new SpaceStructureDto(request.projectId(), request.revision(),
            request.floors(), List.of(), List.of(), List.of(), List.of(name)));
        var space = onlySpace(saved);
        assertNotNull(space.functionalZoneGeneration());
        assertEquals("CUSTOM:" + name, space.functionalZone());
        var latest = canvas.getCanvas(fixture.floorId());
        var room = firstRoom(latest);
        assertEquals("CUSTOM:" + name, room.get("displayCategory"));
        assertEquals(space.functionalZoneGeneration(), room.get("displayCategoryGeneration"));
        assertNotEquals(base.getSchemeToken(), latest.getSchemeToken());
    }

    @Test
    void treeWaitsForCanvasBeforeReadingRevisionOrWritingRows() throws Exception {
        Fixture fixture = fixture("空间并发改名");
        CanvasDto base = canvas.saveCanvas(drawing(fixture.floorId(), 1, null, "原名"));
        var initial = structure.get(fixture.projectId());
        try (var pool = Executors.newSingleThreadExecutor()) {
            var tx = new TransactionTemplate(transactions);
            var pending = tx.execute(status -> {
                locks.lockWorkspace(fixture.floorId());
                jdbc.execute("set local lock_timeout = '5s'");
                var treeSave = pool.submit(() -> assertThrows(BusinessException.class,
                    () -> structure.save(fixture.projectId(), rename(initial, "旧树名称"))));
                awaitTreeWaitingForFloor();
                canvas.saveCanvas(drawing(fixture.floorId(), 2, base.getSchemeToken(), "画布新名称"));
                return treeSave;
            });
            assertEquals(409, pending.get(8, TimeUnit.SECONDS).getCode());
        }
        var latest = structure.get(fixture.projectId());
        assertTrue(latest.revision() > initial.revision());
        assertEquals("画布新名称", onlySpace(latest).name());
    }

    @Test
    void boundSpaceUsesCanvasDeletionAndUnboundNameCanBeReused() {
        Fixture fixture = fixture("空间删除");
        var base = canvas.saveCanvas(drawing(fixture.floorId(), 1, null, "A"));
        var tree = structure.get(fixture.projectId());
        var bound = onlySpace(tree);
        assertEquals(409, assertThrows(BusinessException.class, () -> structure.save(fixture.projectId(),
            draft(tree, List.of(), List.of(bound.spaceId())))).getCode());
        assertEquals(bound.spaceId(), onlySpace(structure.get(fixture.projectId())).spaceId());

        var clear = drawing(fixture.floorId(), 2, base.getSchemeToken(), "A");
        clear.setObjects(List.of());
        clear.setExpectedCanvasRevision(base.getRevision());
        canvas.saveCanvasAndCart(fixture.floorId(), new CanvasCartTransaction(clear, List.of(), List.of()));
        var unbound = structure.get(fixture.projectId());
        assertNull(onlySpace(unbound).canvasZoneId());
        var withSecond = structure.save(fixture.projectId(), draft(unbound, List.of(onlySpace(unbound),
            new SpaceStructureDto.Space(null, "B", 1, null)), List.of()));
        var second = withSecond.floors().getFirst().ungroupedSpaces().stream()
            .filter(space -> "B".equals(space.name())).findFirst().orElseThrow();
        var replaced = structure.save(fixture.projectId(), draft(withSecond,
            List.of(new SpaceStructureDto.Space(second.spaceId(), "A", 0, null)), List.of(bound.spaceId())));
        assertEquals("A", onlySpace(replaced).name());
        assertEquals(second.spaceId(), onlySpace(replaced).spaceId());
    }

    @Test
    void rerunningModeMigrationAfterResetPreservesReselection() {
        Fixture fixture = fixture("重置空间模式");
        var initial = structure.get(fixture.projectId());
        structure.save(fixture.projectId(), draft(initial,
            List.of(new SpaceStructureDto.Space(null, "文档空间", 0, null)), List.of()));
        assertEquals("DOCUMENT_MANUAL", structure.get(fixture.projectId()).floors().getFirst().spaceMode());
        canvas.resetProjectData(fixture.floorId());

        jdbc.execute((Connection connection) -> {
            ScriptUtils.executeSqlScript(connection, new EncodedResource(new ClassPathResource("db/migrations/20261215_floor_space_mode.sql")),
                false, false, "--", ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            return null;
        });
        var reset = structure.get(fixture.projectId());
        assertEquals("UNDECIDED", reset.floors().getFirst().spaceMode());
        assertEquals("文档空间", onlySpace(reset).name());
        canvas.saveCanvas(drawing(fixture.floorId(), 1, null, "识别空间"));
        assertEquals("DRAWING_RECOGNITION", structure.get(fixture.projectId()).floors().getFirst().spaceMode());
    }

    private void awaitTreeWaitingForFloor() {
        var observer = new JdbcTemplate(new DriverManagerDataSource(URL, USER, PASSWORD));
        for (int attempt = 0; attempt < 100; attempt++) {
            var waiting = observer.queryForObject("""
                select count(*) from pg_stat_activity
                where wait_event = 'advisory' and query like 'SELECT 1 FROM pg_advisory_xact_lock(%'
                """, Integer.class);
            if (waiting != null && waiting > 0) return;
            try {
                Thread.sleep(30);
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                fail(error);
            }
        }
        fail("空间树请求未等待楼层锁");
    }

    private Fixture fixture(String name) {
        var floor = new CreateOfficeFloorRequest();
        floor.setName("1F");
        var create = new CreateOfficeProjectRequest();
        create.setName(name);
        create.setFloors(List.of(floor));
        var project = projects.createProject(create);
        return new Fixture(project.getProjectId(), project.getFloors().getFirst().getFloorId());
    }

    private static SaveCanvasRequest drawing(String floorId, int revision, String token, String name) {
        var save = new SaveCanvasRequest();
        save.setProjectId(floorId);
        save.setRevision(revision);
        save.setSchemeToken(token);
        save.setMode("overview");
        save.setFiles(List.of());
        save.setObjects(List.of(Map.of("id", "CZ-1", "kind", "zone", "name", name,
            "source", "recognition", "x", 0, "y", 0, "w", 4000, "h", 3000)));
        return save;
    }

    private static SaveCanvasRequest twoRooms(Fixture fixture, int revision, String token, String first, String second) {
        var request = drawing(fixture.floorId(), revision, token, first);
        request.setObjects(List.of(request.getObjects().getFirst(), Map.of("id", "CZ-2", "kind", "zone", "name", second,
            "source", "recognition", "x", 5000, "y", 0, "w", 4000, "h", 3000)));
        return request;
    }

    private static SaveCanvasRequest categorizedRoom(String floorId, int revision, String name, String generation) {
        var request = drawing(floorId, revision, null, "样本会议室");
        var room = new HashMap<String, Object>();
        ((Map<?, ?>) request.getObjects().getFirst()).forEach((key, value) -> room.put((String) key, value));
        room.put("zoneType", "MEETING_ROOM");
        room.put("displayCategory", "CUSTOM:" + name);
        room.put("displayCategoryColor", "#506AC0");
        if (generation != null) room.put("displayCategoryGeneration", generation);
        request.setObjects(List.of(room));
        return request;
    }

    private static Map<?, ?> firstRoom(CanvasDto canvas) {
        return (Map<?, ?>) canvas.getObjects().getFirst();
    }

    private CanvasDto saveBatch(Fixture fixture, CanvasDto base, String first, String second) {
        var request = twoRooms(fixture, base.getRevision() + 1, base.getSchemeToken(), first, second);
        request.setExpectedCanvasRevision(base.getRevision());
        return canvas.saveCanvasAndCart(fixture.floorId(), new CanvasCartTransaction(request, List.of(), List.of())).canvas();
    }

    private void assertRoomNames(Fixture fixture, CanvasDto expected, String first, String second) {
        var saved = canvas.getCanvas(fixture.floorId());
        assertEquals(expected.getRevision(), saved.getRevision());
        assertEquals(expected.getSchemeToken(), saved.getSchemeToken());
        assertEquals(List.of(first, second), saved.getObjects().stream().map(item -> ((Map<?, ?>) item).get("name")).toList());
        var spaces = structure.get(fixture.projectId()).floors().getFirst().ungroupedSpaces();
        assertEquals(List.of("CZ-1", "CZ-2"), spaces.stream().map(SpaceStructureDto.Space::canvasZoneId).toList());
        assertEquals(List.of(first, second), spaces.stream().map(SpaceStructureDto.Space::name).toList());
    }

    private static SpaceStructureDto rename(SpaceStructureDto tree, String name) {
        var space = onlySpace(tree);
        return draft(tree, List.of(new SpaceStructureDto.Space(space.spaceId(), name, 0, space.canvasZoneId())), List.of());
    }

    private static SpaceStructureDto draft(SpaceStructureDto tree, List<SpaceStructureDto.Space> spaces, List<String> deletes) {
        var floor = tree.floors().getFirst();
        return new SpaceStructureDto(tree.projectId(), tree.revision(),
            List.of(new SpaceStructureDto.Floor(floor.floorId(), floor.floorName(), 0, List.of(), spaces)),
            List.of(), List.of(), deletes);
    }

    private static SpaceStructureDto.Space onlySpace(SpaceStructureDto tree) {
        var spaces = tree.floors().getFirst().ungroupedSpaces();
        assertEquals(1, spaces.size());
        return spaces.getFirst();
    }

    private record Fixture(String projectId, String floorId) {}
}

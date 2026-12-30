package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.CreateOfficeFloorRequest;
import com.rsdp.officeproduct.importer.office.dto.OfficeFloorDto;
import com.rsdp.officeproduct.importer.office.dto.SpaceStructureDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeCanvas;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.entity.OfficeProjectSpace;
import com.rsdp.officeproduct.importer.office.entity.OfficeProjectSpaceZone;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectSpaceMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectSpaceZoneMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class SpaceStructureServiceTest {
    private static final String PROJECT_ID = "OPRJ-1";
    private static final String F1 = "OFLR-1";
    private static final String F2 = "OFLR-2";
    private static final String Z1 = "OSZ-1";
    private static final String S1 = "OSP-1";
    private static final String S2 = "OSP-2";

    private final ObjectMapper mapper = new ObjectMapper();
    private final List<OfficeDesignFloor> floors = new ArrayList<>();
    private final List<OfficeProjectSpaceZone> zones = new ArrayList<>();
    private final List<OfficeProjectSpace> spaces = new ArrayList<>();
    private final List<OfficeCanvas> canvases = new ArrayList<>();
    private final AtomicLong ids = new AtomicLong(0);

    private OfficeDesignProjectMapper projectMapper;
    private OfficeDesignFloorMapper floorMapper;
    private OfficeProjectSpaceZoneMapper zoneMapper;
    private OfficeProjectSpaceMapper spaceMapper;
    private OfficeCanvasMapper canvasMapper;
    private OfficeCartMapper cartMapper;
    private OfficeProjectService projectService;
    private OfficeProjectAccessService access;
    private OfficeWorkspaceLockMapper locks;
    private SpaceStructureCanvasSynchronizer synchronizer;
    private SpaceStructureService service;
    private OfficeDesignProject project;

    @BeforeEach
    void setup() {
        projectMapper = mock(OfficeDesignProjectMapper.class);
        floorMapper = mock(OfficeDesignFloorMapper.class);
        zoneMapper = mock(OfficeProjectSpaceZoneMapper.class);
        spaceMapper = mock(OfficeProjectSpaceMapper.class);
        canvasMapper = mock(OfficeCanvasMapper.class);
        cartMapper = mock(OfficeCartMapper.class);
        projectService = mock(OfficeProjectService.class);
        access = mock(OfficeProjectAccessService.class);
        locks = mock(OfficeWorkspaceLockMapper.class);

        project = new OfficeDesignProject();
        project.setProjectId(PROJECT_ID);
        project.setSpaceStructureRevision(0);
        when(projectMapper.selectById(PROJECT_ID)).thenReturn(project);
        when(projectMapper.readSpaceStructureRevision(PROJECT_ID)).thenAnswer(call -> project.getSpaceStructureRevision());
        when(projectMapper.bumpSpaceStructureRevision(eq(PROJECT_ID), any())).thenAnswer(call -> {
            project.setSpaceStructureRevision(project.getSpaceStructureRevision() + 1);
            return 1;
        });

        when(floorMapper.selectList(any())).thenAnswer(call -> new ArrayList<>(floors));
        when(floorMapper.selectById(any())).thenAnswer(call -> floors.stream()
            .filter(floor -> floor.getFloorId().equals(call.getArgument(0))).findFirst().orElse(null));
        when(floorMapper.updateSpaceMode(anyString(), anyString(), any())).thenAnswer(call -> {
            var floor = floors.stream().filter(item -> item.getFloorId().equals(call.getArgument(0))).findFirst().orElseThrow();
            floor.setSpaceMode(call.getArgument(1));
            return 1;
        });
        when(zoneMapper.selectList(any())).thenAnswer(call -> new ArrayList<>(zones));
        when(zoneMapper.insert(any(OfficeProjectSpaceZone.class))).thenAnswer(call -> {
            OfficeProjectSpaceZone zone = call.getArgument(0);
            if (zone.getZoneId() == null) zone.setZoneId("OSZ-" + ids.incrementAndGet());
            zones.add(zone);
            return 1;
        });
        when(zoneMapper.updateById(any(OfficeProjectSpaceZone.class))).thenAnswer(call -> {
            OfficeProjectSpaceZone zone = call.getArgument(0);
            zones.removeIf(item -> item.getZoneId().equals(zone.getZoneId()));
            zones.add(zone);
            return 1;
        });
        when(zoneMapper.deleteById(any(java.io.Serializable.class))).thenAnswer(call -> {
            zones.removeIf(item -> item.getZoneId().equals(call.getArgument(0)));
            return 1;
        });
        when(spaceMapper.selectList(any())).thenAnswer(call -> new ArrayList<>(spaces));
        when(spaceMapper.insert(any(OfficeProjectSpace.class))).thenAnswer(call -> {
            OfficeProjectSpace space = call.getArgument(0);
            if (space.getSpaceId() == null) space.setSpaceId("OSP-" + ids.incrementAndGet());
            spaces.add(space);
            return 1;
        });
        when(spaceMapper.updateById(any(OfficeProjectSpace.class))).thenAnswer(call -> {
            OfficeProjectSpace space = call.getArgument(0);
            spaces.removeIf(item -> item.getSpaceId().equals(space.getSpaceId()));
            spaces.add(space);
            return 1;
        });
        when(spaceMapper.updateTreeFields(any(), any(), any(), any(), any(), any(), any())).thenAnswer(call -> {
            String spaceId = call.getArgument(0);
            OfficeProjectSpace space = spaces.stream().filter(item -> item.getSpaceId().equals(spaceId)).findFirst().orElse(null);
            if (space == null) return 0;
            space.setFloorId(call.getArgument(1));
            space.setZoneId(call.getArgument(2));
            space.setFunctionalZone(call.getArgument(3));
            space.setName(call.getArgument(4));
            space.setSortOrder(call.getArgument(5));
            space.setUpdatedAt(call.getArgument(6));
            return 1;
        });
        when(spaceMapper.clearCanvasBinding(any(), any())).thenAnswer(call -> {
            String spaceId = call.getArgument(0);
            OfficeProjectSpace space = spaces.stream().filter(item -> item.getSpaceId().equals(spaceId)).findFirst().orElse(null);
            if (space == null) return 0;
            space.setCanvasZoneId(null);
            space.setUpdatedAt(call.getArgument(1));
            return 1;
        });
        when(spaceMapper.clearCanvasBindingsByFloor(any(), any())).thenAnswer(call -> {
            String floorId = call.getArgument(0);
            int cleared = 0;
            for (OfficeProjectSpace space : spaces) {
                if (floorId.equals(space.getFloorId()) && space.getCanvasZoneId() != null) {
                    space.setCanvasZoneId(null);
                    space.setUpdatedAt(call.getArgument(1));
                    cleared++;
                }
            }
            return cleared;
        });
        when(spaceMapper.deleteById(any(java.io.Serializable.class))).thenAnswer(call -> {
            spaces.removeIf(item -> item.getSpaceId().equals(call.getArgument(0)));
            return 1;
        });
        when(canvasMapper.selectLatestByFloorIds(anyList())).thenAnswer(call -> {
            List<String> floorIds = call.getArgument(0);
            Map<String, OfficeCanvas> latest = new LinkedHashMap<>();
            for (OfficeCanvas canvas : canvases) {
                if (floorIds.contains(canvas.getProjectId())) latest.put(canvas.getProjectId(), canvas);
            }
            return new ArrayList<>(latest.values());
        });
        when(canvasMapper.selectLatestFullByFloor(anyString())).thenAnswer(call -> {
            String floorId = call.getArgument(0);
            OfficeCanvas latest = null;
            for (OfficeCanvas canvas : canvases) {
                if (floorId.equals(canvas.getProjectId())) latest = canvas;
            }
            return latest;
        });
        when(canvasMapper.insert(any(OfficeCanvas.class))).thenAnswer(call -> {
            OfficeCanvas canvas = call.getArgument(0);
            canvas.setCanvasId(ids.incrementAndGet());
            canvases.add(canvas);
            return 1;
        });

        when(projectService.addFloor(eq(PROJECT_ID), any())).thenAnswer(call -> {
            CreateOfficeFloorRequest request = call.getArgument(1);
            OfficeDesignFloor floor = new FloorBuilder().id("OFLR-NEW-" + ids.incrementAndGet())
                .name(request.getName()).project(PROJECT_ID).sort(floors.size()).build();
            floors.add(floor);
            return floorDto(floor);
        });
        when(projectService.updateFloor(eq(PROJECT_ID), anyString(), any())).thenAnswer(call -> {
            CreateOfficeFloorRequest request = call.getArgument(2);
            OfficeDesignFloor floor = floors.stream().filter(item -> item.getFloorId().equals(call.getArgument(1)))
                .findFirst().orElseThrow();
            floor.setName(request.getName());
            return floorDto(floor);
        });
        doAnswer(call -> {
            String floorId = call.getArgument(1);
            floors.removeIf(floor -> floor.getFloorId().equals(floorId));
            zones.removeIf(zone -> floorId.equals(zone.getFloorId()));
            spaces.removeIf(space -> floorId.equals(space.getFloorId()));
            return null;
        }).when(projectService).deleteFloor(eq(PROJECT_ID), anyString());

        synchronizer = new SpaceStructureCanvasSynchronizer(floorMapper, spaceMapper, projectMapper, canvasMapper, cartMapper,
            projectService, locks, mapper, new SpaceFloorModeService(floorMapper));
        service = new SpaceStructureService(projectMapper, floorMapper, zoneMapper, spaceMapper, synchronizer,
            projectService, access, locks, new SpaceFloorModeService(floorMapper));
    }

    @Test
    void getAssemblesTreeWithoutMutatingCanvasSpaces() throws Exception {
        seedFloor(F1, "1F", 0);
        seedFloor(F2, "2F", 1);
        seedZone(Z1, PROJECT_ID, F1, "会议区", "#FACC15", 0);
        seedSpace(S1, PROJECT_ID, F1, Z1, "洽谈室", 0, null);
        seedSpace(S2, PROJECT_ID, F1, null, "储物间", 1, null);
        seedCanvas(F2, "{\"objects\":[]}", "[{\"id\":\"CZ-1\",\"kind\":\"zone\",\"name\":\"会议室\"}]");

        SpaceStructureDto result = service.get(PROJECT_ID);

        verify(access).requireProjectRead(PROJECT_ID);
        verify(canvasMapper, never()).selectLatestByFloorIds(anyList());
        assertEquals(2, result.floors().size());
        var floor1 = result.floors().get(0);
        assertEquals("1F", floor1.floorName());
        assertEquals(1, floor1.zones().size());
        assertEquals("会议区", floor1.zones().get(0).name());
        assertEquals("#FACC15", floor1.zones().get(0).color());
        assertEquals("洽谈室", floor1.zones().get(0).spaces().get(0).name());
        assertEquals("储物间", floor1.ungroupedSpaces().get(0).name());
        assertTrue(result.floors().get(1).ungroupedSpaces().isEmpty(), "读取结构不应把画布空间写入树");
    }

    @Test
    void saveMarksDocumentManualFloorAndReturnsMode() {
        seedFloor(F1, "1F", 0);

        service.save(PROJECT_ID, new SpaceStructureDto(PROJECT_ID, List.of(
            new SpaceStructureDto.Floor(F1, "1F", 0, List.of(
                new SpaceStructureDto.Zone(null, "会议区", "#FACC15", 0, List.of(
                    new SpaceStructureDto.Space(null, "会议室", 0, null)))),
                List.of()))));

        assertEquals("DOCUMENT_MANUAL", floors.getFirst().getSpaceMode());
        assertEquals("DOCUMENT_MANUAL", service.get(PROJECT_ID).floors().getFirst().spaceMode());
    }

    @Test
    void saveMergesExistingNewAndRemovedNodesAcrossFloors() throws Exception {
        seedFloor(F1, "1F", 0);
        seedFloor(F2, "2F", 1);
        seedZone(Z1, PROJECT_ID, F1, "会议区", "#FACC15", 0);
        seedSpace(S1, PROJECT_ID, F1, Z1, "洽谈室", 0, null);
        seedSpace(S2, PROJECT_ID, F1, Z1, "旧会议室", 1, null);

        SpaceStructureDto request = new SpaceStructureDto(PROJECT_ID, 0, List.of(
            new SpaceStructureDto.Floor(F1, "1F 大堂", 0, List.of(
                new SpaceStructureDto.Zone(Z1, "会议区", "#22C55E", 0, List.of(
                    new SpaceStructureDto.Space(S1, "洽谈室A", 0, null),
                    new SpaceStructureDto.Space(null, "大会议室", 1, null)))),
                List.of(new SpaceStructureDto.Space(null, "前台", 2, null))),
            new SpaceStructureDto.Floor(null, "3F", 2, List.of(
                new SpaceStructureDto.Zone(null, "研发区", null, 0, List.of(
                    new SpaceStructureDto.Space(null, "开放办公区", 0, null)))),
                List.of())), List.of(F2), List.of(), List.of(S2));

        SpaceStructureDto result = service.save(PROJECT_ID, request);

        verify(access).requirePermission(PROJECT_ID, OfficeProjectPermission.EDIT);
        verify(projectService).updateFloor(eq(PROJECT_ID), eq(F1), any());
        verify(projectService).addFloor(eq(PROJECT_ID), any());
        verify(projectService).deleteFloor(PROJECT_ID, F2);
        assertTrue(floors.stream().noneMatch(floor -> floor.getFloorId().equals(F2)));
        assertEquals("1F 大堂", floors.stream().filter(floor -> floor.getFloorId().equals(F1)).findFirst().orElseThrow().getName());

        OfficeProjectSpaceZone meeting = zones.stream().filter(zone -> Z1.equals(zone.getZoneId())).findFirst().orElseThrow();
        assertEquals("#22C55E", meeting.getColor());
        assertEquals(3, spaces.stream().filter(space -> F1.equals(space.getFloorId())).count());
        assertTrue(spaces.stream().noneMatch(space -> S2.equals(space.getSpaceId())));
        assertTrue(spaces.stream().anyMatch(space -> "洽谈室A".equals(space.getName()) && S1.equals(space.getSpaceId())));
        assertTrue(spaces.stream().anyMatch(space -> "大会议室".equals(space.getName()) && Z1.equals(space.getZoneId())));
        assertTrue(spaces.stream().anyMatch(space -> "前台".equals(space.getName()) && space.getZoneId() == null));

        var newFloor = result.floors().stream().filter(floor -> "3F".equals(floor.floorName())).findFirst().orElseThrow();
        assertNotNull(newFloor.floorId());
        var devZone = newFloor.zones().get(0);
        assertEquals("研发区", devZone.name());
        assertNotNull(devZone.color());
        assertEquals("开放办公区", devZone.spaces().get(0).name());
    }

    @Test
    void saveRejectsDuplicateNamesMissingFloorsAndForeignIds() {
        seedFloor(F1, "1F", 0);
        seedZone(Z1, PROJECT_ID, F1, "会议区", "#FACC15", 0);
        seedSpace(S1, PROJECT_ID, F1, Z1, "会议室", 0, null);

        BusinessException duplicateSpaces = assertThrows(BusinessException.class, () -> service.save(PROJECT_ID,
            new SpaceStructureDto(PROJECT_ID, List.of(new SpaceStructureDto.Floor(F1, "1F", 0,
                List.of(new SpaceStructureDto.Zone(Z1, "会议区", "#FACC15", 0, List.of(
                    new SpaceStructureDto.Space(S1, "会议室", 0, null)))),
                List.of(new SpaceStructureDto.Space(null, "会议室", 1, null)))))));
        assertTrue(duplicateSpaces.getMessage().contains("空间名称不能重复"));

        BusinessException duplicateZones = assertThrows(BusinessException.class, () -> service.save(PROJECT_ID,
            new SpaceStructureDto(PROJECT_ID, List.of(new SpaceStructureDto.Floor(F1, "1F", 0,
                List.of(new SpaceStructureDto.Zone(Z1, "会议区", "#FACC15", 0, List.of()),
                    new SpaceStructureDto.Zone(null, "会议区", "#22C55E", 1, List.of())),
                List.of())))));
        assertTrue(duplicateZones.getMessage().contains("功能分区名称不能重复"));

        BusinessException empty = assertThrows(BusinessException.class, () -> service.save(PROJECT_ID,
            new SpaceStructureDto(PROJECT_ID, List.of())));
        assertTrue(empty.getMessage().contains("至少保留一个楼层"));

        BusinessException foreign = assertThrows(BusinessException.class, () -> service.save(PROJECT_ID,
            new SpaceStructureDto(PROJECT_ID, List.of(new SpaceStructureDto.Floor(F1, "1F", 0,
                List.of(new SpaceStructureDto.Zone("OSZ-FOREIGN", "会议区", "#FACC15", 0, List.of())),
                List.of())))));
        assertTrue(foreign.getMessage().contains("功能分区不属于当前楼层"));
    }

    @Test
    void savePropagatesBoundSpaceRenameToCanvasWithoutChangingGeometry() throws Exception {
        seedFloor(F1, "1F", 0);
        seedZone(Z1, PROJECT_ID, F1, "会议区", "#FACC15", 0);
        seedSpace(S1, PROJECT_ID, F1, Z1, "洽谈室", 0, "CZ-1");
        seedCanvas(F1, "[{\"drawingId\":\"DRAW-1\",\"name\":\"平面.pdf\"}]",
            "[{\"id\":\"CZ-1\",\"kind\":\"zone\",\"name\":\"洽谈室\",\"x\":10,\"y\":20,\"w\":30,\"h\":40}]");
        OfficeCanvas original = canvases.getFirst();
        original.setRevision(5);
        original.setSchemeToken("token-full");
        original.setMode("design");
        original.setDesignZoneId("CZ-1");
        original.setBlank(false);

        service.save(PROJECT_ID, new SpaceStructureDto(PROJECT_ID, 0, List.of(
            new SpaceStructureDto.Floor(F1, "1F", 0, List.of(
                new SpaceStructureDto.Zone(Z1, "会议区", "#FACC15", 0, List.of(
                    new SpaceStructureDto.Space(S1, "洽谈室A", 0, null)))),
                List.of())), List.of(), List.of(), List.of()));

        assertEquals(2, canvases.size());
        InOrder canvasOrder = inOrder(locks, spaceMapper, canvasMapper);
        canvasOrder.verify(locks).lockWorkspace(F1);
        canvasOrder.verify(spaceMapper).updateName(eq(S1), anyString());
        canvasOrder.verify(canvasMapper).selectLatestFullByFloor(F1);
        OfficeCanvas latest = canvases.get(1);
        assertTrue(latest.getObjectsJson().contains("\"name\":\"洽谈室A\""));
        assertTrue(latest.getObjectsJson().contains("\"x\":10"));
        assertTrue(latest.getObjectsJson().contains("\"w\":30"));
        assertEquals(6, latest.getRevision(), "改名追加新画布版本时递增版本号");
        assertNotEquals("token-full", latest.getSchemeToken(), "旧画布 token 失效");
        assertEquals("design", latest.getMode(), "保留画布模式");
        assertEquals("CZ-1", latest.getDesignZoneId(), "保留设计空间 ID");
        assertEquals(original.getFilesJson(), latest.getFilesJson(), "保留图纸引用");
        assertEquals(Boolean.FALSE, latest.getBlank(), "保留空白标记");
        assertEquals(spaces.stream().filter(space -> S1.equals(space.getSpaceId())).findFirst().orElseThrow().getName(), "洽谈室A");
    }

    @Test
    void saveRejectsStaleRevisionBeforeDeletingOrWriting() {
        seedFloor(F1, "1F", 0);
        seedFloor(F2, "2F", 1);
        project.setSpaceStructureRevision(2);

        BusinessException error = assertThrows(BusinessException.class, () -> service.save(PROJECT_ID,
            new SpaceStructureDto(PROJECT_ID, 1, List.of(
                new SpaceStructureDto.Floor(F1, "1F", 0, List.of(), List.of())),
                List.of(F2), List.of(), List.of())));

        assertEquals(409, error.getCode());
        assertTrue(error.getMessage().contains("刷新"));
        assertTrue(floors.stream().anyMatch(floor -> F2.equals(floor.getFloorId())));
        verify(projectService, never()).deleteFloor(anyString(), anyString());
        verify(projectMapper, never()).bumpSpaceStructureRevision(anyString(), any());
    }

    @Test
    void saveKeepsOmittedNodesUnlessExplicitlyDeleted() {
        seedFloor(F1, "1F", 0);
        seedFloor(F2, "2F", 1);
        seedZone(Z1, PROJECT_ID, F1, "会议区", "#FACC15", 0);
        seedSpace(S1, PROJECT_ID, F1, Z1, "洽谈室", 0, null);
        seedSpace(S2, PROJECT_ID, F1, Z1, "旧会议室", 1, null);

        SpaceStructureDto result = service.save(PROJECT_ID, new SpaceStructureDto(PROJECT_ID, 0, List.of(
            new SpaceStructureDto.Floor(F1, "1F", 0, List.of(
                new SpaceStructureDto.Zone(Z1, "会议区", "#FACC15", 0, List.of(
                    new SpaceStructureDto.Space(S1, "洽谈室A", 0, null)))),
                List.of())), List.of(), List.of(), List.of()));

        assertEquals(2, result.floors().size(), "未明确删除的楼层必须保留");
        assertTrue(floors.stream().anyMatch(floor -> F2.equals(floor.getFloorId())));
        assertTrue(spaces.stream().anyMatch(space -> S2.equals(space.getSpaceId())), "未明确删除的空间必须保留");
        verify(projectService, never()).deleteFloor(anyString(), anyString());
        verify(spaceMapper, never()).deleteById(any(java.io.Serializable.class));
        verify(zoneMapper, never()).deleteById(any(java.io.Serializable.class));
        assertEquals(1, result.revision());
    }

    @Test
    void saveRejectsSameNodeSavedAndDeleted() {
        seedFloor(F1, "1F", 0);
        seedFloor(F2, "2F", 1);

        BusinessException error = assertThrows(BusinessException.class, () -> service.save(PROJECT_ID,
            new SpaceStructureDto(PROJECT_ID, 0, List.of(
                new SpaceStructureDto.Floor(F1, "1F", 0, List.of(), List.of())),
                List.of(F1), List.of(), List.of())));

        assertTrue(error.getMessage().contains("不能同时保存和删除"));
        verify(projectService, never()).deleteFloor(anyString(), anyString());
        verify(projectMapper, never()).bumpSpaceStructureRevision(anyString(), any());
    }

    @Test
    void resetFloorForDataClearClearsBindingsAndRestoresUndecidedMode() {
        seedFloor(F1, "1F", 0);
        floors.getFirst().setSpaceMode("DOCUMENT_MANUAL");
        seedSpace(S1, PROJECT_ID, F1, null, "画布空间", 0, "CZ-1");

        synchronizer.resetFloorForDataClear(F1);

        assertEquals("UNDECIDED", floors.getFirst().getSpaceMode(), "清空楼层数据后恢复可选择模式");
        assertNull(space(S1).getCanvasZoneId(), "清空楼层数据后解除画布绑定");
        new SpaceFloorModeService(floorMapper).requireDrawingAllowed(F1);
    }

    @Test
    void documentManualBindsOnlyExplicitStructureSpace() throws Exception {
        seedFloor(F1, "1F", 0);
        floors.getFirst().setSpaceMode("DOCUMENT_MANUAL");
        seedSpace(S1, PROJECT_ID, F1, null, "会议室", 0, null);
        seedCanvas(F1, "[]", "[{\"id\":\"CZ-1\",\"kind\":\"zone\",\"name\":\"会议室\"},"
            + "{\"id\":\"CZ-2\",\"kind\":\"zone\",\"name\":\"会议室\",\"structureSpaceId\":\"" + S1 + "\"}]");

        synchronizer.syncFloorFromCanvas(F1, java.util.Set.of());

        assertEquals("CZ-2", space(S1).getCanvasZoneId());
        assertEquals(1, spaces.size(), "文档手画楼层不按同名绑定或补入其他画布空间");
    }

    @Test
    void syncMarksRecognitionFloorAndKeepsRecognizedSpaces() throws Exception {
        seedFloor(F1, "1F", 0);
        seedCanvas(F1, "{\"updatedAt\":1}",
            "[{\"id\":\"CZ-1\",\"kind\":\"zone\",\"name\":\"会议室\",\"sourceAnalysisId\":\"FPA-1\"}]");

        synchronizer.syncFloorFromCanvas(F1, java.util.Set.of());

        assertEquals("DRAWING_RECOGNITION", floors.getFirst().getSpaceMode());
        assertEquals(1, project.getSpaceStructureRevision());
        synchronizer.syncFloorFromCanvas(F1, java.util.Set.of());
        assertEquals(1, project.getSpaceStructureRevision(), "画布重复同步不使树编辑稿失效");
        assertEquals(1, spaces.size());
        assertEquals("CZ-1", spaces.getFirst().getCanvasZoneId());
    }

    @Test
    void syncFromCanvasRenamesBindsAddsAndRemovesMissingBoundSpaces() throws Exception {
        seedFloor(F1, "1F", 0);
        seedZone(Z1, PROJECT_ID, F1, "会议区", "#FACC15", 0);
        seedSpace(S1, PROJECT_ID, F1, Z1, "洽谈室", 0, "CZ-1");
        seedSpace("OSP-3", PROJECT_ID, F1, null, "储物间", 1, null);
        seedSpace("OSP-4", PROJECT_ID, F1, null, "已删除空间", 2, "CZ-GONE");
        seedCanvas(F1, "{\"updatedAt\":1}",
            "[{\"id\":\"CZ-1\",\"kind\":\"zone\",\"name\":\"会议室\"},"
                + "{\"id\":\"CZ-2\",\"kind\":\"zone\",\"name\":\"开放办公区\"},"
                + "{\"id\":\"CZ-3\",\"kind\":\"zone\",\"name\":\"储物间\"}]");

        synchronizer.syncFloorFromCanvas(F1, java.util.Set.of("CZ-1"));

        OfficeProjectSpace bound = space(S1);
        assertEquals("会议室", bound.getName());
        assertEquals("CZ-1", bound.getCanvasZoneId());
        OfficeProjectSpace storage = spaces.stream().filter(space -> space.getName().equals("储物间")).findFirst().orElseThrow();
        assertEquals("CZ-3", storage.getCanvasZoneId());
        OfficeProjectSpace added = spaces.stream().filter(space -> space.getName().equals("开放办公区")).findFirst().orElseThrow();
        assertEquals("CZ-2", added.getCanvasZoneId());
        assertNull(added.getZoneId());
        assertTrue(spaces.stream().noneMatch(space -> "OSP-4".equals(space.getSpaceId())), "画布已不存在的绑定空间同步删除");
    }

    @Test
    void saveRejectsExcessiveFloorCountBeforeWriting() {
        seedFloor(F1, "1F", 0);
        List<SpaceStructureDto.Floor> floors = new ArrayList<>();
        for (int index = 0; index < 51; index++) {
            floors.add(new SpaceStructureDto.Floor(null, "F" + index, index, List.of(), List.of()));
        }

        BusinessException error = assertThrows(BusinessException.class,
            () -> service.save(PROJECT_ID, new SpaceStructureDto(PROJECT_ID, floors)));

        assertTrue(error.getMessage().contains("楼层数量不能超过"));
        verify(projectService, never()).addFloor(anyString(), any());
    }

    @Test
    void getSkipsSyncFailureWhenFloorHasNoCanvas() {
        seedFloor(F1, "1F", 0);

        SpaceStructureDto result = service.get(PROJECT_ID);

        assertEquals(1, result.floors().size());
        assertTrue(result.floors().get(0).zones().isEmpty());
        assertTrue(result.floors().get(0).ungroupedSpaces().isEmpty());
    }

    @Test
    void reorderFloorSpacesRequiresEditPermission() {
        seedFloor(F1, "1F", 0);
        seedSpace(S1, PROJECT_ID, F1, null, "大厅", 0, "CZ-1");
        seedSpace(S2, PROJECT_ID, F1, null, "茶水间", 1, "CZ-2");
        doThrow(new BusinessException(403, "无编辑权限")).when(access).requirePermission(PROJECT_ID, OfficeProjectPermission.EDIT);

        assertThrows(BusinessException.class, () -> service.reorderFloorSpaces(PROJECT_ID, F1, 0, List.of(S2, S1)));
        verify(spaceMapper, never()).updateSortOrder(any(), any(), any(), anyInt(), any());
        assertEquals(0, space(S1).getSortOrder());
        assertEquals(1, space(S2).getSortOrder());
    }

    private OfficeProjectSpace space(String id) {
        return spaces.stream().filter(space -> space.getSpaceId().equals(id)).findFirst().orElseThrow();
    }

    private void seedFloor(String id, String name, int sort) {
        floors.add(new FloorBuilder().id(id).name(name).project(PROJECT_ID).sort(sort).build());
    }

    private void seedZone(String id, String projectId, String floorId, String name, String color, int sort) {
        OfficeProjectSpaceZone zone = new OfficeProjectSpaceZone();
        zone.setZoneId(id);
        zone.setProjectId(projectId);
        zone.setFloorId(floorId);
        zone.setName(name);
        zone.setColor(color);
        zone.setSortOrder(sort);
        zones.add(zone);
    }

    private void seedSpace(String id, String projectId, String floorId, String zoneId, String name, int sort, String canvasZoneId) {
        OfficeProjectSpace space = new OfficeProjectSpace();
        space.setSpaceId(id);
        space.setProjectId(projectId);
        space.setFloorId(floorId);
        space.setZoneId(zoneId);
        space.setName(name);
        space.setSortOrder(sort);
        space.setCanvasZoneId(canvasZoneId);
        spaces.add(space);
    }

    private void seedCanvas(String floorId, String filesJson, String objectsJson) {
        OfficeCanvas canvas = new OfficeCanvas();
        canvas.setCanvasId(ids.incrementAndGet());
        canvas.setProjectId(floorId);
        canvas.setRevision(1);
        canvas.setSchemeToken("token-" + floorId);
        canvas.setMode("overview");
        canvas.setObjectsJson(objectsJson);
        canvas.setFilesJson(filesJson);
        canvas.setBlank(false);
        canvas.setCreatedAt(LocalDateTime.now());
        canvases.add(canvas);
    }

    private static OfficeFloorDto floorDto(OfficeDesignFloor floor) {
        OfficeFloorDto dto = new OfficeFloorDto();
        dto.setFloorId(floor.getFloorId());
        dto.setProjectId(floor.getProjectId());
        dto.setName(floor.getName());
        dto.setSortOrder(floor.getSortOrder());
        return dto;
    }

    private static final class FloorBuilder {
        private String id;
        private String name;
        private String project;
        private int sort;

        FloorBuilder id(String value) { this.id = value; return this; }
        FloorBuilder name(String value) { this.name = value; return this; }
        FloorBuilder project(String value) { this.project = value; return this; }
        FloorBuilder sort(int value) { this.sort = value; return this; }

        OfficeDesignFloor build() {
            OfficeDesignFloor floor = new OfficeDesignFloor();
            floor.setFloorId(id);
            floor.setName(name);
            floor.setProjectId(project);
            floor.setSortOrder(sort);
            return floor;
        }
    }
}

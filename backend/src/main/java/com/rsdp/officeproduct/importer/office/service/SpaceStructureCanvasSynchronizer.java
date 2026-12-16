package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.office.entity.OfficeCanvas;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import com.rsdp.officeproduct.importer.office.entity.OfficeProjectSpace;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectSpaceMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.util.IdGenerator;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

@Slf4j
@Service
public class SpaceStructureCanvasSynchronizer {

    private final OfficeDesignFloorMapper floorMapper;
    private final OfficeProjectSpaceMapper spaceMapper;
    private final OfficeCanvasMapper canvasMapper;
    private final OfficeProjectService projectService;
    private final OfficeWorkspaceLockMapper workspaceLocks;
    private final ObjectMapper objectMapper;
    private final SpaceFloorModeService floorModeService;

    public SpaceStructureCanvasSynchronizer(OfficeDesignFloorMapper floorMapper,
                                            OfficeProjectSpaceMapper spaceMapper,
                                            OfficeCanvasMapper canvasMapper,
                                            OfficeProjectService projectService,
                                            OfficeWorkspaceLockMapper workspaceLocks,
                                            ObjectMapper objectMapper,
                                            SpaceFloorModeService floorModeService) {
        this.floorMapper = floorMapper;
        this.spaceMapper = spaceMapper;
        this.canvasMapper = canvasMapper;
        this.projectService = projectService;
        this.workspaceLocks = workspaceLocks;
        this.objectMapper = objectMapper;
        this.floorModeService = floorModeService;
    }

    @Transactional
    public void syncFloorFromCanvas(String floorId) {
        if (!StringUtils.hasText(floorId)) return;
        workspaceLocks.lockWorkspace(floorId);
        projectService.requireFloorForWrite(floorId);
        OfficeDesignFloor floor = floorMapper.selectById(floorId);
        if (floor == null) return;
        String projectId = floor.getProjectId();
        List<OfficeCanvas> latestList = canvasMapper.selectLatestByFloorIds(List.of(floorId));
        if (latestList == null || latestList.isEmpty()) return;
        OfficeCanvas latest = latestList.get(0);
        List<CanvasZone> canvasZones = readCanvasZones(latest.getObjectsJson());
        if (canvasZones == null) return;
        if (canvasZones.stream().anyMatch(CanvasZone::recognized)) {
            floorModeService.markDrawingRecognition(floorId);
        }
        String floorMode = floorModeService.modeOf(floorId);

        List<OfficeProjectSpace> treeSpaces = spaceMapper.selectList(new QueryWrapper<OfficeProjectSpace>()
                .eq("project_id", projectId).eq("floor_id", floorId)
                .orderByAsc("sort_order").orderByAsc("space_id"))
            .stream().filter(space -> projectId.equals(space.getProjectId()) && floorId.equals(space.getFloorId()))
            .collect(java.util.stream.Collectors.toCollection(ArrayList::new));
        Map<String, CanvasZone> canvasById = new LinkedHashMap<>();
        for (CanvasZone zone : canvasZones) canvasById.putIfAbsent(zone.id(), zone);
        Map<String, OfficeProjectSpace> boundByCanvasId = new HashMap<>();
        Map<String, OfficeProjectSpace> unboundByName = new HashMap<>();
        Set<String> usedNames = new HashSet<>();
        int nextSort = 0;
        for (OfficeProjectSpace space : treeSpaces) {
            usedNames.add(nameKey(space.getName()));
            nextSort = Math.max(nextSort, (space.getSortOrder() == null ? 0 : space.getSortOrder()) + 1);
            if (StringUtils.hasText(space.getCanvasZoneId())) {
                boundByCanvasId.putIfAbsent(space.getCanvasZoneId(), space);
            } else {
                unboundByName.putIfAbsent(nameKey(space.getName()), space);
            }
        }
        LocalDateTime now = LocalDateTime.now();
        for (CanvasZone canvasZone : canvasById.values()) {
            if (StringUtils.hasText(canvasZone.structureSpaceId())) {
                OfficeProjectSpace target = treeSpaces.stream()
                    .filter(space -> canvasZone.structureSpaceId().equals(space.getSpaceId()))
                    .findFirst().orElse(null);
                if (target != null && !canvasZone.id().equals(target.getCanvasZoneId())) {
                    target.setCanvasZoneId(canvasZone.id());
                    target.setUpdatedAt(now);
                    spaceMapper.updateById(target);
                }
                continue;
            }
            if (SpaceFloorModeService.DOCUMENT_MANUAL.equals(floorMode)) continue;
            OfficeProjectSpace bound = boundByCanvasId.get(canvasZone.id());
            if (bound != null) {
                if (!bound.getName().equals(canvasZone.name())
                    && !nameUsedByOther(treeSpaces, bound, canvasZone.name())) {
                    bound.setName(canvasZone.name());
                    bound.setUpdatedAt(now);
                    spaceMapper.updateById(bound);
                }
                continue;
            }
            String key = nameKey(canvasZone.name());
            OfficeProjectSpace match = unboundByName.remove(key);
            if (match != null) {
                match.setCanvasZoneId(canvasZone.id());
                match.setUpdatedAt(now);
                spaceMapper.updateById(match);
                continue;
            }
            String name = canvasZone.name();
            if (usedNames.contains(key)) name = uniqueSpaceName(name, usedNames);
            usedNames.add(nameKey(name));
            OfficeProjectSpace created = new OfficeProjectSpace();
            created.setSpaceId(IdGenerator.spatialId("OSP"));
            created.setProjectId(projectId);
            created.setFloorId(floorId);
            created.setZoneId(null);
            created.setName(name);
            created.setSortOrder(nextSort++);
            created.setCanvasZoneId(canvasZone.id());
            created.setCreatedAt(now);
            created.setUpdatedAt(now);
            spaceMapper.insert(created);
            treeSpaces.add(created);
        }
        for (OfficeProjectSpace space : treeSpaces) {
            if (StringUtils.hasText(space.getCanvasZoneId()) && !canvasById.containsKey(space.getCanvasZoneId())) {
                spaceMapper.clearCanvasBinding(space.getSpaceId(), now);
                space.setCanvasZoneId(null);
                space.setUpdatedAt(now);
            }
        }
    }

    public void propagateZoneRenamesToCanvas(String floorId, Map<String, String> renames, LocalDateTime now) {
        workspaceLocks.lockWorkspace(floorId);
        projectService.requireFloorForWrite(floorId);
        OfficeCanvas latest = canvasMapper.selectLatestFullByFloor(floorId);
        if (latest == null || !StringUtils.hasText(latest.getObjectsJson())) return;
        try {
            JsonNode root = objectMapper.readTree(latest.getObjectsJson());
            if (!root.isArray()) return;
            boolean changed = false;
            for (JsonNode node : root) {
                if (!(node instanceof ObjectNode zone) || !"zone".equals(zone.path("kind").asText())) continue;
                String newName = renames.get(zone.path("id").asText());
                if (newName != null && !newName.equals(zone.path("name").asText())) {
                    zone.put("name", newName);
                    changed = true;
                }
            }
            if (!changed) return;
            OfficeCanvas clone = new OfficeCanvas();
            clone.setProjectId(latest.getProjectId());
            clone.setRevision((latest.getRevision() == null ? 1 : latest.getRevision()) + 1);
            clone.setSchemeToken(latest.getSchemeToken());
            clone.setMode(latest.getMode());
            clone.setDesignZoneId(latest.getDesignZoneId());
            clone.setObjectsJson(objectMapper.writeValueAsString(root));
            clone.setFilesJson(latest.getFilesJson());
            clone.setBlank(latest.getBlank());
            clone.setCreatedAt(now);
            canvasMapper.insert(clone);
        } catch (Exception error) {
            log.warn("空间结构改名同步到画布失败，floorId={}: {}", floorId, error.getMessage());
        }
    }

    /** 清空楼层数据时解除结构空间与画布几何的绑定，并让楼层重新选择录入方式。 */
    @Transactional
    public void resetFloorForDataClear(String floorId) {
        if (!StringUtils.hasText(floorId)) return;
        workspaceLocks.lockWorkspace(floorId);
        projectService.requireFloorForWrite(floorId);
        spaceMapper.clearCanvasBindingsByFloor(floorId, LocalDateTime.now());
        floorModeService.resetMode(floorId);
    }

    private List<CanvasZone> readCanvasZones(String objectsJson) {
        if (!StringUtils.hasText(objectsJson)) return List.of();
        try {
            JsonNode root = objectMapper.readTree(objectsJson);
            if (!root.isArray()) return null;
            List<CanvasZone> zones = new ArrayList<>();
            for (JsonNode node : root) {
                if (!"zone".equals(node.path("kind").asText())) continue;
                String id = node.path("id").asText("").trim();
                String name = node.path("name").asText("").trim();
                if (!StringUtils.hasText(id) || !StringUtils.hasText(name)) continue;
                zones.add(new CanvasZone(id, name,
                    node.path("structureSpaceId").asText(null),
                    node.path("sourceAnalysisId").asText(null),
                    node.path("source").asText(null),
                    node.path("geometrySource").asText(null)));
            }
            return zones;
        } catch (Exception error) {
            log.warn("读取画布空间失败，跳过同步: {}", error.getMessage());
            return null;
        }
    }

    private static boolean nameUsedByOther(List<OfficeProjectSpace> spaces, OfficeProjectSpace self, String name) {
        String key = nameKey(name);
        return spaces.stream().anyMatch(space -> space != self && !space.getSpaceId().equals(self.getSpaceId())
            && nameKey(space.getName()).equals(key));
    }

    private static String uniqueSpaceName(String base, Set<String> usedNames) {
        int suffix = 2;
        while (true) {
            String candidate = base + " (" + suffix + ")";
            if (!usedNames.contains(nameKey(candidate))) return candidate;
            suffix++;
        }
    }

    private static String nameKey(String name) {
        return name == null ? "" : name.trim().toLowerCase(Locale.ROOT);
    }

    private record CanvasZone(String id, String name, String structureSpaceId, String sourceAnalysisId,
                              String source, String geometrySource) {
        boolean recognized() {
            return StringUtils.hasText(sourceAnalysisId)
                || "recognition".equals(source)
                || "ai_vision".equals(geometrySource)
                || "cad_geometry".equals(geometrySource);
        }
    }
}

package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpaceCategory;
import com.rsdp.officeproduct.importer.office.entity.OfficeCanvas;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import com.rsdp.officeproduct.importer.office.entity.OfficeProjectSpace;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectSpaceMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.service.spatial.SpaceFunctionalZones;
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
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

@Slf4j
@Service
public class SpaceStructureCanvasSynchronizer {
    private static final int MAX_SPACE_NAME_LENGTH = 200;

    private final OfficeDesignFloorMapper floorMapper;
    private final OfficeProjectSpaceMapper spaceMapper;
    private final OfficeDesignProjectMapper projectMapper;
    private final OfficeCanvasMapper canvasMapper;
    private final OfficeProjectService projectService;
    private final OfficeWorkspaceLockMapper workspaceLocks;
    private final ObjectMapper objectMapper;
    private final SpaceFloorModeService floorModeService;

    public SpaceStructureCanvasSynchronizer(OfficeDesignFloorMapper floorMapper,
                                            OfficeProjectSpaceMapper spaceMapper,
                                            OfficeDesignProjectMapper projectMapper,
                                            OfficeCanvasMapper canvasMapper,
                                            OfficeProjectService projectService,
                                            OfficeWorkspaceLockMapper workspaceLocks,
                                            ObjectMapper objectMapper,
                                            SpaceFloorModeService floorModeService) {
        this.floorMapper = floorMapper;
        this.spaceMapper = spaceMapper;
        this.projectMapper = projectMapper;
        this.canvasMapper = canvasMapper;
        this.projectService = projectService;
        this.workspaceLocks = workspaceLocks;
        this.objectMapper = objectMapper;
        this.floorModeService = floorModeService;
    }

    @Transactional
    public void syncFloorFromCanvas(String floorId, Set<String> renamedZones) {
        if (!StringUtils.hasText(floorId)) return;
        workspaceLocks.lockWorkspace(floorId);
        projectService.requireFloorForWrite(floorId);
        syncFloorFromCanvas(floorId, true, renamedZones);
    }

    // 空间结构保存持有项目及楼层锁，统一递增结构修订。
    void syncFloorFromCanvas(String floorId, boolean bumpRevision) {
        syncFloorFromCanvas(floorId, bumpRevision, Set.of());
    }

    private void syncFloorFromCanvas(String floorId, boolean bumpRevision, Set<String> renamedZones) {
        OfficeDesignFloor floor = floorMapper.selectById(floorId);
        if (floor == null) return;
        String projectId = floor.getProjectId();
        List<OfficeCanvas> latestList = canvasMapper.selectLatestByFloorIds(List.of(floorId));
        if (latestList == null || latestList.isEmpty()) return;
        OfficeCanvas latest = latestList.get(0);
        List<CanvasZone> canvasZones = readCanvasZones(floorId, latest.getObjectsJson());
        if (canvasZones == null) return;
        boolean changed = canvasZones.stream().anyMatch(CanvasZone::recognized)
            && floorModeService.markDrawingRecognition(floorId);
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
        List<BoundRename> renames = new ArrayList<>();
        for (CanvasZone zone : canvasById.values()) {
            if (!renamedZones.contains(zone.id())) continue;
            OfficeProjectSpace bound = boundByCanvasId.get(zone.id());
            if (bound == null || bound.getName().equals(zone.name())) continue;
            if (StringUtils.hasText(zone.structureSpaceId())) {
                if (!zone.structureSpaceId().equals(bound.getSpaceId())) continue;
            } else if (SpaceFloorModeService.DOCUMENT_MANUAL.equals(floorMode)) continue;
            renames.add(new BoundRename(bound, zone.name()));
        }
        if (!renames.isEmpty()) {
            renameBoundSpaces(renames, usedNames, now);
            changed = true;
        }
        for (CanvasZone canvasZone : canvasById.values()) {
            if (StringUtils.hasText(canvasZone.structureSpaceId())) {
                OfficeProjectSpace target = treeSpaces.stream()
                    .filter(space -> canvasZone.structureSpaceId().equals(space.getSpaceId()))
                    .findFirst().orElse(null);
                if (target != null) {
                    if (!canvasZone.id().equals(target.getCanvasZoneId())) {
                        target.setCanvasZoneId(canvasZone.id());
                        target.setUpdatedAt(now);
                        spaceMapper.updateById(target);
                        changed = true;
                    }
                    if (syncFunctionalZone(target, canvasZone, now)) changed = true;
                }
                continue;
            }
            if (boundByCanvasId.containsKey(canvasZone.id())) {
                if (syncFunctionalZone(boundByCanvasId.get(canvasZone.id()), canvasZone, now)) changed = true;
                continue;
            }
            if (SpaceFloorModeService.DOCUMENT_MANUAL.equals(floorMode)) continue;
            String key = nameKey(canvasZone.name());
            OfficeProjectSpace match = unboundByName.remove(key);
            if (match != null) {
                match.setCanvasZoneId(canvasZone.id());
                String desired = desiredFunctionalZone(canvasZone);
                match.setFunctionalZone(desired);
                match.setUpdatedAt(now);
                spaceMapper.updateById(match);
                changed = true;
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
            created.setFunctionalZone(desiredFunctionalZone(canvasZone));
            created.setName(name);
            created.setSortOrder(nextSort++);
            created.setCanvasZoneId(canvasZone.id());
            created.setCreatedAt(now);
            created.setUpdatedAt(now);
            spaceMapper.insert(created);
            treeSpaces.add(created);
            changed = true;
        }
        for (OfficeProjectSpace space : treeSpaces) {
            if (StringUtils.hasText(space.getCanvasZoneId()) && !canvasById.containsKey(space.getCanvasZoneId())) {
                spaceMapper.clearCanvasBinding(space.getSpaceId(), now);
                space.setCanvasZoneId(null);
                space.setUpdatedAt(now);
                changed = true;
            }
        }
        if (bumpRevision && changed) projectMapper.bumpSpaceStructureRevision(projectId, now);
    }

    private String desiredFunctionalZone(CanvasZone zone) {
        return zone.functionalZone() != null ? zone.functionalZone() : SpaceFunctionalZones.OTHER;
    }

    private boolean syncFunctionalZone(OfficeProjectSpace target, CanvasZone zone, LocalDateTime now) {
        if (target == null || zone.functionalZone() == null) return false;
        String desired = zone.functionalZone();
        if (desired.equals(target.getFunctionalZone())) return false;
        target.setFunctionalZone(desired);
        target.setUpdatedAt(now);
        spaceMapper.updateFunctionalZone(target.getSpaceId(), desired, now);
        return true;
    }

    // 调用方已取得楼层锁，改名和结构更新使用同一事务。
    void propagateZoneRenamesToCanvas(String floorId, Map<String, String> renames, LocalDateTime now) {
        propagateZoneRenamesToCanvas(floorId, renames, Map.of(), now);
    }

    void propagateZoneRenamesToCanvas(String floorId, Map<String, String> renames,
                                      Map<String, String> categories, LocalDateTime now) {
        OfficeCanvas latest = canvasMapper.selectLatestFullByFloor(floorId);
        if (latest == null || !StringUtils.hasText(latest.getObjectsJson())) return;
        try {
            JsonNode root = objectMapper.readTree(latest.getObjectsJson());
            if (!root.isArray()) return;
            Map<String, OfficeSpaceCategory> rules = new HashMap<>();
            if (categories.values().stream().anyMatch(code -> code.startsWith(SpaceFunctionalZones.CUSTOM_PREFIX))) {
                for (OfficeSpaceCategory rule : floorMapper.spaceCategoryRulesForFloor(floorId)) rules.put(rule.name(), rule);
            }
            boolean changed = false;
            for (JsonNode node : root) {
                if (!(node instanceof ObjectNode zone) || !"zone".equals(zone.path("kind").asText())) continue;
                String zoneId = zone.path("id").asText();
                String newName = renames.get(zoneId);
                if (newName != null && !newName.equals(zone.path("name").asText())) {
                    zone.put("name", newName);
                    changed = true;
                }
                String functional = categories.get(zoneId);
                if (functional == null) continue;
                OfficeSpaceCategory rule = functional.startsWith(SpaceFunctionalZones.CUSTOM_PREFIX)
                    ? rules.get(functional.substring(SpaceFunctionalZones.CUSTOM_PREFIX.length())) : null;
                if (rule != null && !rule.available()) throw new BusinessException(409, "功能分区已停用，请刷新后重新选择");
                String generation = rule == null ? null : rule.generation();
                boolean categoryChanged = !functional.equals(zone.path("displayCategory").asText(null));
                if (categoryChanged || !Objects.equals(generation, zone.path("displayCategoryGeneration").asText(null))) {
                    SpaceFunctionalZones.applyToCanvas(zone, functional, generation);
                    if (categoryChanged) zone.remove("displayCategoryColor");
                    zone.put("displayCategoryManual", true);
                    changed = true;
                }
            }
            if (changed) appendCanvasRevision(canvasMapper, objectMapper, latest, root, now);
        } catch (JsonProcessingException error) {
            throw new BusinessException("空间改名同步到画布失败", error);
        }
    }

    static void appendCanvasRevision(OfficeCanvasMapper canvasMapper, ObjectMapper objectMapper,
                                     OfficeCanvas latest, JsonNode objects, LocalDateTime now) throws JsonProcessingException {
        OfficeCanvas clone = new OfficeCanvas();
        clone.setProjectId(latest.getProjectId());
        clone.setRevision((latest.getRevision() == null ? 1 : latest.getRevision()) + 1);
        clone.setSchemeToken(UUID.randomUUID().toString());
        clone.setMode(latest.getMode());
        clone.setDesignZoneId(latest.getDesignZoneId());
        clone.setObjectsJson(objectMapper.writeValueAsString(objects));
        clone.setFilesJson(latest.getFilesJson());
        clone.setBlank(latest.getBlank());
        clone.setCreatedAt(now);
        if (canvasMapper.insert(clone) != 1) throw new BusinessException("空间结构变更未保存到画布");
        canvasMapper.retireProposalConfirmations(latest.getProjectId());
    }

    /** 清空楼层数据时解除结构空间与画布几何的绑定，并让楼层重新选择录入方式。 */
    @Transactional
    public void resetFloorForDataClear(String floorId) {
        if (!StringUtils.hasText(floorId)) return;
        workspaceLocks.lockWorkspace(floorId);
        projectService.requireFloorForWrite(floorId);
        OfficeDesignFloor floor = floorMapper.selectById(floorId);
        LocalDateTime now = LocalDateTime.now();
        boolean unbound = spaceMapper.clearCanvasBindingsByFloor(floorId, now) > 0;
        boolean reset = floorModeService.resetMode(floorId);
        if (floor != null && (unbound || reset)) projectMapper.bumpSpaceStructureRevision(floor.getProjectId(), now);
    }

    private List<CanvasZone> readCanvasZones(String floorId, String objectsJson) {
        if (!StringUtils.hasText(objectsJson)) return List.of();
        try {
            JsonNode root = objectMapper.readTree(objectsJson);
            if (!root.isArray()) return null;
            projectService.filterArchivedSpaceCategories(floorId, root);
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
                    node.path("geometrySource").asText(null),
                    SpaceFunctionalZones.normalize(node.path("displayCategory").asText(null))));
            }
            return zones;
        } catch (JsonProcessingException error) {
            log.warn("读取画布空间失败，跳过同步: {}", error.getMessage());
            return null;
        }
    }

    static Set<String> changedZoneNames(JsonNode previous, JsonNode objects) {
        Map<String, String> previousNames = new HashMap<>();
        for (JsonNode zone : previous) {
            if ("zone".equals(zone.path("kind").asText())) {
                previousNames.put(zone.path("id").asText(), zone.path("name").asText("").trim());
            }
        }
        Set<String> renamed = new HashSet<>();
        for (JsonNode zone : objects) {
            if (!"zone".equals(zone.path("kind").asText())) continue;
            String id = zone.path("id").asText();
            String name = zone.path("name").asText("").trim();
            if (name.equals(previousNames.get(id))) continue;
            if (name.codePointCount(0, name.length()) > MAX_SPACE_NAME_LENGTH) {
                throw new BusinessException("完整空间名称不能超过 " + MAX_SPACE_NAME_LENGTH + " 个字符");
            }
            if (previousNames.containsKey(id)) renamed.add(id);
        }
        return renamed;
    }

    private void renameBoundSpaces(List<BoundRename> renames, Set<String> usedNames, LocalDateTime now) {
        // 先验证整批最终名称，未改名的空间仍占用原名。
        for (BoundRename rename : renames) usedNames.remove(nameKey(rename.space().getName()));
        for (BoundRename rename : renames) {
            if (!usedNames.add(nameKey(rename.name()))) {
                throw new BusinessException(409, "空间名称「" + rename.name() + "」已存在，请修改后重试");
            }
        }
        // 唯一索引逐行生效，先腾出旧名称再写入最终名称，支持名称链和互换。
        for (BoundRename rename : renames) {
            if (!nameKey(rename.space().getName()).equals(nameKey(rename.name()))) {
                spaceMapper.updateName(rename.space().getSpaceId(), SpaceStructureService.temporaryName());
            }
        }
        for (BoundRename rename : renames) {
            rename.space().setName(rename.name());
            rename.space().setUpdatedAt(now);
            spaceMapper.updateById(rename.space());
        }
    }

    private static String uniqueSpaceName(String base, Set<String> usedNames) {
        int suffix = 2;
        while (true) {
            String ending = " (" + suffix + ")";
            int prefixLength = Math.min(base.codePointCount(0, base.length()), MAX_SPACE_NAME_LENGTH - ending.length());
            String candidate = base.substring(0, base.offsetByCodePoints(0, prefixLength)) + ending;
            if (!usedNames.contains(nameKey(candidate))) return candidate;
            suffix++;
        }
    }

    private static String nameKey(String name) {
        return name == null ? "" : name.trim().toLowerCase(Locale.ROOT);
    }

    private record BoundRename(OfficeProjectSpace space, String name) {}

    private record CanvasZone(String id, String name, String structureSpaceId, String sourceAnalysisId,
                              String source, String geometrySource, String functionalZone) {
        boolean recognized() {
            return StringUtils.hasText(sourceAnalysisId)
                || "recognition".equals(source)
                || "ai_vision".equals(geometrySource)
                || "cad_geometry".equals(geometrySource);
        }
    }
}

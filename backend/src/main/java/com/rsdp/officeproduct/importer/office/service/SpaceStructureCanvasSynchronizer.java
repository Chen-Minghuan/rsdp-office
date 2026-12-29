package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpaceCategory;
import com.rsdp.officeproduct.importer.office.dto.CanvasCartTransaction;
import com.rsdp.officeproduct.importer.office.entity.OfficeCanvas;
import com.rsdp.officeproduct.importer.office.entity.OfficeCart;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import com.rsdp.officeproduct.importer.office.entity.OfficeProjectSpace;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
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
import java.util.stream.Collectors;

@Slf4j
@Service
public class SpaceStructureCanvasSynchronizer {
    private static final int MAX_SPACE_NAME_LENGTH = 200;

    private final OfficeDesignFloorMapper floorMapper;
    private final OfficeProjectSpaceMapper spaceMapper;
    private final OfficeDesignProjectMapper projectMapper;
    private final OfficeCanvasMapper canvasMapper;
    private final OfficeCartMapper cartMapper;
    private final OfficeProjectService projectService;
    private final OfficeWorkspaceLockMapper workspaceLocks;
    private final ObjectMapper objectMapper;
    private final SpaceFloorModeService floorModeService;

    public SpaceStructureCanvasSynchronizer(OfficeDesignFloorMapper floorMapper,
                                            OfficeProjectSpaceMapper spaceMapper,
                                            OfficeDesignProjectMapper projectMapper,
                                            OfficeCanvasMapper canvasMapper,
                                            OfficeCartMapper cartMapper,
                                            OfficeProjectService projectService,
                                            OfficeWorkspaceLockMapper workspaceLocks,
                                            ObjectMapper objectMapper,
                                            SpaceFloorModeService floorModeService) {
        this.floorMapper = floorMapper;
        this.spaceMapper = spaceMapper;
        this.projectMapper = projectMapper;
        this.canvasMapper = canvasMapper;
        this.cartMapper = cartMapper;
        this.projectService = projectService;
        this.workspaceLocks = workspaceLocks;
        this.objectMapper = objectMapper;
        this.floorModeService = floorModeService;
    }

    // 识别覆盖和撤销均在画布事务的楼层锁内执行。
    List<CanvasCartTransaction.StructureSpace> prepareStructureChange(String floorId, Integer expectedRevision,
            CanvasCartTransaction.StructureRestore restore, JsonNode objects) {
        OfficeDesignFloor floor = floorMapper.selectById(floorId);
        String projectId = floor.getProjectId();
        if (SpaceFloorModeService.DOCUMENT_MANUAL.equals(floorModeService.modeOf(floorId))) {
            throw new BusinessException("文档手画楼层不能替换结构空间");
        }
        if (restore == null && (expectedRevision == null
            || !expectedRevision.equals(projectMapper.readSpaceStructureRevision(projectId)))) {
            throw new BusinessException(409, "空间结构已更新，请重新确认覆盖");
        }
        var previous = structureSpaces(floor);
        if (restore != null) {
            if (!previous.equals(restore.expectedSpaces())) {
                throw new BusinessException(409, "楼层空间结构已变化，无法恢复先前结构");
            }
            validateRestoredSpaces(floor, restore.spaces(), objects);
        }
        return previous;
    }

    CanvasCartTransaction.StructureChange applyStructureChange(String floorId, Set<String> renamedZones,
            List<CanvasCartTransaction.StructureSpace> previous, CanvasCartTransaction.StructureRestore restore) {
        OfficeDesignFloor floor = floorMapper.selectById(floorId);
        String projectId = floor.getProjectId();
        if (restore == null) {
            List<OfficeCanvas> latest = canvasMapper.selectLatestByFloorIds(List.of(floorId));
            List<CanvasZone> zones = latest.isEmpty() ? List.of() : readCanvasZones(floorId, latest.getFirst().getObjectsJson());
            if (zones == null || zones.stream().noneMatch(CanvasZone::recognized)) {
                throw new BusinessException("当前识别结果没有可替换的空间");
            }
        }
        spaceMapper.delete(floorSpaces(floor));
        LocalDateTime now = LocalDateTime.now();
        if (restore == null) {
            syncFloorFromCanvas(floorId, false, renamedZones);
        } else {
            for (var space : restore.spaces()) {
                var row = new OfficeProjectSpace();
                row.setSpaceId(space.spaceId());
                row.setProjectId(projectId);
                row.setFloorId(floorId);
                row.setZoneId(space.zoneId());
                row.setName(space.name());
                row.setSortOrder(space.sortOrder());
                row.setCanvasZoneId(space.canvasZoneId());
                row.setFunctionalZone(space.functionalZone());
                row.setCreatedAt(now);
                row.setUpdatedAt(now);
                spaceMapper.insert(row);
            }
        }
        projectMapper.bumpSpaceStructureRevision(projectId, now);
        return new CanvasCartTransaction.StructureChange(previous, structureSpaces(floor));
    }

    private void validateRestoredSpaces(OfficeDesignFloor floor, List<CanvasCartTransaction.StructureSpace> spaces, JsonNode objects) {
        if (spaces == null || !objects.isArray()) throw new BusinessException("空间结构撤销快照无效");
        var canvasIds = new HashSet<String>();
        for (JsonNode object : objects) {
            if ("zone".equals(object.path("kind").asText())) canvasIds.add(object.path("id").asText());
        }
        var legacyZoneIds = new HashSet<>(spaceMapper.legacyZoneIds(floor.getProjectId(), floor.getFloorId()));
        var ids = new HashSet<String>();
        var names = new HashSet<String>();
        var bindings = new HashSet<String>();
        var archivedNames = floorMapper.spaceCategoryRulesForFloor(floor.getFloorId()).stream()
            .filter(rule -> !rule.available()).map(rule -> SpaceFunctionalZones.CUSTOM_PREFIX + rule.name()).collect(Collectors.toSet());
        for (var space : spaces) {
            if (space == null || !StringUtils.hasText(space.spaceId()) || space.spaceId().length() > 64 || !ids.add(space.spaceId())
                || !StringUtils.hasText(space.name()) || space.name().length() > MAX_SPACE_NAME_LENGTH || !names.add(nameKey(space.name()))
                || space.sortOrder() == null || space.sortOrder() < 0
                || space.zoneId() != null && !legacyZoneIds.contains(space.zoneId())
                || space.canvasZoneId() != null && (!canvasIds.contains(space.canvasZoneId()) || !bindings.add(space.canvasZoneId()))
                || space.functionalZone() != null && (SpaceFunctionalZones.normalize(space.functionalZone()) == null
                    || archivedNames.contains(space.functionalZone()))) {
                throw new BusinessException(409, "空间结构撤销快照与当前楼层不一致");
            }
        }
    }

    private QueryWrapper<OfficeProjectSpace> floorSpaces(OfficeDesignFloor floor) {
        return new QueryWrapper<OfficeProjectSpace>().eq("project_id", floor.getProjectId()).eq("floor_id", floor.getFloorId());
    }

    private List<CanvasCartTransaction.StructureSpace> structureSpaces(OfficeDesignFloor floor) {
        return spaceMapper.selectList(floorSpaces(floor).orderByAsc("sort_order").orderByAsc("space_id")).stream()
            .map(space -> new CanvasCartTransaction.StructureSpace(space.getSpaceId(), space.getZoneId(), space.getName(),
                space.getSortOrder(), space.getCanvasZoneId(), space.getFunctionalZone()))
            .toList();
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
        boolean documentManual = SpaceFloorModeService.DOCUMENT_MANUAL.equals(floorMode);

        List<OfficeProjectSpace> treeSpaces = spaceMapper.selectList(new QueryWrapper<OfficeProjectSpace>()
                .eq("project_id", projectId).eq("floor_id", floorId)
                .orderByAsc("sort_order").orderByAsc("space_id"))
            .stream().filter(space -> projectId.equals(space.getProjectId()) && floorId.equals(space.getFloorId()))
            .collect(Collectors.toCollection(ArrayList::new));
        LinkedHashMap<String, CanvasZone> canvasById = new LinkedHashMap<>();
        for (CanvasZone zone : canvasZones) canvasById.putIfAbsent(zone.id(), zone);

        Map<String, OfficeProjectSpace> spaceById = new HashMap<>();
        Map<String, OfficeProjectSpace> boundByCanvasId = new HashMap<>();
        for (OfficeProjectSpace space : treeSpaces) {
            if (StringUtils.hasText(space.getSpaceId())) spaceById.put(space.getSpaceId(), space);
            if (StringUtils.hasText(space.getCanvasZoneId())) boundByCanvasId.putIfAbsent(space.getCanvasZoneId(), space);
        }

        LocalDateTime now = LocalDateTime.now();
        LinkedHashMap<String, OfficeProjectSpace> matched = new LinkedHashMap<>();
        Set<String> matchedIds = new HashSet<>();
        for (CanvasZone zone : canvasById.values()) {
            if (!StringUtils.hasText(zone.structureSpaceId())) continue;
            OfficeProjectSpace target = spaceById.get(zone.structureSpaceId());
            if (target != null && matchedIds.add(target.getSpaceId())) matched.put(zone.id(), target);
        }
        for (CanvasZone zone : canvasById.values()) {
            if (matched.containsKey(zone.id())) continue;
            OfficeProjectSpace target = boundByCanvasId.get(zone.id());
            if (target != null && matchedIds.add(target.getSpaceId())) matched.put(zone.id(), target);
        }
        if (!documentManual) {
            Map<String, OfficeProjectSpace> unboundByName = new HashMap<>();
            for (OfficeProjectSpace space : treeSpaces) {
                if (matchedIds.contains(space.getSpaceId())) continue;
                unboundByName.putIfAbsent(nameKey(space.getName()), space);
            }
            for (CanvasZone zone : canvasById.values()) {
                if (matched.containsKey(zone.id())) continue;
                OfficeProjectSpace target = unboundByName.remove(nameKey(zone.name()));
                if (target != null && matchedIds.add(target.getSpaceId())) matched.put(zone.id(), target);
            }
        }

        List<OfficeProjectSpace> removed = new ArrayList<>();
        for (OfficeProjectSpace space : treeSpaces) {
            if (matchedIds.contains(space.getSpaceId())) continue;
            if (StringUtils.hasText(space.getCanvasZoneId())) {
                if (documentManual) {
                    spaceMapper.clearCanvasBinding(space.getSpaceId(), now);
                    space.setCanvasZoneId(null);
                    space.setUpdatedAt(now);
                    changed = true;
                } else {
                    spaceMapper.deleteById(space.getSpaceId());
                    removed.add(space);
                    changed = true;
                }
            }
        }
        treeSpaces.removeAll(removed);

        Set<String> usedNames = new HashSet<>();
        for (OfficeProjectSpace space : treeSpaces) {
            if (!matchedIds.contains(space.getSpaceId())) usedNames.add(nameKey(space.getName()));
        }
        Map<String, String> finalNames = new HashMap<>();
        Set<String> occupiedNames = new HashSet<>(usedNames);
        for (Map.Entry<String, OfficeProjectSpace> entry : matched.entrySet()) {
            CanvasZone zone = canvasById.get(entry.getKey());
            OfficeProjectSpace row = entry.getValue();
            if (nameKey(row.getName()).equals(nameKey(zone.name()))) occupiedNames.add(nameKey(zone.name()));
        }
        for (CanvasZone zone : canvasById.values()) {
            OfficeProjectSpace row = matched.get(zone.id());
            if (row == null) continue;
            boolean nameChanged = !nameKey(row.getName()).equals(nameKey(zone.name()));
            if (!nameChanged || !renamedZones.contains(zone.id())) continue;
            if (!occupiedNames.add(nameKey(zone.name()))) {
                throw new BusinessException(409, "空间名称「" + zone.name() + "」已存在，请修改后重试");
            }
            finalNames.put(zone.id(), zone.name());
        }
        for (CanvasZone zone : canvasById.values()) {
            OfficeProjectSpace row = matched.get(zone.id());
            if (row == null || finalNames.containsKey(zone.id())) continue;
            String desired = zone.name();
            if (!nameKey(row.getName()).equals(nameKey(desired)) && occupiedNames.contains(nameKey(desired))) {
                desired = uniqueSpaceName(desired, occupiedNames);
            }
            occupiedNames.add(nameKey(desired));
            finalNames.put(zone.id(), desired);
        }
        for (CanvasZone zone : canvasById.values()) {
            OfficeProjectSpace row = matched.get(zone.id());
            if (row == null) continue;
            String finalName = finalNames.get(zone.id());
            if (!nameKey(row.getName()).equals(nameKey(finalName))) {
                String tempName = SpaceStructureService.temporaryName();
                spaceMapper.updateName(row.getSpaceId(), tempName);
                row.setName(tempName);
            }
        }
        int nextSortOrder = treeSpaces.stream().map(OfficeProjectSpace::getSortOrder)
            .filter(Objects::nonNull).mapToInt(Integer::intValue).max().orElse(-1) + 1;
        for (CanvasZone zone : canvasById.values()) {
            OfficeProjectSpace row = matched.get(zone.id());
            if (row == null) continue;
            String finalName = finalNames.get(zone.id());
            String desiredFunctionalZone = desiredFunctionalZone(zone);
            boolean rowChanged = !Objects.equals(row.getName(), finalName)
                || !Objects.equals(row.getCanvasZoneId(), zone.id())
                || !Objects.equals(row.getFunctionalZone(), desiredFunctionalZone);
            row.setName(finalName);
            row.setCanvasZoneId(zone.id());
            row.setFunctionalZone(desiredFunctionalZone);
            if (rowChanged) {
                row.setUpdatedAt(now);
                spaceMapper.updateById(row);
                changed = true;
            }
        }
        if (!documentManual) {
            for (CanvasZone zone : canvasById.values()) {
                if (matched.containsKey(zone.id())) continue;
                String name = zone.name();
                if (occupiedNames.contains(nameKey(name))) name = uniqueSpaceName(name, occupiedNames);
                occupiedNames.add(nameKey(name));
                OfficeProjectSpace created = new OfficeProjectSpace();
                created.setSpaceId(IdGenerator.spatialId("OSP"));
                created.setProjectId(projectId);
                created.setFloorId(floorId);
                created.setZoneId(null);
                created.setFunctionalZone(desiredFunctionalZone(zone));
                created.setName(name);
                created.setSortOrder(nextSortOrder++);
                created.setCanvasZoneId(zone.id());
                created.setCreatedAt(now);
                created.setUpdatedAt(now);
                spaceMapper.insert(created);
                changed = true;
            }
        }
        if (bumpRevision && changed) projectMapper.bumpSpaceStructureRevision(projectId, now);
    }

    private String desiredFunctionalZone(CanvasZone zone) {
        return zone.functionalZone() != null ? zone.functionalZone() : SpaceFunctionalZones.OTHER;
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

    /** 结构树删除已绑定画布的空间时，同步删除画布空间、空间内对象并清理/拆分选品清单行。 */
    void deleteCanvasZones(String floorId, Set<String> canvasZoneIds, LocalDateTime now) {
        if (!StringUtils.hasText(floorId) || canvasZoneIds == null || canvasZoneIds.isEmpty()) return;
        OfficeCanvas latest = canvasMapper.selectLatestFullByFloor(floorId);
        if (latest == null || !StringUtils.hasText(latest.getObjectsJson())) return;
        JsonNode root;
        try {
            root = objectMapper.readTree(latest.getObjectsJson());
        } catch (JsonProcessingException error) {
            throw new BusinessException("空间删除同步到画布失败", error);
        }
        if (!(root instanceof ArrayNode objects)) return;
        boolean found = false;
        for (JsonNode node : objects) {
            if (!"zone".equals(node.path("kind").asText())) continue;
            if (!canvasZoneIds.contains(node.path("id").asText())) continue;
            found = true;
            if (node.path("locked").asBoolean(false)) {
                String name = node.path("name").asText("空间");
                throw new BusinessException("空间「" + name + "」已锁定，请先解锁后再删除");
            }
        }
        if (!found) return;
        List<OfficeCart> persistedCart = cartMapper.selectList(new QueryWrapper<OfficeCart>()
            .eq("project_id", floorId)
            .orderByAsc("created_at").orderByAsc("line_id"));
        CartDeletionPlan plan = planZoneDeletion(objects, persistedCart, canvasZoneIds, now);
        applyCartPlan(floorId, persistedCart, plan.nextCart(), now);
        try {
            boolean noZones = java.util.stream.StreamSupport.stream(plan.objects().spliterator(), false)
                .noneMatch(node -> "zone".equals(node.path("kind").asText()));
            appendCanvasRevision(canvasMapper, objectMapper, latest, plan.objects(), now, noZones || Boolean.TRUE.equals(latest.getBlank()));
        } catch (JsonProcessingException error) {
            throw new BusinessException("空间删除同步到画布失败", error);
        }
    }

    private CartDeletionPlan planZoneDeletion(ArrayNode objects, List<OfficeCart> persistedCart,
                                              Set<String> excluded, LocalDateTime now) {
        Map<String, String> zoneNames = new LinkedHashMap<>();
        for (JsonNode node : objects) {
            if ("zone".equals(node.path("kind").asText())) {
                zoneNames.put(node.path("id").asText(), node.path("name").asText(""));
            }
        }
        Map<String, List<FurnitureRef>> furnitureByLine = new HashMap<>();
        for (JsonNode node : objects) {
            if (!"furniture".equals(node.path("kind").asText())) continue;
            String lineId = node.path("productSelection").path("cartLineId").asText("");
            String productId = node.path("productId").asText("");
            if (lineId.isBlank() || productId.isBlank()) continue;
            furnitureByLine.computeIfAbsent(lineId, ignored -> new ArrayList<>())
                .add(new FurnitureRef(node.path("id").asText(""), node.path("zoneId").asText(""), productId));
        }
        List<CartRow> rows = new ArrayList<>();
        for (OfficeCart line : persistedCart) {
            String zoneId = StringUtils.hasText(line.getZoneId()) ? line.getZoneId() : null;
            rows.add(new CartRow(line.getLineId(), zoneId, Objects.toString(line.getZoneName(), ""),
                line.getProductId(), line.getQty() == null ? 0 : line.getQty()));
        }
        Set<String> affectedIds = new HashSet<>();
        for (CartRow line : rows) {
            boolean ownerAffected = line.zoneId() != null && excluded.contains(line.zoneId());
            boolean furnitureAffected = furnitureByLine.getOrDefault(line.lineId(), List.of()).stream()
                .anyMatch(item -> item.productId().equals(line.productId()) && excluded.contains(item.zoneId()));
            if (ownerAffected || furnitureAffected) affectedIds.add(line.lineId());
        }
        Map<String, String> bindings = new HashMap<>();
        List<CartRow> nextCart = new ArrayList<>();
        Set<String> usedLineIds = new HashSet<>();
        for (CartRow line : rows) usedLineIds.add(line.lineId());
        for (CartRow line : rows) {
            if (!affectedIds.contains(line.lineId())) {
                nextCart.add(line);
                continue;
            }
            List<FurnitureRef> references = furnitureByLine.getOrDefault(line.lineId(), List.of()).stream()
                .filter(item -> item.productId().equals(line.productId())).toList();
            LinkedHashMap<String, List<FurnitureRef>> groups = new LinkedHashMap<>();
            int removed = 0;
            for (FurnitureRef item : references) {
                if (excluded.contains(item.zoneId())) {
                    removed++;
                    continue;
                }
                if (!zoneNames.containsKey(item.zoneId())) continue;
                groups.computeIfAbsent(item.zoneId(), ignored -> new ArrayList<>()).add(item);
            }
            boolean ownerDeleted = line.zoneId() != null && excluded.contains(line.zoneId());
            int quantity = Math.max(0, line.qty() - removed);
            if (groups.isEmpty()) {
                if (!ownerDeleted && quantity > 0) {
                    nextCart.add(new CartRow(line.lineId(), line.zoneId(), line.zoneName(), line.productId(), quantity));
                }
                continue;
            }
            int linkedCount = groups.values().stream().mapToInt(List::size).sum();
            if (quantity < linkedCount) {
                throw new BusinessException("共享选品数量不足，请先核对全案清单");
            }
            String keepZoneId = line.zoneId() != null && groups.containsKey(line.zoneId())
                ? line.zoneId() : groups.keySet().iterator().next();
            List<CartRow> lineRows = new ArrayList<>();
            for (Map.Entry<String, List<FurnitureRef>> entry : groups.entrySet()) {
                String zoneId = entry.getKey();
                String newLineId = zoneId.equals(keepZoneId) ? line.lineId() : nextCartLineId(usedLineIds);
                for (FurnitureRef item : entry.getValue()) bindings.put(item.id(), newLineId);
                lineRows.add(new CartRow(newLineId, zoneId, zoneNames.getOrDefault(zoneId, ""),
                    line.productId(), entry.getValue().size()));
            }
            int surplus = quantity - linkedCount;
            if (!ownerDeleted && surplus > 0) {
                int ownerIndex = -1;
                for (int index = 0; index < lineRows.size(); index++) {
                    if (Objects.equals(lineRows.get(index).zoneId(), line.zoneId())) {
                        ownerIndex = index;
                        break;
                    }
                }
                if (ownerIndex >= 0) {
                    CartRow ownerRow = lineRows.get(ownerIndex);
                    lineRows.set(ownerIndex, new CartRow(ownerRow.lineId(), ownerRow.zoneId(), ownerRow.zoneName(),
                        ownerRow.productId(), ownerRow.qty() + surplus));
                } else {
                    lineRows.add(new CartRow(nextCartLineId(usedLineIds), line.zoneId(), line.zoneName(),
                        line.productId(), surplus));
                }
            }
            nextCart.addAll(lineRows);
        }
        ArrayNode nextObjects = objectMapper.createArrayNode();
        for (JsonNode node : objects) {
            boolean zoneNode = "zone".equals(node.path("kind").asText());
            String id = node.path("id").asText("");
            String zoneId = zoneNode ? id : node.path("zoneId").asText("");
            if (excluded.contains(zoneId)) continue;
            ObjectNode copy = node.deepCopy();
            if ("furniture".equals(node.path("kind").asText())) {
                String rebound = bindings.get(id);
                if (rebound != null && copy.path("productSelection") instanceof ObjectNode selection) {
                    selection.put("cartLineId", rebound);
                }
            }
            nextObjects.add(copy);
        }
        return new CartDeletionPlan(nextObjects, nextCart);
    }

    private void applyCartPlan(String floorId, List<OfficeCart> persisted, List<CartRow> nextRows, LocalDateTime now) {
        Map<String, OfficeCart> current = new HashMap<>();
        for (OfficeCart row : persisted) current.put(row.getLineId(), row);
        Set<String> nextIds = new HashSet<>();
        for (CartRow row : nextRows) {
            if (!nextIds.add(row.lineId())) throw new BusinessException("清理选品清单出现重复行");
        }
        for (OfficeCart existing : persisted) {
            if (!nextIds.contains(existing.getLineId()) && cartMapper.deleteById(existing.getLineId()) != 1) {
                throw new BusinessException(409, "清单行已变化，请刷新后重试");
            }
        }
        for (CartRow row : nextRows) {
            OfficeCart existing = current.get(row.lineId());
            if (existing == null) {
                OfficeCart inserted = new OfficeCart();
                inserted.setLineId(row.lineId());
                inserted.setProjectId(floorId);
                inserted.setZoneId(row.zoneId());
                inserted.setZoneName(row.zoneName());
                inserted.setProductId(row.productId());
                inserted.setQty(row.qty());
                inserted.setCreatedAt(now);
                inserted.setUpdatedAt(now);
                if (cartMapper.insert(inserted) != 1) throw new BusinessException("清单写入失败");
                continue;
            }
            boolean changed = !Objects.equals(existing.getZoneId(), row.zoneId())
                || !Objects.equals(existing.getZoneName(), row.zoneName())
                || !Objects.equals(existing.getProductId(), row.productId())
                || !Objects.equals(existing.getQty(), row.qty());
            if (!changed) continue;
            int updated = cartMapper.update(null, new UpdateWrapper<OfficeCart>()
                .eq("project_id", floorId).eq("line_id", row.lineId())
                .set("zone_id", row.zoneId()).set("zone_name", row.zoneName())
                .set("product_id", row.productId()).set("qty", row.qty()).set("updated_at", now));
            if (updated != 1) throw new BusinessException(409, "清单行已变化，请刷新后重试");
        }
    }

    private static String nextCartLineId(Set<String> usedIds) {
        String id;
        do {
            id = UUID.randomUUID().toString().replace("-", "");
        } while (!usedIds.add(id));
        return id;
    }

    static void appendCanvasRevision(OfficeCanvasMapper canvasMapper, ObjectMapper objectMapper,
                                     OfficeCanvas latest, JsonNode objects, LocalDateTime now) throws JsonProcessingException {
        appendCanvasRevision(canvasMapper, objectMapper, latest, objects, now, latest.getBlank());
    }

    private static void appendCanvasRevision(OfficeCanvasMapper canvasMapper, ObjectMapper objectMapper,
                                             OfficeCanvas latest, JsonNode objects, LocalDateTime now, Boolean blank) throws JsonProcessingException {
        OfficeCanvas clone = new OfficeCanvas();
        clone.setProjectId(latest.getProjectId());
        clone.setRevision((latest.getRevision() == null ? 1 : latest.getRevision()) + 1);
        clone.setSchemeToken(UUID.randomUUID().toString());
        clone.setMode(Boolean.TRUE.equals(blank) ? "overview" : latest.getMode());
        clone.setDesignZoneId(Boolean.TRUE.equals(blank) ? null : latest.getDesignZoneId());
        clone.setObjectsJson(objectMapper.writeValueAsString(objects));
        clone.setFilesJson(latest.getFilesJson());
        clone.setBlank(blank);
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

    private record FurnitureRef(String id, String zoneId, String productId) {}

    private record CartRow(String lineId, String zoneId, String zoneName, String productId, int qty) {}

    private record CartDeletionPlan(ArrayNode objects, List<CartRow> nextCart) {}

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

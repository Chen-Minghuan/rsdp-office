package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.CreateOfficeFloorRequest;
import com.rsdp.officeproduct.importer.office.dto.OfficeFloorDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpaceCategory;
import com.rsdp.officeproduct.importer.office.dto.SpaceStructureDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.entity.OfficeProjectSpace;
import com.rsdp.officeproduct.importer.office.entity.OfficeProjectSpaceZone;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectSpaceMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectSpaceZoneMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.service.spatial.SpaceFunctionalZones;
import com.rsdp.officeproduct.importer.util.IdGenerator;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Stream;

@Service
public class SpaceStructureService {

    private static final Pattern HEX_COLOR = Pattern.compile("^#[0-9A-Fa-f]{6}$");
    private static final int MAX_FLOORS = 50;
    private static final int MAX_ZONES_PER_FLOOR = 100;
    private static final int MAX_SPACES_PER_FLOOR = 500;

    private final OfficeDesignProjectMapper projectMapper;
    private final OfficeDesignFloorMapper floorMapper;
    private final OfficeProjectSpaceZoneMapper zoneMapper;
    private final OfficeProjectSpaceMapper spaceMapper;
    private final SpaceStructureCanvasSynchronizer canvasSynchronizer;
    private final OfficeProjectService projectService;
    private final OfficeProjectAccessService accessService;
    private final OfficeWorkspaceLockMapper workspaceLocks;
    private final SpaceFloorModeService floorModeService;

    public SpaceStructureService(OfficeDesignProjectMapper projectMapper,
                                 OfficeDesignFloorMapper floorMapper,
                                 OfficeProjectSpaceZoneMapper zoneMapper,
                                 OfficeProjectSpaceMapper spaceMapper,
                                 SpaceStructureCanvasSynchronizer canvasSynchronizer,
                                 OfficeProjectService projectService,
                                 OfficeProjectAccessService accessService,
                                 OfficeWorkspaceLockMapper workspaceLocks,
                                 SpaceFloorModeService floorModeService) {
        this.projectMapper = projectMapper;
        this.floorMapper = floorMapper;
        this.zoneMapper = zoneMapper;
        this.spaceMapper = spaceMapper;
        this.canvasSynchronizer = canvasSynchronizer;
        this.projectService = projectService;
        this.accessService = accessService;
        this.workspaceLocks = workspaceLocks;
        this.floorModeService = floorModeService;
    }

    @Transactional(readOnly = true)
    public SpaceStructureDto get(String projectId) {
        accessService.requireProjectRead(projectId);
        OfficeDesignProject project = requireProject(projectId);
        List<OfficeDesignFloor> floors = loadFloors(project.getProjectId());
        return assemble(project, floors, loadZones(project.getProjectId()), loadSpaces(project.getProjectId()));
    }

    @Transactional
    public void reorderFloorSpaces(String projectId, String floorId, Integer revision, List<String> spaceIds) {
        if (!StringUtils.hasText(projectId) || !StringUtils.hasText(floorId)) throw new BusinessException("楼层参数无效");
        accessService.requirePermission(projectId, OfficeProjectPermission.EDIT);
        workspaceLocks.lockProject(projectId);
        workspaceLocks.lockWorkspace(floorId);
        OfficeDesignFloor floor = floorMapper.selectById(floorId);
        if (floor == null || !projectId.equals(floor.getProjectId())) throw new BusinessException("楼层不属于当前项目");
        Integer currentRevision = projectMapper.readSpaceStructureRevision(projectId);
        if (currentRevision == null) throw new BusinessException("项目不存在");
        if (revision == null || !revision.equals(currentRevision)) {
            throw new BusinessException(409, "空间结构已更新，请刷新后重试");
        }
        List<OfficeProjectSpace> currentSpaces = spaceMapper.selectList(new QueryWrapper<OfficeProjectSpace>()
            .eq("project_id", projectId).eq("floor_id", floorId)
            .orderByAsc("sort_order").orderByAsc("space_id")).stream()
            .filter(space -> projectId.equals(space.getProjectId()) && floorId.equals(space.getFloorId()))
            .toList();
        List<String> currentIds = currentSpaces.stream().map(OfficeProjectSpace::getSpaceId).toList();
        List<String> requestedIds = spaceIds == null ? List.of() : spaceIds.stream().map(SpaceStructureService::cleanId).toList();
        if (spaceIds == null || requestedIds.stream().anyMatch(java.util.Objects::isNull)
            || requestedIds.size() != currentIds.size()
            || new HashSet<>(requestedIds).size() != requestedIds.size()
            || !new HashSet<>(requestedIds).equals(new HashSet<>(currentIds))) {
            throw new BusinessException(409, "排序空间与当前楼层不一致，请刷新后重试");
        }
        if (requestedIds.equals(currentIds)) return;
        LocalDateTime now = LocalDateTime.now();
        for (int index = 0; index < requestedIds.size(); index++) {
            if (spaceMapper.updateSortOrder(requestedIds.get(index), projectId, floorId, index, now) != 1) {
                throw new BusinessException("空间排序保存失败");
            }
        }
        projectMapper.bumpSpaceStructureRevision(projectId, now);
    }

    @Transactional
    public SpaceStructureDto save(String projectId, SpaceStructureDto request) {
        accessService.requirePermission(projectId, OfficeProjectPermission.EDIT);
        if (request == null) {
            throw new BusinessException("空间结构参数不能为空");
        }
        workspaceLocks.lockProject(projectId);
        // 在读修订和修改任何行之前取得所有已有楼层锁，避免与画布的「楼层锁 → 行锁」互等。
        loadFloors(projectId).stream().map(OfficeDesignFloor::getFloorId).sorted()
            .forEach(workspaceLocks::lockWorkspace);
        Integer currentRevision = projectMapper.readSpaceStructureRevision(projectId);
        if (currentRevision == null) throw new BusinessException("项目不存在");
        if (!currentRevision.equals(request.revision())) {
            throw new BusinessException(409, "空间结构已更新，请刷新后重试");
        }

        List<OfficeDesignFloor> existingFloors = loadFloors(projectId);
        List<OfficeProjectSpaceZone> existingZones = loadZones(projectId);
        List<OfficeProjectSpace> existingSpaces = loadSpaces(projectId);
        Map<String, OfficeDesignFloor> floorById = indexById(existingFloors, OfficeDesignFloor::getFloorId);
        Map<String, OfficeProjectSpaceZone> zoneById = indexById(existingZones, OfficeProjectSpaceZone::getZoneId);
        Map<String, OfficeProjectSpace> spaceById = indexById(existingSpaces, OfficeProjectSpace::getSpaceId);

        List<SpaceStructureDto.Floor> normalizedFloors = validateAndNormalize(request, floorById, zoneById, spaceById);
        Set<String> deleteFloorIds = cleanIdSet(request.deletedFloorIds());
        Set<String> deleteZoneIds = cleanIdSet(request.deletedZoneIds());
        Set<String> deleteSpaceIds = cleanIdSet(request.deletedSpaceIds());
        Set<String> requestFloorIds = new HashSet<>();
        Set<String> requestZoneIds = new HashSet<>();
        Set<String> requestSpaceIds = new HashSet<>();
        for (SpaceStructureDto.Floor floor : normalizedFloors) {
            if (floor.floorId() != null) requestFloorIds.add(floor.floorId());
            for (SpaceStructureDto.Zone zone : floor.zones()) {
                if (zone.zoneId() != null) requestZoneIds.add(zone.zoneId());
                for (SpaceStructureDto.Space space : zone.spaces()) {
                    if (space.spaceId() != null) requestSpaceIds.add(space.spaceId());
                }
            }
            for (SpaceStructureDto.Space space : floor.ungroupedSpaces()) {
                if (space.spaceId() != null) requestSpaceIds.add(space.spaceId());
            }
        }
        if (intersects(requestFloorIds, deleteFloorIds) || intersects(requestZoneIds, deleteZoneIds) || intersects(requestSpaceIds, deleteSpaceIds)) {
            throw new BusinessException("同一节点不能同时保存和删除");
        }

        Map<String, Set<String>> deleteCanvasZonesByFloor = new LinkedHashMap<>();
        for (OfficeProjectSpace existing : existingSpaces) {
            if (!deleteSpaceIds.contains(existing.getSpaceId())) continue;
            if (!StringUtils.hasText(existing.getCanvasZoneId())) continue;
            if (deleteFloorIds.contains(existing.getFloorId())) continue;
            deleteCanvasZonesByFloor.computeIfAbsent(existing.getFloorId(), ignored -> new HashSet<>())
                .add(existing.getCanvasZoneId());
        }
        try {
            if (request.newFunctionalZoneNames() != null) {
                if (request.newFunctionalZoneNames().size() > MAX_ZONES_PER_FLOOR) {
                    throw new BusinessException("新增功能分区过多");
                }
                for (String name : request.newFunctionalZoneNames().stream().distinct().toList()) {
                    String code = SpaceFunctionalZones.customCode(name);
                    if (code == null) throw new BusinessException("自定义功能分区名称无效");
                    floorMapper.activateSpaceCategory(projectId, code.substring(SpaceFunctionalZones.CUSTOM_PREFIX.length()));
                }
            }
            Set<String> archived = new HashSet<>();
            for (OfficeSpaceCategory rule : floorMapper.listSpaceCategoryRules(projectId)) {
                if (!rule.available()) archived.add(SpaceFunctionalZones.CUSTOM_PREFIX + rule.name());
            }
            boolean usesArchived = normalizedFloors.stream()
                .flatMap(floor -> Stream.concat(floor.ungroupedSpaces().stream(), floor.zones().stream().flatMap(zone -> zone.spaces().stream())))
                .anyMatch(space -> archived.contains(space.functionalZone()));
            if (usesArchived) throw new BusinessException(409, "功能分区已停用，请刷新后重新选择");
            LocalDateTime now = LocalDateTime.now();
            deleteCanvasZonesByFloor.forEach((floorId, zoneIds) -> canvasSynchronizer.deleteCanvasZones(floorId, zoneIds, now));
            applyChanges(projectId, normalizedFloors, floorById, zoneById, spaceById, deleteFloorIds, deleteZoneIds, deleteSpaceIds);
        } catch (DuplicateKeyException error) {
            throw new BusinessException("楼层、功能分区或空间名称与保留节点重复，请刷新后检查名称", error);
        }
        projectMapper.bumpSpaceStructureRevision(projectId, LocalDateTime.now());
        return get(projectId);
    }

    private void applyChanges(String projectId, List<SpaceStructureDto.Floor> normalizedFloors,
                              Map<String, OfficeDesignFloor> floorById, Map<String, OfficeProjectSpaceZone> zoneById,
                              Map<String, OfficeProjectSpace> spaceById, Set<String> deleteFloorIds,
                              Set<String> deleteZoneIds, Set<String> deleteSpaceIds) {
        LocalDateTime now = LocalDateTime.now();
        // 先释放要删除或改名的名称，允许同一份合法草稿复用旧名称或交换两个节点的名称。
        for (OfficeProjectSpace existing : spaceById.values()) {
            if (deleteSpaceIds.contains(existing.getSpaceId()) && !deleteFloorIds.contains(existing.getFloorId())) {
                spaceMapper.deleteById(existing.getSpaceId());
            }
        }
        for (OfficeProjectSpaceZone existing : zoneById.values()) {
            if (deleteZoneIds.contains(existing.getZoneId()) && !deleteFloorIds.contains(existing.getFloorId())) {
                zoneMapper.deleteById(existing.getZoneId());
            }
        }
        for (OfficeDesignFloor existing : floorById.values()) {
            if (deleteFloorIds.contains(existing.getFloorId())) {
                floorMapper.updateName(existing.getFloorId(), temporaryName(), now);
            }
        }
        for (SpaceStructureDto.Floor floor : normalizedFloors) {
            if (floor.floorId() != null && nameChanged(floorById.get(floor.floorId()).getName(), floor.floorName())) {
                floorMapper.updateName(floor.floorId(), temporaryName(), now);
            }
            for (SpaceStructureDto.Zone zone : floor.zones()) {
                if (zone.zoneId() != null && nameChanged(zoneById.get(zone.zoneId()).getName(), zone.name())) {
                    zoneMapper.updateName(zone.zoneId(), temporaryName());
                }
                stageSpaceRenames(zone.spaces(), spaceById);
            }
            stageSpaceRenames(floor.ungroupedSpaces(), spaceById);
        }

        List<String> resolvedFloorIds = new ArrayList<>();
        for (SpaceStructureDto.Floor floor : normalizedFloors) {
            if (floor.floorId() != null) {
                OfficeDesignFloor existing = floorById.get(floor.floorId());
                if (!existing.getName().equals(floor.floorName())) {
                    CreateOfficeFloorRequest update = new CreateOfficeFloorRequest();
                    update.setName(floor.floorName());
                    projectService.updateFloor(projectId, floor.floorId(), update);
                }
                resolvedFloorIds.add(floor.floorId());
            } else {
                CreateOfficeFloorRequest create = new CreateOfficeFloorRequest();
                create.setName(floor.floorName());
                OfficeFloorDto created = projectService.addFloor(projectId, create);
                resolvedFloorIds.add(created.getFloorId());
            }
        }
        for (String floorId : floorById.keySet().stream().sorted().toList()) {
            if (deleteFloorIds.contains(floorId)) projectService.deleteFloor(projectId, floorId);
        }
        Map<String, Map<String, String>> canvasRenamesByFloor = new HashMap<>();
        Map<String, Map<String, String>> canvasCategoriesByFloor = new HashMap<>();
        for (int floorIndex = 0; floorIndex < normalizedFloors.size(); floorIndex++) {
            SpaceStructureDto.Floor floor = normalizedFloors.get(floorIndex);
            String floorId = resolvedFloorIds.get(floorIndex);
            int spaceSort = 0;
            List<SpaceStructureDto.Zone> zones = floor.zones();
            for (int zoneIndex = 0; zoneIndex < zones.size(); zoneIndex++) {
                SpaceStructureDto.Zone zone = zones.get(zoneIndex);
                String zoneId;
                if (zone.zoneId() != null) {
                    OfficeProjectSpaceZone existing = zoneById.get(zone.zoneId());
                    existing.setFloorId(floorId);
                    existing.setName(zone.name());
                    existing.setColor(zone.color());
                    existing.setSortOrder(zoneIndex);
                    existing.setUpdatedAt(now);
                    zoneMapper.updateById(existing);
                    zoneId = existing.getZoneId();
                } else {
                    OfficeProjectSpaceZone created = new OfficeProjectSpaceZone();
                    created.setZoneId(IdGenerator.spatialId("OSZ"));
                    created.setProjectId(projectId);
                    created.setFloorId(floorId);
                    created.setName(zone.name());
                    created.setColor(zone.color());
                    created.setSortOrder(zoneIndex);
                    created.setCreatedAt(now);
                    created.setUpdatedAt(now);
                    zoneMapper.insert(created);
                    zoneId = created.getZoneId();
                }
                List<SpaceStructureDto.Space> zoneSpaces = zone.spaces();
                for (SpaceStructureDto.Space space : zoneSpaces) {
                    upsertSpace(projectId, floorId, zoneId, space, spaceSort++, now, spaceById,
                        canvasRenamesByFloor, canvasCategoriesByFloor);
                }
            }
            Set<String> submittedZoneIds = new HashSet<>();
            for (SpaceStructureDto.Zone zone : zones) {
                if (zone.zoneId() != null) submittedZoneIds.add(zone.zoneId());
            }
            for (SpaceStructureDto.Space space : floor.ungroupedSpaces()) {
                OfficeProjectSpace existing = spaceById.get(space.spaceId());
                String legacyZoneId = existing == null ? null : existing.getZoneId();
                // 平铺客户端没有提交旧分区时，保留历史归属。显式提交或删除该分区仍按旧树协议处理。
                String preservedZoneId = legacyZoneId != null && !submittedZoneIds.contains(legacyZoneId)
                    && !deleteZoneIds.contains(legacyZoneId) ? legacyZoneId : null;
                upsertSpace(projectId, floorId, preservedZoneId, space, spaceSort++, now, spaceById,
                    canvasRenamesByFloor, canvasCategoriesByFloor);
            }
        }
        canvasRenamesByFloor.forEach((floorId, renames) -> canvasSynchronizer.propagateZoneRenamesToCanvas(floorId, renames,
            canvasCategoriesByFloor.getOrDefault(floorId, Map.of()), now));
        canvasCategoriesByFloor.forEach((floorId, categories) -> {
            if (!canvasRenamesByFloor.containsKey(floorId)) {
                canvasSynchronizer.propagateZoneRenamesToCanvas(floorId, Map.of(), categories, now);
            }
        });
        for (int index = 0; index < normalizedFloors.size(); index++) {
            SpaceStructureDto.Floor floor = normalizedFloors.get(index);
            String floorId = resolvedFloorIds.get(index);
            if (!floor.zones().isEmpty() || !floor.ungroupedSpaces().isEmpty()) {
                floorModeService.markDocumentManual(floorId);
            } else {
                OfficeDesignFloor existing = floorById.get(floorId);
                if (existing != null && SpaceFloorModeService.DOCUMENT_MANUAL.equals(existing.getSpaceMode())
                    && zoneById.values().stream().noneMatch(zone -> floorId.equals(zone.getFloorId()) && !deleteZoneIds.contains(zone.getZoneId()))
                    && spaceById.values().stream().noneMatch(space -> floorId.equals(space.getFloorId()) && !deleteSpaceIds.contains(space.getSpaceId()))) {
                    floorModeService.resetMode(floorId);
                }
            }
        }
        for (String floorId : resolvedFloorIds) {
            canvasSynchronizer.syncFloorFromCanvas(floorId, false);
        }
    }

    static String temporaryName() {
        return "__space_structure_" + UUID.randomUUID();
    }

    private static boolean nameChanged(String oldName, String newName) {
        return !nameKey(oldName).equals(nameKey(newName));
    }

    private void stageSpaceRenames(List<SpaceStructureDto.Space> spaces, Map<String, OfficeProjectSpace> spaceById) {
        for (SpaceStructureDto.Space space : spaces) {
            if (space.spaceId() != null && nameChanged(spaceById.get(space.spaceId()).getName(), space.name())) {
                spaceMapper.updateName(space.spaceId(), temporaryName());
            }
        }
    }

    private void upsertSpace(String projectId, String floorId, String zoneId, SpaceStructureDto.Space space, int sortOrder,
                             LocalDateTime now, Map<String, OfficeProjectSpace> spaceById,
                             Map<String, Map<String, String>> canvasRenamesByFloor,
                             Map<String, Map<String, String>> canvasCategoriesByFloor) {
        String functionalZone = space.functionalZone() == null || space.functionalZone().isBlank()
            ? null : space.functionalZone();
        if (space.spaceId() != null) {
            OfficeProjectSpace existing = spaceById.get(space.spaceId());
            if (functionalZone == null) functionalZone = existing.getFunctionalZone();
            if (StringUtils.hasText(existing.getCanvasZoneId()) && !existing.getName().equals(space.name())) {
                canvasRenamesByFloor.computeIfAbsent(floorId, ignored -> new LinkedHashMap<>())
                    .put(existing.getCanvasZoneId(), space.name());
            }
            if (StringUtils.hasText(existing.getCanvasZoneId()) && functionalZone != null
                && !functionalZone.equals(existing.getFunctionalZone())) {
                canvasCategoriesByFloor.computeIfAbsent(floorId, ignored -> new LinkedHashMap<>())
                    .put(existing.getCanvasZoneId(), functionalZone);
            }
            existing.setFloorId(floorId);
            existing.setZoneId(zoneId);
            existing.setFunctionalZone(functionalZone);
            existing.setName(space.name());
            existing.setSortOrder(sortOrder);
            existing.setUpdatedAt(now);
            spaceMapper.updateTreeFields(existing.getSpaceId(), floorId, zoneId, functionalZone, space.name(), sortOrder, now);
        } else {
            OfficeProjectSpace created = new OfficeProjectSpace();
            created.setSpaceId(IdGenerator.spatialId("OSP"));
            created.setProjectId(projectId);
            created.setFloorId(floorId);
            created.setZoneId(zoneId);
            created.setFunctionalZone(functionalZone);
            created.setName(space.name());
            created.setSortOrder(sortOrder);
            created.setCreatedAt(now);
            created.setUpdatedAt(now);
            spaceMapper.insert(created);
        }
    }

    private List<SpaceStructureDto.Floor> validateAndNormalize(SpaceStructureDto request,
                                                               Map<String, OfficeDesignFloor> floorById,
                                                               Map<String, OfficeProjectSpaceZone> zoneById,
                                                               Map<String, OfficeProjectSpace> spaceById) {
        if (request == null || request.floors() == null || request.floors().isEmpty()) {
            throw new BusinessException("项目至少保留一个楼层");
        }
        if (request.floors().size() > MAX_FLOORS) {
            throw new BusinessException("楼层数量不能超过 " + MAX_FLOORS);
        }
        Set<String> floorNames = new HashSet<>();
        Set<String> seenFloorIds = new HashSet<>();
        Set<String> seenZoneIds = new HashSet<>();
        Set<String> seenSpaceIds = new HashSet<>();
        List<SpaceStructureDto.Floor> result = new ArrayList<>();
        for (SpaceStructureDto.Floor floor : request.floors()) {
            if (floor == null) throw new BusinessException("楼层参数不能为空");
            String floorName = requiredName(floor.floorName(), "楼层名称");
            if (!floorNames.add(nameKey(floorName))) throw new BusinessException("楼层名称不能重复");
            String floorId = cleanId(floor.floorId());
            if (floorId != null) {
                if (!floorById.containsKey(floorId)) throw new BusinessException("楼层不存在");
                if (!seenFloorIds.add(floorId)) throw new BusinessException("楼层不能重复");
            }
            Set<String> zoneNames = new HashSet<>();
            Set<String> spaceNames = new HashSet<>();
            Set<String> zoneColors = new HashSet<>();
            List<SpaceStructureDto.Zone> normalizedZones = new ArrayList<>();
            List<SpaceStructureDto.Space> ungrouped = new ArrayList<>();
            List<SpaceStructureDto.Zone> zones = floor.zones() == null ? List.of() : floor.zones();
            if (zones.size() > MAX_ZONES_PER_FLOOR) {
                throw new BusinessException("每个楼层的功能分区数量不能超过 " + MAX_ZONES_PER_FLOOR);
            }
            List<SpaceStructureDto.Space> ungroupedSpaces = floor.ungroupedSpaces() == null ? List.of() : floor.ungroupedSpaces();
            long spaceCount = zones.stream().mapToLong(zone -> zone == null || zone.spaces() == null ? 0 : zone.spaces().size()).sum()
                + ungroupedSpaces.size();
            if (spaceCount > MAX_SPACES_PER_FLOOR) {
                throw new BusinessException("每个楼层的空间数量不能超过 " + MAX_SPACES_PER_FLOOR);
            }
            int zoneIndex = 0;
            for (SpaceStructureDto.Zone zone : zones) {
                if (zone == null) throw new BusinessException("功能分区参数不能为空");
                String zoneName = requiredName(zone.name(), "功能分区名称");
                if (!zoneNames.add(nameKey(zoneName))) throw new BusinessException("功能分区名称不能重复");
                String zoneId = cleanId(zone.zoneId());
                if (zoneId != null) {
                    OfficeProjectSpaceZone existing = zoneById.get(zoneId);
                    if (existing == null || !existing.getFloorId().equals(floorId)) {
                        throw new BusinessException("功能分区不属于当前楼层");
                    }
                    if (!seenZoneIds.add(zoneId)) throw new BusinessException("功能分区不能重复");
                }
                String color = normalizeColor(zone.color(), zoneIndex, zoneColors);
                zoneIndex++;
                List<SpaceStructureDto.Space> normalizedSpaces = new ArrayList<>();
                List<SpaceStructureDto.Space> spaces = zone.spaces() == null ? List.of() : zone.spaces();
                for (SpaceStructureDto.Space space : spaces) {
                    normalizedSpaces.add(validateSpace(space, floorId, zoneIndex - 1, spaceNames, spaceById, seenSpaceIds));
                }
                normalizedZones.add(new SpaceStructureDto.Zone(zoneId, zoneName, color, zoneIndex - 1, normalizedSpaces));
            }
            for (SpaceStructureDto.Space space : ungroupedSpaces) {
                ungrouped.add(validateSpace(space, floorId, zoneIndex, spaceNames, spaceById, seenSpaceIds));
            }
            result.add(new SpaceStructureDto.Floor(floorId, floorName, null, normalizedZones, ungrouped));
        }
        return result;
    }

    private SpaceStructureDto.Space validateSpace(SpaceStructureDto.Space space, String floorId, int sortOrder, Set<String> spaceNames,
                                                  Map<String, OfficeProjectSpace> spaceById, Set<String> seenSpaceIds) {
        if (space == null) throw new BusinessException("空间参数不能为空");
        String name = requiredName(space.name(), "空间名称");
        if (!spaceNames.add(nameKey(name))) throw new BusinessException("空间名称不能重复");
        String spaceId = cleanId(space.spaceId());
        if (spaceId != null) {
            OfficeProjectSpace existing = spaceById.get(spaceId);
            if (existing == null || !existing.getFloorId().equals(floorId)) {
                throw new BusinessException("空间不属于当前楼层");
            }
            if (!seenSpaceIds.add(spaceId)) throw new BusinessException("空间不能重复");
        }
        return new SpaceStructureDto.Space(spaceId, name, sortOrder, null, validateFunctionalZone(space.functionalZone()));
    }

    private static String validateFunctionalZone(String raw) {
        if (!StringUtils.hasText(raw)) return null;
        String normalized = com.rsdp.officeproduct.importer.service.spatial.SpaceFunctionalZones.normalize(raw);
        if (normalized == null) throw new BusinessException("功能分区无效");
        return normalized;
    }

    private SpaceStructureDto assemble(OfficeDesignProject project, List<OfficeDesignFloor> floors,
                                       List<OfficeProjectSpaceZone> zones, List<OfficeProjectSpace> spaces) {
        List<SpaceStructureDto.Floor> floorDtos = new ArrayList<>();
        for (OfficeDesignFloor floor : floors) {
            List<OfficeProjectSpaceZone> floorZones = zones.stream()
                .filter(zone -> floor.getFloorId().equals(zone.getFloorId()))
                .sorted(Comparator.comparing((OfficeProjectSpaceZone zone) -> zone.getSortOrder() == null ? 0 : zone.getSortOrder())
                    .thenComparing(OfficeProjectSpaceZone::getZoneId))
                .toList();
            List<OfficeProjectSpace> floorSpaces = spaces.stream()
                .filter(space -> floor.getFloorId().equals(space.getFloorId()))
                .sorted(Comparator.comparing((OfficeProjectSpace space) -> space.getSortOrder() == null ? 0 : space.getSortOrder())
                    .thenComparing(OfficeProjectSpace::getSpaceId))
                .toList();
            List<SpaceStructureDto.Zone> zoneDtos = new ArrayList<>();
            Set<String> zoneIds = new HashSet<>();
            for (OfficeProjectSpaceZone zone : floorZones) {
                zoneIds.add(zone.getZoneId());
                List<SpaceStructureDto.Space> zoneSpaces = floorSpaces.stream()
                    .filter(space -> zone.getZoneId().equals(space.getZoneId()))
                    .map(this::toSpaceDto)
                    .toList();
                zoneDtos.add(new SpaceStructureDto.Zone(zone.getZoneId(), zone.getName(), zone.getColor(),
                    zone.getSortOrder(), zoneSpaces));
            }
            List<SpaceStructureDto.Space> ungrouped = floorSpaces.stream()
                .filter(space -> !StringUtils.hasText(space.getZoneId()) || !zoneIds.contains(space.getZoneId()))
                .map(this::toSpaceDto)
                .toList();
            floorDtos.add(new SpaceStructureDto.Floor(floor.getFloorId(), floor.getName(), floor.getSortOrder(),
                zoneDtos, ungrouped, floor.getSpaceMode()));
        }
        int revision = project.getSpaceStructureRevision() == null ? 0 : project.getSpaceStructureRevision();
        return new SpaceStructureDto(project.getProjectId(), revision, floorDtos, List.of(), List.of(), List.of());
    }

    private SpaceStructureDto.Space toSpaceDto(OfficeProjectSpace space) {
        return new SpaceStructureDto.Space(space.getSpaceId(), space.getName(), space.getSortOrder(), space.getCanvasZoneId(), space.getFunctionalZone());
    }

    private List<OfficeDesignFloor> loadFloors(String projectId) {
        return floorMapper.selectList(new QueryWrapper<OfficeDesignFloor>()
            .eq("project_id", projectId)
            .orderByAsc("sort_order").orderByAsc("created_at").orderByAsc("floor_id"));
    }

    private List<OfficeProjectSpaceZone> loadZones(String projectId) {
        return zoneMapper.selectList(new QueryWrapper<OfficeProjectSpaceZone>()
            .eq("project_id", projectId)
            .orderByAsc("sort_order").orderByAsc("zone_id"));
    }

    private List<OfficeProjectSpace> loadSpaces(String projectId) {
        return spaceMapper.selectList(new QueryWrapper<OfficeProjectSpace>()
            .eq("project_id", projectId)
            .orderByAsc("sort_order").orderByAsc("space_id"));
    }

    private OfficeDesignProject requireProject(String projectId) {
        OfficeDesignProject project = StringUtils.hasText(projectId) ? projectMapper.selectById(projectId) : null;
        if (project == null) throw new BusinessException("项目不存在");
        return project;
    }

    private static String normalizeColor(String color, int zoneIndex, Set<String> usedColors) {
        if (StringUtils.hasText(color) && HEX_COLOR.matcher(color.trim()).matches()) {
            String normalized = color.trim().toUpperCase(Locale.ROOT);
            usedColors.add(normalized);
            return normalized;
        }
        return SpaceStructureParseService.nextZoneColor(zoneIndex, usedColors);
    }

    private static String requiredName(String value, String label) {
        if (!StringUtils.hasText(value)) throw new BusinessException(label + "不能为空");
        String name = value.trim().replaceAll("\\s+", " ");
        if (name.length() > 200) throw new BusinessException(label + "不能超过 200 个字符");
        return name;
    }

    private static String cleanId(String value) {
        return StringUtils.hasText(value) ? value.trim() : null;
    }

    private static Set<String> cleanIdSet(List<String> ids) {
        Set<String> result = new HashSet<>();
        if (ids == null) return result;
        for (String value : ids) {
            String id = cleanId(value);
            if (id != null) result.add(id);
        }
        return result;
    }

    private static boolean intersects(Set<String> left, Set<String> right) {
        for (String id : left) {
            if (right.contains(id)) return true;
        }
        return false;
    }

    private static String nameKey(String name) {
        return name == null ? "" : name.trim().toLowerCase(Locale.ROOT);
    }

    private static <T> Map<String, T> indexById(List<T> items, java.util.function.Function<T, String> id) {
        Map<String, T> map = new HashMap<>();
        for (T item : items) map.put(id.apply(item), item);
        return map;
    }
}

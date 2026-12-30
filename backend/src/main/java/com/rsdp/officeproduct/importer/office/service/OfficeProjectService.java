package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.service.spatial.SpaceCategoryCompatibility;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.FloorPlanAnalysis;
import com.rsdp.officeproduct.importer.entity.FloorPlanRoom;
import com.rsdp.officeproduct.importer.entity.FloorPlanSceneRevision;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.entity.spatial.FloorPlanDesignScene;
import com.rsdp.officeproduct.importer.entity.spatial.FloorPlanDocument;
import com.rsdp.officeproduct.importer.entity.spatial.FloorPlanPage;
import com.rsdp.officeproduct.importer.entity.spatial.FloorPlanSourceScene;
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
import com.rsdp.officeproduct.importer.office.dto.AssignableUserDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import com.rsdp.officeproduct.importer.office.dto.CreateOfficeFloorRequest;
import com.rsdp.officeproduct.importer.office.dto.CreateOfficeProjectRequest;
import com.rsdp.officeproduct.importer.office.dto.OfficeFloorDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProjectBudgetDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProjectDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpaceCategory;
import com.rsdp.officeproduct.importer.office.dto.ProjectMemberDto;
import com.rsdp.officeproduct.importer.office.dto.ProjectReferenceImage;
import com.rsdp.officeproduct.importer.office.dto.UpdateOfficeProjectRequest;
import com.rsdp.officeproduct.importer.office.dto.UpdateOfficeRequirementsRequest;
import com.rsdp.officeproduct.importer.office.dto.UpdateProjectMembersRequest;
import com.rsdp.officeproduct.importer.office.dto.UpdateProjectReferencesRequest;
import com.rsdp.officeproduct.importer.office.entity.OfficeCanvas;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.entity.OfficeCart;
import com.rsdp.officeproduct.importer.office.entity.OfficeProjectMember;
import com.rsdp.officeproduct.importer.office.entity.OfficeWorkspace;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectMemberMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProposalConfirmationMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import com.rsdp.officeproduct.importer.office.mapper.RenderPreviewMapper;
import com.rsdp.officeproduct.importer.util.IdGenerator;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import com.rsdp.officeproduct.importer.service.spatial.SpaceFunctionalZones;
import static com.rsdp.officeproduct.importer.office.service.OfficeProjectAccessService.isFactorySales;

@Slf4j
@Service
@RequiredArgsConstructor
public class OfficeProjectService {

    private static final String CUSTOM_DISPLAY_CATEGORY = "CUSTOM:";

    private static final int MAX_REFERENCE_IMAGES = 10;
    private static final String REFERENCE_URL_PREFIX = "/uploads/images/";
    private static final int ASSIGNABLE_USER_LIMIT = 20;

    private final OfficeDesignProjectMapper projectMapper;
    private final OfficeDesignFloorMapper floorMapper;
    private final OfficeProjectMemberMapper memberMapper;
    private final OfficeProjectTeamService projectTeams;
    private final OfficeUserMapper userMapper;
    private final OfficeProjectAccessService accessService;
    private final OfficeAuditService auditService;
    private final OfficeProjectActivityWriter activity;
    private final ObjectMapper objectMapper;
    private final OfficeCartMapper cartMapper;
    private final QuotationCatalog catalog;
    private final SharedCatalogService sharedCatalogService;
    private final OfficeProposalConfirmationMapper confirmationMapper;
    private final OfficeCanvasMapper canvasMapper;
    private final OfficeWorkspaceLockMapper workspaceLocks;
    private final RenderPreviewMapper renderPreviewMapper;
    private final SpaceTemplateMapper spaceTemplateMapper;
    private final FloorPlanAnalysisMapper analysisMapper;
    private final FloorPlanRoomMapper roomMapper;
    private final FloorPlanSceneRevisionMapper sceneRevisionMapper;
    private final FloorPlanDocumentMapper documentMapper;
    private final FloorPlanPageMapper pageMapper;
    private final FloorPlanSourceSceneMapper sourceSceneMapper;
    private final FloorPlanDesignSceneMapper designSceneMapper;
    private final FloorPlanDesignRevisionMapper designRevisionMapper;
    private final FloorPlanCalibrationMapper calibrationMapper;
    private final FloorPlanConfirmationMapper spatialConfirmationMapper;
    private final FloorPlanOperationReceiptMapper operationReceiptMapper;
    private final ApplicationEventPublisher events;
    private final OfficeWorkspaceMapper workspaceMapper;

    public List<OfficeProjectDto> listProjects() {
        return listProjects(true);
    }

    public List<OfficeProjectDto> listProjects(boolean includeBudget) {
        List<OfficeDesignProject> projects = visibleProjects();
        if (projects.isEmpty()) return List.of();

        List<String> projectIds = projects.stream().map(OfficeDesignProject::getProjectId).toList();
        List<OfficeDesignFloor> floors = floorsByProjectIds(projectIds);
        Map<String, List<OfficeDesignFloor>> floorsByProject = floors.stream()
            .collect(Collectors.groupingBy(OfficeDesignFloor::getProjectId));
        Map<String, List<OfficeProjectMember>> membersByProject = membersByProject(projectIds);
        Map<String, OfficeUser> usersById = usersById(membersByProject);
        boolean external = isFactorySales(accessService.currentUserOrNull());
        Map<String, List<OfficeProjectDto.Team>> teams = external ? Map.of() : projectTeams.teamsByProject(projectIds);
        Map<String, String> workspaceNames = workspaceNamesByProject(projects);
        Map<String, ProjectBudget> budgets = includeBudget && !external
            ? budgetsByProject(projectIds, floors) : Map.of();
        Set<String> confirmedFloorIds = confirmedFloorIds(floors);
        Map<String, List<String>> zoneIdsByFloor = zoneIdsByFloor(floors);
        Map<String, Map<String, Integer>> cartQtyByZoneByFloor = cartQtyByZoneByFloor(floors);
        return projects.stream()
            .map(project -> {
                List<OfficeDesignFloor> projectFloors = floorsByProject.getOrDefault(project.getProjectId(), List.of());
                OfficeProjectDto dto = toProjectDto(project, projectFloors,
                    membersByProject.getOrDefault(project.getProjectId(), List.of()), usersById,
                    teams.getOrDefault(project.getProjectId(), List.of()));
                dto.setWorkspaceName(StringUtils.hasText(project.getWorkspaceId())
                    ? workspaceNames.get(project.getWorkspaceId()) : null);
                dto.setZoneTotal(projectFloors.stream()
                    .mapToInt(floor -> zoneIdsByFloor.getOrDefault(floor.getFloorId(), List.of()).size()).sum());
                int zoneDelivered = 0;
                for (OfficeDesignFloor floor : projectFloors) {
                    if (!confirmedFloorIds.contains(floor.getFloorId())) {
                        continue;
                    }
                    Map<String, Integer> qtyByZone = cartQtyByZoneByFloor.getOrDefault(floor.getFloorId(), Map.of());
                    for (String zoneId : zoneIdsByFloor.getOrDefault(floor.getFloorId(), List.of())) {
                        if (qtyByZone.getOrDefault(zoneId, 0) > 0) {
                            zoneDelivered++;
                        }
                    }
                }
                dto.setZoneDelivered(zoneDelivered);
                ProjectBudget budget = budgets.get(project.getProjectId());
                if (budget != null) {
                    dto.setBudgetTotal(budget.total());
                    dto.setBudgetStatus(budget.status());
                }
                return dto;
            })
            .toList();
    }

    public Map<String, OfficeProjectBudgetDto> listProjectBudgets() {
        if (accessService.isSystemAdminView() || isFactorySales(accessService.currentUserOrNull())) return Map.of();
        List<String> projectIds = visibleProjects().stream().map(OfficeDesignProject::getProjectId).toList();
        if (projectIds.isEmpty()) return Map.of();

        return budgetsByProject(projectIds, floorsByProjectIds(projectIds)).entrySet().stream()
            .collect(Collectors.toMap(Map.Entry::getKey,
                entry -> new OfficeProjectBudgetDto(entry.getValue().total(), entry.getValue().status())));
    }

    private List<OfficeDesignProject> visibleProjects() {
        Set<String> accessible = accessService.accessibleProjectIds();
        if (accessible != null && accessible.isEmpty()) return List.of();

        List<OfficeDesignProject> projects = projectMapper.selectList(new QueryWrapper<OfficeDesignProject>()
            .in(accessible != null, "project_id", accessible).orderByAsc("created_at").orderByAsc("project_id"));
        return accessible == null ? projects : projects.stream()
            .filter(project -> accessible.contains(project.getProjectId())).toList();
    }

    private List<OfficeDesignFloor> floorsByProjectIds(List<String> projectIds) {
        return floorMapper.selectList(new QueryWrapper<OfficeDesignFloor>()
            .in("project_id", projectIds).orderByAsc("sort_order").orderByAsc("created_at").orderByAsc("floor_id"));
    }

    private Map<String, ProjectBudget> budgetsByProject(List<String> projectIds, List<OfficeDesignFloor> floors) {
        Map<String, ProjectBudget> budgets = new HashMap<>();
        projectIds.forEach(projectId -> budgets.put(projectId, ProjectBudget.complete()));
        if (floors.isEmpty()) {
            return budgets;
        }

        Map<String, String> projectIdByFloorId = floors.stream()
            .collect(Collectors.toMap(OfficeDesignFloor::getFloorId, OfficeDesignFloor::getProjectId));
        List<OfficeCart> carts = cartMapper.selectList(new QueryWrapper<OfficeCart>().in("project_id", projectIdByFloorId.keySet()));
        if (carts.isEmpty()) {
            return budgets;
        }

        Set<String> projectIdsWithCart = carts.stream()
            .map(cart -> projectIdByFloorId.get(cart.getProjectId()))
            .filter(Objects::nonNull)
            .collect(Collectors.toSet());
        try {
            Set<String> usedVariantIds = carts.stream()
                .filter(cart -> cart.getQty() != null && cart.getQty() > 0)
                .map(OfficeCart::getProductId).filter(StringUtils::hasText).collect(Collectors.toSet());
            var prices = catalog.projectBudgetPrices(sharedCatalogService.resolveViewMode(), projectIdsWithCart, usedVariantIds);

            for (OfficeCart cart : carts) {
                String projectId = projectIdByFloorId.get(cart.getProjectId());
                if (projectId == null || cart.getQty() == null || cart.getQty() <= 0) {
                    continue;
                }
                BigDecimal price = cart.getProductId() == null ? null : prices.apply(projectId, cart.getProductId());
                if (price == null) {
                    budgets.computeIfPresent(projectId, (ignored, budget) -> budget.pendingPricing());
                    continue;
                }
                budgets.computeIfPresent(projectId, (ignored, budget) -> budget.add(price.multiply(BigDecimal.valueOf(cart.getQty()))));
            }
        } catch (RuntimeException catalogUnavailable) {
            log.warn("项目预算批量查价失败，将展示为不可用: {}", catalogUnavailable.getMessage());
            projectIdsWithCart.forEach(projectId -> budgets.put(projectId, ProjectBudget.unavailable()));
        }
        return budgets;
    }

    @Transactional
    public OfficeProjectDto createProject(CreateOfficeProjectRequest request) {
        String workspaceId = accessService.workspaceForProjectCreation();
        if (request == null) {
            throw new BusinessException("项目参数不能为空");
        }
        OfficeUser creator = workspaceId == null ? null : accessService.currentUserOrNull();
        boolean createsAsLeader = creator != null && "USER".equalsIgnoreCase(creator.getRole());
        String projectName = requiredName(request.getName(), "项目名称");
        if (request.getFloors() == null || request.getFloors().isEmpty()) {
            throw new BusinessException("至少规划一个楼层");
        }
        List<String> floorNames = new ArrayList<>();
        Set<String> uniqueNames = new HashSet<>();
        for (CreateOfficeFloorRequest floor : request.getFloors()) {
            if (floor == null) {
                throw new BusinessException("楼层参数不能为空");
            }
            String floorName = requiredName(floor.getName(), "楼层名称");
            if (!uniqueNames.add(normalizeName(floorName))) {
                throw new BusinessException("楼层名称不能重复");
            }
            floorNames.add(floorName);
        }
        boolean assignTeams = request.getTeamIds() != null && !request.getTeamIds().isEmpty();
        if (createsAsLeader && assignTeams) {
            throw new AccessDeniedException("只有经销商主号可以指派项目小组");
        }
        if (createsAsLeader && StringUtils.hasText(request.getLeaderUserId())
                && !creator.getUserId().equals(request.getLeaderUserId().trim())) {
            throw new AccessDeniedException("项目负责人创建项目时须由本人担任负责人");
        }
        var change = OfficeProjectTeamService.Change.NONE;
        boolean membersProvided = assignTeams || StringUtils.hasText(request.getLeaderUserId())
            || (request.getCollaboratorUserIds() != null && !request.getCollaboratorUserIds().isEmpty());
        List<String> collaboratorIds = List.of();
        String leaderUserId = null;
        if (membersProvided || workspaceId != null) {
            leaderUserId = createsAsLeader ? creator.getUserId() : requiredLeader(request.getLeaderUserId());
            collaboratorIds = collaboratorIds(leaderUserId, request.getCollaboratorUserIds());
            Set<String> sales = lockSales(workspaceId, collaboratorIds);
            if (assignTeams) {
                change = projectTeams.prepare(workspaceId, null, request.getTeamIds(), List.of(), request.getTeamVersions());
                collaboratorIds = change.includeEmployees(leaderUserId, collaboratorIds);
            }
            validateMembers(workspaceId, leaderUserId, collaboratorIds, sales);
        }

        LocalDateTime now = LocalDateTime.now();
        OfficeDesignProject project = new OfficeDesignProject();
        project.setProjectId(IdGenerator.spatialId("OPRJ"));
        project.setName(projectName);
        project.setStatus("DESIGNING");
        project.setCustomerRequirements(DecisionRequirementTextComposer.normalizeNumbering(
            request.getCustomerRequirements() == null ? "" : request.getCustomerRequirements()));
        project.setRequirementsRevision(1);
        project.setSpaceStructureRevision(0);
        project.setWorkspaceId(workspaceId);
        project.setCreatedAt(now);
        project.setUpdatedAt(now);
        projectMapper.insert(project);

        List<OfficeDesignFloor> floors = new ArrayList<>();
        for (int i = 0; i < floorNames.size(); i++) {
            OfficeDesignFloor floor = newFloor(project.getProjectId(), floorNames.get(i), i, now);
            floorMapper.insert(floor);
            floors.add(floor);
        }
        List<OfficeProjectMember> members = new ArrayList<>();
        if (leaderUserId != null) {
            members = saveMembers(project.getProjectId(), leaderUserId, collaboratorIds, now, Map.of(), List.of());
            if (assignTeams) projectTeams.apply(project, change, accessService.currentUserId());
        }
        activity.created(project.getProjectId(), creator);
        return toProjectDto(project, floors, members, usersById(members));
    }

    @Transactional
    public OfficeFloorDto addFloor(String projectId, CreateOfficeFloorRequest request) {
        accessService.requirePermission(projectId, OfficeProjectPermission.EDIT);
        requireProject(projectId);
        workspaceLocks.lockProject(projectId);
        if (request == null) {
            throw new BusinessException("楼层参数不能为空");
        }
        String name = requiredName(request.getName(), "楼层名称");
        ensureFloorNameAvailable(projectId, name, null);
        LocalDateTime now = LocalDateTime.now();
        OfficeDesignFloor floor = newFloor(projectId, name, floorMapper.nextSortOrder(projectId), now);
        try {
            floorMapper.insert(floor);
        } catch (DuplicateKeyException e) {
            throw new BusinessException("楼层名称不能重复");
        }
        bumpSpaceStructureRevision(projectId);
        return toFloorDto(floor);
    }

    @Transactional
    public OfficeProjectDto updateProject(String projectId, UpdateOfficeProjectRequest request) {
        accessService.requirePermission(projectId, OfficeProjectPermission.EDIT);
        OfficeDesignProject project = requireProject(projectId);
        if (request == null) {
            throw new BusinessException("项目参数不能为空");
        }
        project.setName(requiredName(request.getName(), "项目名称"));
        project.setUpdatedAt(LocalDateTime.now());
        projectMapper.updateName(projectId, project.getName(), project.getUpdatedAt());
        List<OfficeDesignFloor> floors = floors(projectId);
        List<OfficeProjectMember> members = members(projectId);
        return toProjectDto(project, floors, members, usersById(members));
    }

    @Transactional
    public String updateStatus(String projectId, String status) {
        accessService.requireStatusManager(projectId);
        requireProject(projectId);
        if (status == null || !Set.of("DESIGNING", "DELIVERING", "COMPLETED").contains(status)) {
            throw new BusinessException("项目阶段必须为设计中、交付中或已完成");
        }
        if (projectMapper.updateStatus(projectId, status, LocalDateTime.now()) == 1) {
            auditService.record("PROJECT_STATUS_CHANGED", "PROJECT", projectId, "status=" + status);
        }
        return status;
    }

    @Transactional
    public OfficeFloorDto updateFloor(String projectId, String floorId, CreateOfficeFloorRequest request) {
        accessService.requirePermission(projectId, OfficeProjectPermission.EDIT);
        requireProject(projectId);
        workspaceLocks.lockProject(projectId);
        OfficeDesignFloor floor = StringUtils.hasText(floorId) ? floorMapper.selectById(floorId) : null;
        if (floor == null || !projectId.equals(floor.getProjectId())) {
            throw new BusinessException("楼层不存在");
        }
        if (request == null) {
            throw new BusinessException("楼层参数不能为空");
        }
        String name = requiredName(request.getName(), "楼层名称");
        ensureFloorNameAvailable(projectId, name, floorId);
        floor.setName(name);
        floor.setUpdatedAt(LocalDateTime.now());
        try {
            // 只写名称列：与参考图等其它列的并发保存互不覆盖（整行 updateById 会用旧快照覆盖对方）。
            floorMapper.updateName(floorId, floor.getName(), floor.getUpdatedAt());
        } catch (DuplicateKeyException e) {
            throw new BusinessException("楼层名称不能重复");
        }
        bumpSpaceStructureRevision(projectId);
        return toFloorDto(floor);
    }

    /**
     * 删除楼层及其全部楼层数据。楼层 ID 同时是画布/图纸等业务表 project_id 的隔离键，
     * 需在同一事务内按子表→父表顺序清理；历史报价单（office_quotation 快照）保留。
     */
    @Transactional
    public void deleteFloor(String projectId, String floorId) {
        accessService.requirePermission(projectId, OfficeProjectPermission.EDIT);
        requireProject(projectId);
        // 项目级锁：串行化同项目的并发楼层删除；楼层归属与末层计数必须在锁内重新核验，
        // 否则两个请求删除不同楼层时可能都读到旧的楼层数而把项目删成零层。
        workspaceLocks.lockProject(projectId);
        OfficeDesignFloor floor = StringUtils.hasText(floorId) ? floorMapper.selectById(floorId) : null;
        if (floor == null || !projectId.equals(floor.getProjectId())) {
            throw new BusinessException("楼层不存在");
        }
        Long floorCount = floorMapper.selectCount(new QueryWrapper<OfficeDesignFloor>().eq("project_id", projectId));
        if (floorCount == null || floorCount <= 1) {
            throw new BusinessException("项目至少需要保留一个楼层");
        }
        // 与画布/购物车等写入共用楼层锁，串行化并发保存（锁顺序固定为项目锁 → 楼层锁）。
        workspaceLocks.lockWorkspace(floorId);
        // 识别以楼层行的 KEY SHARE 锁校验归属，删除须先独占该行，再读取待清理批次。
        if (floorMapper.lockForDeletion(floorId) == null) {
            throw new BusinessException("楼层不存在");
        }

        // 识别批次（floor_plan_analysis.project_id 存楼层 ID）。
        List<String> analysisIds = analysisMapper.selectList(new QueryWrapper<FloorPlanAnalysis>()
                .eq("project_id", floorId).select("analysis_id"))
            .stream().map(FloorPlanAnalysis::getAnalysisId).toList();
        // 遗留空间场景链路（SpatialSceneController 仍在用），design_scene 按 project_id 挂载。
        List<String> sceneIds = designSceneMapper.selectList(new QueryWrapper<FloorPlanDesignScene>()
                .eq("project_id", floorId).select("scene_id"))
            .stream().map(FloorPlanDesignScene::getSceneId).toList();
        if (!sceneIds.isEmpty()) {
            operationReceiptMapper.deleteBySceneIds(sceneIds);
            spatialConfirmationMapper.delete(new QueryWrapper<com.rsdp.officeproduct.importer.entity.spatial.FloorPlanConfirmation>()
                .in("scene_id", sceneIds));
            calibrationMapper.deleteBySceneIds(sceneIds);
            designRevisionMapper.deleteBySceneIds(sceneIds);
            designSceneMapper.delete(new QueryWrapper<FloorPlanDesignScene>().in("scene_id", sceneIds));
        }
        // 图纸文档链路：document → page → source_scene（source_scene.analysis_id 引用识别批次，须先于批次删除）。
        List<String> assetIds = documentMapper.selectList(new QueryWrapper<FloorPlanDocument>()
                .eq("project_id", floorId).select("asset_id"))
            .stream().map(FloorPlanDocument::getAssetId).toList();
        if (!assetIds.isEmpty()) {
            List<String> pageIds = pageMapper.selectList(new QueryWrapper<FloorPlanPage>()
                    .in("asset_id", assetIds).select("page_id"))
                .stream().map(FloorPlanPage::getPageId).toList();
            if (!pageIds.isEmpty()) {
                sourceSceneMapper.delete(new QueryWrapper<FloorPlanSourceScene>().in("page_id", pageIds));
                pageMapper.delete(new QueryWrapper<FloorPlanPage>().in("page_id", pageIds));
            }
            documentMapper.delete(new QueryWrapper<FloorPlanDocument>().in("asset_id", assetIds));
        }
        if (!analysisIds.isEmpty()) {
            sceneRevisionMapper.delete(new QueryWrapper<FloorPlanSceneRevision>().in("analysis_id", analysisIds));
            roomMapper.delete(new QueryWrapper<FloorPlanRoom>().in("analysis_id", analysisIds));
            analysisMapper.delete(new QueryWrapper<FloorPlanAnalysis>().in("analysis_id", analysisIds));
        }
        // 效果图、空间模板、购物车、画布（project_id 存楼层 ID）。
        renderPreviewMapper.deleteByProject(floorId);
        spaceTemplateMapper.deleteByProject(floorId);
        cartMapper.delete(new QueryWrapper<OfficeCart>().eq("project_id", floorId));
        canvasMapper.delete(new QueryWrapper<OfficeCanvas>().eq("project_id", floorId));
        // 房间方案与方案确认（FK 引用楼层行，须先于楼层删除；确认记录先按惯例置 retired）。
        canvasMapper.deleteRoomSchemes(floorId);
        canvasMapper.retireProposalConfirmations(floorId);
        confirmationMapper.deleteByFloor(floorId);

        floorMapper.deleteById(floorId);
        bumpSpaceStructureRevision(projectId);
        auditService.record("FLOOR_DELETED", "PROJECT", projectId, "floorId=" + floorId + "; name=" + floor.getName());
    }

    private void bumpSpaceStructureRevision(String projectId) {
        projectMapper.bumpSpaceStructureRevision(projectId, LocalDateTime.now());
    }

    @Transactional
    public OfficeProjectDto updateRequirements(String projectId, UpdateOfficeRequirementsRequest request) {
        accessService.requirePermission(projectId, OfficeProjectPermission.EDIT);
        requireProject(projectId);
        if (request == null || request.getCustomerRequirements() == null) {
            throw new BusinessException("客户需求不能为空");
        }
        projectMapper.updateRequirements(projectId,
            DecisionRequirementTextComposer.normalizeNumbering(request.getCustomerRequirements()), LocalDateTime.now());
        OfficeDesignProject project = requireProject(projectId);
        List<OfficeDesignFloor> floors = floors(projectId);
        List<OfficeProjectMember> members = members(projectId);
        return toProjectDto(project, floors, members, usersById(members));
    }

    public List<ProjectMemberDto> listMembers(String projectId) {
        accessService.requireProjectRead(projectId);
        requireProject(projectId);
        List<OfficeProjectMember> members = members(projectId);
        Map<String, OfficeUser> usersById = usersById(members);
        return members.stream().map(member -> toMemberDto(member, usersById.get(member.getUserId()))).toList();
    }

    /** 在项目锁内比对实际变更。客户端提交完整名单也不能借此越权移人、换负责人或改授权。 */
    @Transactional
    public OfficeProjectDto replaceMembers(String projectId, UpdateProjectMembersRequest request) {
        if (request == null) throw new BusinessException("成员参数不能为空");
        OfficeDesignProject project = requireProject(projectId);
        String leaderId = requiredLeader(request.getLeaderUserId());
        List<String> collaboratorIds = collaboratorIds(leaderId, request.getCollaboratorUserIds());
        Set<String> sales = lockSales(project.getWorkspaceId(), collaboratorIds);
        memberMapper.lockProjectMembers(projectId);
        List<OfficeProjectMember> previous = members(projectId);
        var rights = accessService.memberRights(project, previous);
        if (!rights.add()) throw new AccessDeniedException("无权添加项目成员");
        Set<String> originalIds = previous.stream().map(OfficeProjectMember::getUserId).collect(Collectors.toSet());
        if (request.getExpectedMemberIds() != null && !originalIds.equals(new HashSet<>(request.getExpectedMemberIds()))) {
            throw new BusinessException(409, "项目成员已变更，请刷新后重试");
        }
        if (!rights.grant() && (request.getPermissions() != null || previous.stream().noneMatch(member ->
                OfficeProjectMember.ROLE_LEADER.equals(member.getRole()) && leaderId.equals(member.getUserId())))) {
            throw new AccessDeniedException("只有工作区主号可以授权或更换负责人");
        }
        var change = OfficeProjectTeamService.Change.NONE;
        if (request.getTeamIds() != null) {
            if (!rights.grant()) throw new AccessDeniedException("只有经销商主号可以指派项目小组");
            change = projectTeams.prepare(project.getWorkspaceId(), projectId, request.getTeamIds(),
                request.getExpectedTeamIds(), request.getTeamVersions());
            collaboratorIds = change.includeEmployees(leaderId, collaboratorIds);
        }
        Set<String> requested = new HashSet<>(collaboratorIds);
        requested.add(leaderId);
        if (!rights.remove() && !requested.containsAll(originalIds)) {
            throw new AccessDeniedException("只有经销商或项目负责人可以移除成员");
        }
        Map<String, OfficeUser> users = validateMembers(project.getWorkspaceId(), leaderId, collaboratorIds, sales);
        var grants = new HashMap<String, Integer>();
        for (OfficeProjectMember member : previous) {
            String id = member.getUserId();
            if (!requested.contains(id)) continue;
            boolean wasLeader = OfficeProjectMember.ROLE_LEADER.equals(member.getRole());
            boolean isLeader = leaderId.equals(id);
            // 仅变更名单时，原有授权（包括显式撤销的查看权）不得被其他成员改写。
            int flags = member.getPermissionFlags();
            if (wasLeader != isLeader) {
                flags = OfficeProjectPermission.forMember(flags, false, isFactorySales(users.get(id)));
                if (isLeader) flags |= READ_ONLY;
            }
            grants.put(id, flags);
        }
        if (request.getPermissions() != null) {
            request.getPermissions().forEach((userId, permissions) -> {
                if (!requested.contains(userId)) throw new BusinessException("授权对象必须是本项目成员");
                int flags = OfficeProjectPermission.writableFlags(permissions);
                if (isFactorySales(users.get(userId)) && flags != READ_ONLY) {
                    throw new BusinessException("厂家业务员只能查看已分配的项目");
                }
                if (!leaderId.equals(userId) && OfficeProjectPermission.MARGIN_READ.granted(flags)) {
                    throw new BusinessException("项目协作者不能查看出厂价和系数");
                }
                if (leaderId.equals(userId) && !OfficeProjectPermission.READ.granted(flags)) {
                    throw new BusinessException("项目负责人必须有项目查看权限");
                }
                grants.put(userId, flags);
            });
        }
        List<String> before = previous.stream().map(this::memberAuditText).toList();
        String previousLeader = previous.stream().filter(member -> OfficeProjectMember.ROLE_LEADER.equals(member.getRole()))
            .map(OfficeProjectMember::getUserId).findFirst().orElse(null);
        boolean leaderChanged = !leaderId.equals(previousLeader);
        List<OfficeProjectMember> members = saveMembers(projectId, leaderId, collaboratorIds, LocalDateTime.now(), grants, previous);
        boolean followRegion = leaderChanged && projectMapper.followRegionOnOwnerHandoff(projectId, previousLeader, leaderId) > 0;
        if (request.getTeamIds() != null) projectTeams.apply(project, change, accessService.currentUserId());
        List<String> after = members.stream().map(this::memberAuditText).toList();
        auditService.record("MEMBERS_REPLACED", "PROJECT", projectId,
            "before=" + before + "; after=" + after + (followRegion ? "; pricing=FOLLOW_WORKSPACE" : ""));
        activity.membersChanged(projectId, accessService.currentUserOrNull(), originalIds, requested, leaderChanged);
        if (followRegion) events.publishEvent(OfficePriceStream.Change.project(projectId));
        return toProjectDto(project, floors(projectId), members, users);
    }

    private String memberAuditText(OfficeProjectMember member) {
        return member.getRole() + ":" + member.getUserId() + "=" + OfficeProjectPermission.assigned(member.getPermissionFlags());
    }

    /** 楼层级参考图：整体替换，使用共享的参考图地址与数量校验。 */
    @Transactional
    public OfficeFloorDto updateFloorReferences(String projectId, String floorId, UpdateProjectReferencesRequest request) {
        accessService.requirePermission(projectId, OfficeProjectPermission.EDIT);
        requireProject(projectId);
        // 事务级 advisory lock：串行化同一楼层的并发参考图保存，避免后到的旧请求整体覆盖新列表。
        if (StringUtils.hasText(floorId)) workspaceLocks.lockWorkspace(floorId);
        OfficeDesignFloor floor = StringUtils.hasText(floorId) ? floorMapper.selectById(floorId) : null;
        if (floor == null || !projectId.equals(floor.getProjectId())) {
            throw new BusinessException("楼层不存在");
        }
        if (request == null) {
            throw new BusinessException("参考图片参数不能为空");
        }
        floor.setReferenceImages(writeReferenceImages(validateReferenceImages(request.getReferenceImages(), MAX_REFERENCE_IMAGES, "项目参考图片")));
        floor.setUpdatedAt(LocalDateTime.now());
        // 只写参考图列：与改名等其它列的并发保存互不覆盖（整行 updateById 会用旧快照覆盖对方）。
        floorMapper.updateReferenceImages(floorId, floor.getReferenceImages(), floor.getUpdatedAt());
        return toFloorDto(floor);
    }

    public Path floorReferenceImage(String floorId, String url) {
        accessService.requireFloorPermission(floorId, OfficeProjectPermission.READ);
        OfficeDesignFloor floor = floorMapper.selectById(floorId);
        if (floor == null || !url.matches("/uploads/images/[\\w.-]+\\.(?i:jpg|jpeg|png|webp)") || url.contains("..")
            || readReferenceImages(floor.getReferenceImages()).stream().noneMatch(image -> url.equals(image.getUrl()))) {
            throw new BusinessException("当前楼层没有这张参考图");
        }
        try {
            Path root = Path.of(System.getProperty("user.dir"), "uploads", "images").toRealPath();
            Path image = root.resolve(url.substring(REFERENCE_URL_PREFIX.length())).toRealPath();
            if (image.startsWith(root) && Files.isRegularFile(image) && Files.size(image) <= 10L * 1024 * 1024) {
                return image;
            }
        } catch (IOException error) {
            throw new BusinessException("楼层参考图读取失败，请另选图片");
        }
        throw new BusinessException("楼层参考图不可用，请另选不超过 10 MB 的图片");
    }

    /** 搜索可作为项目成员的有效用户；认证开启时只返回当前账号同工作区的在用用户。 */
    public List<AssignableUserDto> listAssignableUsers(String keyword) {
        return listAssignableUsers(keyword, null);
    }

    /** 候选范围由服务端取得，经销区内不按小组过滤。业务员即使是历史同区账号也必须有可见关系。 */
    public List<AssignableUserDto> listAssignableUsers(String keyword, String projectId) {
        QueryWrapper<OfficeUser> query = new QueryWrapper<OfficeUser>().eq("status", "active");
        if (accessService.enforcementEnabled()) {
            OfficeUser operator = accessService.currentUserOrNull();
            if (operator == null || isFactorySales(operator) || !StringUtils.hasText(operator.getWorkspaceId())) return List.of();
            String dealer;
            if (!StringUtils.hasText(projectId)) {
                try {
                    dealer = accessService.workspaceForProjectCreation();
                } catch (AccessDeniedException denied) {
                    return List.of();
                }
                if (!StringUtils.hasText(dealer)) return List.of();
            } else {
                OfficeDesignProject project = requireProject(projectId);
                if (!accessService.memberRights(project, members(projectId)).add()) {
                    throw new AccessDeniedException("无权添加项目成员");
                }
                dealer = project.getWorkspaceId();
            }
            List<String> sales = memberMapper.visibleSalespersonIds(dealer);
            query.and(scope -> {
                scope.nested(internal -> internal.eq("workspace_id", dealer).in("role", "USER", "DEALER")
                    .and(role -> role.eq("role", "DEALER").or().isNull("source").or().ne("source", "FACTORY_SALES")));
                if (!sales.isEmpty()) {
                    scope.or(external -> external.eq("role", "USER").eq("source", "FACTORY_SALES").in("user_id", sales));
                }
            });
        }
        if (StringUtils.hasText(keyword)) {
            String like = keyword.trim();
            query.and(wrapper -> wrapper.like("username", like).or().like("display_name", like));
        }
        query.orderByAsc("username").last("limit " + ASSIGNABLE_USER_LIMIT);
        return userMapper.selectList(query).stream().map(user -> {
            AssignableUserDto dto = new AssignableUserDto();
            dto.setUserId(user.getUserId());
            dto.setFactorySales(isFactorySales(user));
            dto.setUsername(user.getUsername());
            dto.setDisplayName(user.getDisplayName());
            return dto;
        }).toList();
    }

    List<OfficeProductDto> selectedFloorProducts(String floorId) {
        accessService.requireFloorAccess(floorId);
        if (accessService.isSystemAdminView()) return List.of();
        var floor = floorMapper.selectById(floorId);
        if (floor == null) throw new BusinessException("楼层不存在");
        return catalog.selectedForFloor(floorId, floor.getProjectId(), isFactorySales(accessService.currentUserOrNull()));
    }

    List<OfficeProductDto> floorProducts(String floorId, List<OfficeProductDto> products, boolean selection) {
        accessService.requireFloorAccess(floorId);
        if (!accessService.enforcementEnabled()) return products;
        var floor = floorMapper.selectById(floorId);
        if (floor == null) throw new BusinessException("楼层不存在");
        return catalog.forFloor(floorId, floor.getProjectId(), products,
            isFactorySales(accessService.currentUserOrNull()), selection);
    }

    @Transactional(readOnly = true)
    public List<OfficeSpaceCategory> listSpaceCategories(String projectId) {
        accessService.requireProjectRead(projectId);
        var categories = new TreeMap<String, OfficeSpaceCategory>();
        floorMapper.listSpaceCategoryRules(projectId).forEach(rule -> categories.put(rule.name(), rule));
        for (OfficeSpaceCategory used : floorMapper.listUsedSpaceCategories(projectId)) {
            if (!StringUtils.hasText(used.name())) continue;
            OfficeSpaceCategory rule = categories.get(used.name());
            if (rule == null) {
                categories.put(used.name(), new OfficeSpaceCategory(used.name(), null, true, used.color()));
            } else if (rule.available() && rule.color() == null && Objects.equals(rule.generation(), used.generation())) {
                categories.put(rule.name(), new OfficeSpaceCategory(rule.name(), rule.generation(), true, used.color()));
            }
        }
        return List.copyOf(categories.values());
    }

    @Transactional
    public OfficeSpaceCategory setSpaceCategoryAvailable(String projectId, String rawName, boolean available) {
        accessService.requirePermission(projectId, OfficeProjectPermission.EDIT);
        String name = rawName == null ? "" : rawName.strip();
        if (name.isEmpty() || name.codePointCount(0, name.length()) > 40 || name.codePoints().anyMatch(Character::isISOControl)) {
            throw new BusinessException("自定义功能分区名称须为 1 至 40 个字符");
        }
        if (com.rsdp.officeproduct.importer.service.spatial.SpaceFunctionalZones.isBuiltinName(name)) {
            throw new BusinessException("功能分区名称「" + name + "」与内置分类重名，请换个名字");
        }
        workspaceLocks.lockProject(projectId);
        if (available) floorMapper.activateSpaceCategory(projectId, name);
        else {
            floorMapper.archiveSpaceCategory(projectId, name, UUID.randomUUID().toString());
            floorMapper.replaceSpaceFunctionalZone(projectId,
                com.rsdp.officeproduct.importer.service.spatial.SpaceFunctionalZones.CUSTOM_PREFIX + name,
                com.rsdp.officeproduct.importer.service.spatial.SpaceFunctionalZones.OTHER);
        }
        return floorMapper.listSpaceCategoryRules(projectId).stream().filter(rule -> name.equals(rule.name()))
            .findFirst().orElseThrow(() -> new BusinessException("自定义分类未保存"));
    }

    @Transactional
    public OfficeSpaceCategory renameSpaceCategory(String projectId, String rawName, String rawNewName) {
        accessService.requirePermission(projectId, OfficeProjectPermission.EDIT);
        String name = rawName == null ? "" : rawName.strip();
        String newName = rawNewName == null ? "" : rawNewName.strip();
        if (name.isEmpty()) throw new BusinessException("功能分区名称不能为空");
        if (SpaceFunctionalZones.isBuiltinName(name)) throw new BusinessException("内置功能分区不能改名");
        if (newName.isEmpty() || newName.codePointCount(0, newName.length()) > 40
            || newName.codePoints().anyMatch(Character::isISOControl)) {
            throw new BusinessException("自定义功能分区名称须为 1 至 40 个字符");
        }
        if (SpaceFunctionalZones.isBuiltinName(newName)) {
            throw new BusinessException("功能分区名称「" + newName + "」与内置分类重名，请换个名字");
        }
        workspaceLocks.lockProject(projectId);
        List<String> floorIds = floors(projectId).stream().map(OfficeDesignFloor::getFloorId).sorted().toList();
        floorIds.forEach(workspaceLocks::lockWorkspace);
        var existing = listSpaceCategories(projectId);
        OfficeSpaceCategory current = existing.stream().filter(rule -> name.equals(rule.name()) && rule.available())
            .findFirst().orElseThrow(() -> new BusinessException("功能分区不存在"));
        if (name.equals(newName)) return current;
        OfficeSpaceCategory target = existing.stream().filter(rule -> newName.equals(rule.name())).findFirst().orElse(null);
        if (target != null && target.available()) {
            throw new BusinessException("功能分区名称「" + newName + "」已存在，请换个名字");
        }
        boolean hasCurrentRule = floorMapper.listSpaceCategoryRules(projectId).stream().anyMatch(rule -> name.equals(rule.name()));
        if (target != null || floorMapper.renameSpaceCategoryRule(projectId, name, newName) == 0) {
            floorMapper.activateSpaceCategory(projectId, newName);
        }
        String newGeneration = target == null ? current.generation() : target.generation();
        // 旧快照仍保留旧名，恢复它们时需按停用分类处理。
        floorMapper.archiveSpaceCategory(projectId, name, UUID.randomUUID().toString());
        String oldCode = SpaceFunctionalZones.CUSTOM_PREFIX + name;
        String newCode = SpaceFunctionalZones.CUSTOM_PREFIX + newName;
        LocalDateTime now = LocalDateTime.now();
        int changedSpaces = floorMapper.replaceSpaceFunctionalZone(projectId, oldCode, newCode);
        for (String floorId : floorIds) {
            renameCanvasFunctionalZone(floorId, oldCode, newCode, hasCurrentRule ? current : null, newGeneration, now);
        }
        floorMapper.renameFloorPlanRoomFunctionalZone(projectId, oldCode, newCode);
        if (changedSpaces > 0) projectMapper.bumpSpaceStructureRevision(projectId, now);
        return listSpaceCategories(projectId).stream().filter(rule -> newName.equals(rule.name())).findFirst()
            .orElseThrow(() -> new BusinessException("功能分区改名失败"));
    }

    private void renameCanvasFunctionalZone(String floorId, String oldCode, String newCode, OfficeSpaceCategory previousRule,
                                            String newGeneration, LocalDateTime now) {
        OfficeCanvas latest = canvasMapper.selectLatestFullByFloor(floorId);
        if (latest == null || !StringUtils.hasText(latest.getObjectsJson())) return;
        try {
            JsonNode objects = objectMapper.readTree(latest.getObjectsJson());
            if (objects == null || !objects.isArray()) return;
            boolean changed = false;
            for (JsonNode object : objects) {
                if (!(object instanceof ObjectNode zone) || !"zone".equals(zone.path("kind").asText())) continue;
                SpaceCategoryCompatibility.normalize(zone);
                if (!oldCode.equals(zone.path("displayCategory").asText(null))) continue;
                if (previousRule != null
                    && !Objects.equals(previousRule.generation(), zone.path("displayCategoryGeneration").asText(null))) continue;
                SpaceFunctionalZones.applyToCanvas(zone, newCode, newGeneration);
                changed = true;
            }
            if (changed) SpaceStructureCanvasSynchronizer.appendCanvasRevision(canvasMapper, objectMapper, latest, objects, now);
        } catch (JsonProcessingException cause) {
            throw new BusinessException("功能分区改名同步到画布失败", cause);
        }
    }

    /** 老草稿和方案快照保留原文，恢复到当前画布时按项目分类代次处理。 */
    void filterArchivedSpaceCategories(String floorId, JsonNode objects) {
        if (!objects.isArray()) return;
        var categorized = new ArrayList<ObjectNode>();
        for (JsonNode object : objects) {
            if (object instanceof ObjectNode zone && "zone".equals(zone.path("kind").asText())) {
                SpaceCategoryCompatibility.normalize(zone);
                if (zone.path("displayCategory").asText().startsWith(CUSTOM_DISPLAY_CATEGORY)) categorized.add(zone);
            }
        }
        if (categorized.isEmpty()) return;
        var rules = floorMapper.spaceCategoryRulesForFloor(floorId).stream()
            .collect(Collectors.toMap(OfficeSpaceCategory::name, Function.identity()));
        for (ObjectNode zone : categorized) {
            String category = zone.path("displayCategory").asText().substring(CUSTOM_DISPLAY_CATEGORY.length());
            OfficeSpaceCategory rule = rules.get(category);
            if (rule != null && (!rule.available() || !Objects.equals(rule.generation(), zone.path("displayCategoryGeneration").asText(null)))) {
                zone.remove(List.of("displayCategory", "displayCategoryColor", "displayCategoryGeneration"));
            }
        }
    }

    public void requireFloor(String floorId) {
        if (!StringUtils.hasText(floorId) || floorMapper.selectById(floorId) == null) {
            throw new BusinessException("楼层不存在，请先创建项目和楼层");
        }
    }

    /** 调用方持有楼层事务锁；必须用新查询复核在等锁期间楼层是否已被删除。 */
    public void requireFloorForWrite(String floorId) {
        if (floorMapper.lockForUse(floorId) == null) {
            throw new BusinessException("楼层不存在，请先创建项目和楼层");
        }
    }

    private OfficeDesignProject requireProject(String projectId) {
        OfficeDesignProject project = StringUtils.hasText(projectId) ? projectMapper.selectById(projectId) : null;
        if (project == null) {
            throw new BusinessException("项目不存在");
        }
        return project;
    }

    /**
     * 校验负责人/协作者集合并返回去重后的协作者 ID。
     * 负责人必填且为有效用户；协作者不得重复、不得与负责人重合、必须为有效用户。
     * 项目已归属工作区时，所有成员账号必须同属该工作区；历史项目（无工作区）暂不限制。
     */
    private static final int READ_ONLY = OfficeProjectPermission.encode(List.of(OfficeProjectPermission.READ));

    private String requiredLeader(String leaderUserId) {
        if (!StringUtils.hasText(leaderUserId)) throw new BusinessException("项目负责人不能为空");
        return leaderUserId.trim();
    }

    private List<String> collaboratorIds(String leaderId, List<String> supplied) {
        List<String> ids = supplied == null ? List.of()
            : supplied.stream().filter(StringUtils::hasText).map(String::trim).toList();
        Set<String> unique = new LinkedHashSet<>(ids);
        if (unique.size() != ids.size()) throw new BusinessException("协作者不能重复");
        if (unique.contains(leaderId)) throw new BusinessException("负责人不能同时是协作者");
        return ids;
    }

    private Set<String> lockSales(String workspaceId, List<String> ids) {
        if (!StringUtils.hasText(workspaceId) || ids.isEmpty()) return Set.of();
        return new HashSet<>(memberMapper.lockVisibleSalespeople(workspaceId, ids));
    }

    private Map<String, OfficeUser> validateMembers(String workspaceId, String leaderId,
                                                    List<String> collaborators, Set<String> sales) {
        Set<String> ids = new LinkedHashSet<>();
        ids.add(leaderId);
        ids.addAll(collaborators);
        Map<String, OfficeUser> users = usersById(ids);
        for (String id : ids) {
            OfficeUser user = users.get(id);
            boolean leader = leaderId.equals(id);
            String label = leader ? "项目负责人" : "协作者";
            if (user == null || !"active".equalsIgnoreCase(user.getStatus())) {
                throw new BusinessException(label + "不存在或已停用");
            }
            if (isFactorySales(user)) {
                if (leader || !sales.contains(id)) throw new BusinessException("该厂家业务员不可分配到此项目或担任负责人");
            } else if (!("USER".equals(user.getRole()) || "DEALER".equals(user.getRole()))
                    || (StringUtils.hasText(workspaceId) && !workspaceId.equals(user.getWorkspaceId()))) {
                throw new BusinessException(label + "不属于本项目工作区");
            }
        }
        return users;
    }

    /** 保留既有关系的添加人和时间。先移除/降级旧负责人，再提升新负责人，符合唯一负责人索引。 */
    private List<OfficeProjectMember> saveMembers(String projectId, String leaderId, List<String> collaborators,
            LocalDateTime now, Map<String, Integer> grants, List<OfficeProjectMember> previous) {
        Map<String, OfficeProjectMember> existing = previous.stream()
            .collect(Collectors.toMap(OfficeProjectMember::getUserId, Function.identity()));
        Set<String> desired = new LinkedHashSet<>(collaborators);
        desired.add(leaderId);
        Set<String> removed = new HashSet<>(existing.keySet());
        removed.removeAll(desired);
        if (!removed.isEmpty()) {
            memberMapper.delete(new QueryWrapper<OfficeProjectMember>().eq("project_id", projectId).in("user_id", removed));
        }
        String actor = accessService.currentUserId();
        List<OfficeProjectMember> result = new ArrayList<>();
        for (String id : desired) {
            String role = leaderId.equals(id) ? OfficeProjectMember.ROLE_LEADER : OfficeProjectMember.ROLE_COLLABORATOR;
            int flags = grants.getOrDefault(id, READ_ONLY);
            OfficeProjectMember member = existing.get(id);
            if (member == null) {
                member = new OfficeProjectMember();
                member.setProjectId(projectId);
                member.setUserId(id);
                member.setRole(role);
                member.setPermissionFlags(flags);
                member.setCreatedAt(now);
                member.setAddedBy(actor);
                try {
                    memberMapper.insert(member);
                } catch (DuplicateKeyException conflict) {
                    throw new BusinessException(409, "项目成员冲突，请刷新后重试");
                }
            } else if (!role.equals(member.getRole()) || !Objects.equals(flags, member.getPermissionFlags())) {
                memberMapper.update(null, new UpdateWrapper<OfficeProjectMember>()
                    .eq("project_id", projectId).eq("user_id", id).set("role", role).set("permission_flags", flags));
                member.setRole(role);
                member.setPermissionFlags(flags);
            }
            result.add(member);
        }
        return result;
    }

    private List<ProjectReferenceImage> validateReferenceImages(List<ProjectReferenceImage> images, int maxImages, String limitLabel) {
        if (images == null || images.isEmpty()) {
            return List.of();
        }
        if (images.size() > maxImages) {
            throw new BusinessException(limitLabel + "不能超过 " + maxImages + " 张");
        }
        List<ProjectReferenceImage> validated = new ArrayList<>();
        for (ProjectReferenceImage image : images) {
            if (image == null || !StringUtils.hasText(image.getUrl())) {
                throw new BusinessException("参考图片地址不能为空");
            }
            String url = image.getUrl().trim();
            if (!url.startsWith(REFERENCE_URL_PREFIX) || url.contains("..")) {
                throw new BusinessException("参考图片地址无效，仅支持本站上传的图片");
            }
            ProjectReferenceImage item = new ProjectReferenceImage();
            item.setUrl(url);
            String name = image.getName() == null ? "" : image.getName().trim();
            if (name.length() > 200) {
                throw new BusinessException("参考图片名称不能超过 200 个字符");
            }
            item.setName(name);
            validated.add(item);
        }
        return validated;
    }

    private String writeReferenceImages(List<ProjectReferenceImage> images) {
        try {
            return objectMapper.writeValueAsString(images == null ? List.of() : images);
        } catch (Exception e) {
            throw new BusinessException("参考图片数据无法保存", e);
        }
    }

    private List<ProjectReferenceImage> readReferenceImages(String json) {
        if (!StringUtils.hasText(json)) {
            return List.of();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<List<ProjectReferenceImage>>() {});
        } catch (Exception e) {
            log.warn("项目参考图片数据无法解析，按空列表返回: {}", e.getMessage());
            return List.of();
        }
    }

    private List<OfficeProjectMember> members(String projectId) {
        return memberMapper.selectList(new QueryWrapper<OfficeProjectMember>()
            .eq("project_id", projectId).orderByAsc("created_at").orderByAsc("user_id"));
    }

    private Map<String, List<OfficeProjectMember>> membersByProject(List<String> projectIds) {
        if (projectIds.isEmpty()) {
            return Map.of();
        }
        return memberMapper.selectList(new QueryWrapper<OfficeProjectMember>()
                .in("project_id", projectIds).orderByAsc("created_at").orderByAsc("user_id"))
            .stream().collect(Collectors.groupingBy(OfficeProjectMember::getProjectId));
    }

    /** 项目所属工作区名称；历史项目无工作区，返回空映射。 */
    private Map<String, String> workspaceNamesByProject(List<OfficeDesignProject> projects) {
        Set<String> workspaceIds = projects.stream()
            .map(OfficeDesignProject::getWorkspaceId)
            .filter(StringUtils::hasText)
            .collect(Collectors.toSet());
        if (workspaceIds.isEmpty()) {
            return Map.of();
        }
        return workspaceMapper.selectBatchIds(workspaceIds).stream()
            .collect(Collectors.toMap(OfficeWorkspace::getWorkspaceId, OfficeWorkspace::getName));
    }

    private Map<String, OfficeUser> usersById(Map<String, List<OfficeProjectMember>> membersByProject) {
        Set<String> userIds = membersByProject.values().stream().flatMap(List::stream)
            .map(OfficeProjectMember::getUserId).collect(Collectors.toSet());
        return usersById(userIds);
    }

    private Map<String, OfficeUser> usersById(List<OfficeProjectMember> members) {
        return usersById(members.stream().map(OfficeProjectMember::getUserId).collect(Collectors.toSet()));
    }

    private Map<String, OfficeUser> usersById(Set<String> userIds) {
        if (userIds.isEmpty()) {
            return Map.of();
        }
        return userMapper.selectBatchIds(userIds).stream()
            .collect(Collectors.toMap(OfficeUser::getUserId, Function.identity()));
    }

    private void ensureFloorNameAvailable(String projectId, String name, String excludedFloorId) {
        List<OfficeDesignFloor> floors = floors(projectId);
        boolean duplicate = floors.stream().anyMatch(floor -> !floor.getFloorId().equals(excludedFloorId)
            && normalizeName(floor.getName()).equals(normalizeName(name)));
        if (duplicate) {
            throw new BusinessException("楼层名称不能重复");
        }
    }

    private List<OfficeDesignFloor> floors(String projectId) {
        return floorMapper.selectList(new QueryWrapper<OfficeDesignFloor>().eq("project_id", projectId)
            .orderByAsc("sort_order").orderByAsc("created_at").orderByAsc("floor_id"));
    }

    /**
     * 项目阶段由负责人/工作区主号人工维护，直接读 office_design_project.status；
     * confirmedFloorIds 仅用于区域进度（zoneDelivered）派生。
     */
    private Set<String> confirmedFloorIds(List<OfficeDesignFloor> floors) {
        List<String> floorIds = floors.stream().map(OfficeDesignFloor::getFloorId).toList();
        return floorIds.isEmpty() ? Set.of() : new HashSet<>(confirmationMapper.confirmedFloorIds(floorIds));
    }

    /**
     * 每个楼层最新画布中的区域（kind=zone）ID 列表；无画布行按空列表计。
     * office_canvas.project_id 存的是楼层 ID。
     */
    private Map<String, List<String>> zoneIdsByFloor(List<OfficeDesignFloor> floors) {
        List<String> floorIds = floors.stream().map(OfficeDesignFloor::getFloorId).toList();
        if (floorIds.isEmpty()) {
            return Map.of();
        }
        Map<String, List<String>> result = new HashMap<>();
        for (OfficeCanvas canvas : canvasMapper.selectLatestByFloorIds(floorIds)) {
            result.put(canvas.getProjectId(), zoneIds(canvas.getObjectsJson()));
        }
        return result;
    }

    /** 每楼层每个区域（zoneId）的购物车数量合计；office_cart.project_id 存楼层 ID，未分区行不计入任何区域。 */
    private Map<String, Map<String, Integer>> cartQtyByZoneByFloor(List<OfficeDesignFloor> floors) {
        List<String> floorIds = floors.stream().map(OfficeDesignFloor::getFloorId).toList();
        if (floorIds.isEmpty()) {
            return Map.of();
        }
        Map<String, Map<String, Integer>> result = new HashMap<>();
        for (OfficeCart cart : cartMapper.selectList(new QueryWrapper<OfficeCart>().in("project_id", floorIds))) {
            if (StringUtils.hasText(cart.getZoneId())) {
                result.computeIfAbsent(cart.getProjectId(), floorId -> new HashMap<>())
                    .merge(cart.getZoneId(), cart.getQty() == null ? 0 : cart.getQty(), Integer::sum);
            }
        }
        return result;
    }

    /** 解析失败按空列表计，单个楼层的坏数据不能弄挂整个项目列表。 */
    private List<String> zoneIds(String objectsJson) {
        if (!StringUtils.hasText(objectsJson)) {
            return List.of();
        }
        try {
            JsonNode objects = objectMapper.readTree(objectsJson);
            if (!objects.isArray()) {
                return List.of();
            }
            List<String> ids = new ArrayList<>();
            for (JsonNode item : objects) {
                if ("zone".equals(item.path("kind").asText())) {
                    ids.add(item.path("id").asText());
                }
            }
            return ids;
        } catch (Exception parseFailure) {
            log.warn("项目列表统计区域时画布解析失败，按 0 计: {}", parseFailure.getMessage());
            return List.of();
        }
    }

    private OfficeDesignFloor newFloor(String projectId, String name, int sortOrder, LocalDateTime now) {
        OfficeDesignFloor floor = new OfficeDesignFloor();
        floor.setFloorId(IdGenerator.spatialId("OFLR"));
        floor.setProjectId(projectId);
        floor.setName(name);
        floor.setSortOrder(sortOrder);
        floor.setCreatedAt(now);
        floor.setUpdatedAt(now);
        return floor;
    }

    private String requiredName(String value, String label) {
        if (!StringUtils.hasText(value)) {
            throw new BusinessException(label + "不能为空");
        }
        String name = value.trim();
        if (name.length() > 200) {
            throw new BusinessException(label + "不能超过 200 个字符");
        }
        return name;
    }

    private String normalizeName(String name) {
        return name.toLowerCase(Locale.ROOT);
    }

    private OfficeProjectDto toProjectDto(OfficeDesignProject project, List<OfficeDesignFloor> floors,
                                          List<OfficeProjectMember> members, Map<String, OfficeUser> usersById) {
        List<OfficeProjectDto.Team> teams = isFactorySales(accessService.currentUserOrNull()) ? List.of()
            : projectTeams.teamsByProject(List.of(project.getProjectId())).getOrDefault(project.getProjectId(), List.of());
        return toProjectDto(project, floors, members, usersById, teams);
    }

    private OfficeProjectDto toProjectDto(OfficeDesignProject project, List<OfficeDesignFloor> floors,
                                          List<OfficeProjectMember> members, Map<String, OfficeUser> usersById,
                                          List<OfficeProjectDto.Team> teams) {
        OfficeProjectDto dto = new OfficeProjectDto();
        dto.setTeams(teams);
        dto.setProjectId(project.getProjectId());
        dto.setName(project.getName());
        dto.setWorkspaceId(project.getWorkspaceId());
        dto.setStatus(project.getStatus() == null ? "DESIGNING" : project.getStatus());
        var rights = accessService.memberRights(project, members);
        dto.setCanManageStatus(rights.remove());
        dto.setCanAddMembers(rights.add());
        dto.setCanRemoveMembers(rights.add() && rights.remove());
        dto.setCanGrantPermissions(rights.grant());
        dto.setCustomerRequirements(DecisionRequirementTextComposer.normalizeNumbering(project.getCustomerRequirements()));
        dto.setRequirementsRevision(project.getRequirementsRevision());
        List<OfficeProjectMember> ordered = members.stream()
            .sorted(Comparator.comparing((OfficeProjectMember member) -> !OfficeProjectMember.ROLE_LEADER.equals(member.getRole())))
            .toList();
        for (OfficeProjectMember member : ordered) {
            if (OfficeProjectMember.ROLE_LEADER.equals(member.getRole()) && dto.getLeader() == null) {
                dto.setLeader(toMemberDto(member, usersById.get(member.getUserId())));
            }
        }
        dto.setCollaborators(ordered.stream()
            .filter(member -> OfficeProjectMember.ROLE_COLLABORATOR.equals(member.getRole()))
            .map(member -> toMemberDto(member, usersById.get(member.getUserId())))
            .toList());
        dto.setCreatedAt(project.getCreatedAt());
        dto.setUpdatedAt(project.getUpdatedAt());
        dto.setFloors(floors.stream().map(this::toFloorDto).toList());
        return dto;
    }

    private record ProjectBudget(BigDecimal total, String status) {
        private static final String COMPLETE = "COMPLETE";
        private static final String PENDING_PRICING = "PENDING_PRICING";
        private static final String UNAVAILABLE = "UNAVAILABLE";

        static ProjectBudget complete() {
            return new ProjectBudget(BigDecimal.ZERO, COMPLETE);
        }

        static ProjectBudget unavailable() {
            return new ProjectBudget(null, UNAVAILABLE);
        }

        ProjectBudget add(BigDecimal amount) {
            return new ProjectBudget(total.add(amount), status);
        }

        ProjectBudget pendingPricing() {
            return new ProjectBudget(total, PENDING_PRICING);
        }
    }

    private ProjectMemberDto toMemberDto(OfficeProjectMember member, OfficeUser user) {
        ProjectMemberDto dto = new ProjectMemberDto();
        dto.setUserId(member.getUserId());
        dto.setUsername(user != null ? user.getUsername() : "");
        dto.setDisplayName(user != null ? user.getDisplayName() : "");
        dto.setRole(member.getRole());
        dto.setFactorySales(isFactorySales(user));
        dto.setPermissions(OfficeProjectPermission.assigned(OfficeProjectPermission.forMember(member.getPermissionFlags(),
            OfficeProjectMember.ROLE_LEADER.equals(member.getRole()), isFactorySales(user))));
        return dto;
    }

    private OfficeFloorDto toFloorDto(OfficeDesignFloor floor) {
        OfficeFloorDto dto = new OfficeFloorDto();
        dto.setFloorId(floor.getFloorId());
        dto.setProjectId(floor.getProjectId());
        dto.setName(floor.getName());
        dto.setSortOrder(floor.getSortOrder());
        dto.setSpaceMode(floor.getSpaceMode());
        dto.setReferenceImages(readReferenceImages(floor.getReferenceImages()));
        dto.setCreatedAt(floor.getCreatedAt());
        dto.setUpdatedAt(floor.getUpdatedAt());
        return dto;
    }
}

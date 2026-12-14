package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.entity.OfficeProjectMember;
import com.rsdp.officeproduct.importer.office.entity.OfficeWorkspace;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectMemberMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class OfficeProjectAccessServiceTest {
    private final List<OfficeProjectMember> members = new ArrayList<>();
    private final Map<String, OfficeDesignFloor> floors = new LinkedHashMap<>();
    private final Map<String, OfficeDesignProject> projects = new LinkedHashMap<>();
    private final Map<String, OfficeWorkspace> workspaces = new LinkedHashMap<>();
    private CurrentUserService currentUser;
    private OfficeProjectAccessService access;

    @BeforeEach void setup() {
        members.clear();
        floors.clear();
        projects.clear();
        workspaces.clear();
        currentUser = mock(CurrentUserService.class);
        var memberMapper = mock(OfficeProjectMemberMapper.class);
        var floorMapper = mock(OfficeDesignFloorMapper.class);
        var projectMapper = mock(OfficeDesignProjectMapper.class);
        var workspaceMapper = mock(OfficeWorkspaceMapper.class);
        when(memberMapper.selectCount(any())).thenAnswer(call -> {
            List<String> params = params(call.getArgument(0));
            return members.stream().filter(member -> params.contains(member.getProjectId())
                && params.contains(member.getUserId())
                && (params.stream().noneMatch(role -> role.equals("LEADER") || role.equals("COLLABORATOR"))
                    || params.contains(member.getRole()))).count();
        });
        when(memberMapper.selectList(any())).thenAnswer(call -> {
            List<String> params = params(call.getArgument(0));
            return members.stream().filter(member -> params.contains(member.getUserId())).toList();
        });
        when(memberMapper.leadsReadableDealerProject(anyString(), anyString(), eq(1))).thenAnswer(call -> {
            String userId = call.getArgument(0);
            String workspaceId = call.getArgument(1);
            OfficeWorkspace workspace = workspaces.get(workspaceId);
            return workspace != null && "DEALER".equals(workspace.getWorkspaceType())
                && members.stream().anyMatch(member -> userId.equals(member.getUserId())
                    && OfficeProjectMember.ROLE_LEADER.equals(member.getRole())
                    && OfficeProjectPermission.READ.granted(member.getPermissionFlags())
                    && projects.containsKey(member.getProjectId())
                    && workspaceId.equals(projects.get(member.getProjectId()).getWorkspaceId()));
        });
        when(floorMapper.selectById(anyString())).thenAnswer(call -> floors.get(call.getArgument(0)));
        when(projectMapper.selectById(anyString())).thenAnswer(call -> projects.get(call.getArgument(0)));
        when(projectMapper.selectBatchIds(any())).thenAnswer(call -> {
            Collection<?> ids = call.getArgument(0);
            return projects.values().stream().filter(project -> ids.contains(project.getProjectId())).toList();
        });
        when(projectMapper.selectList(any())).thenAnswer(call -> {
            List<String> params = params(call.getArgument(0));
            return projects.values().stream()
                .filter(project -> params.isEmpty() || params.contains(project.getWorkspaceId())).toList();
        });
        when(workspaceMapper.selectById(anyString())).thenAnswer(call -> workspaces.get(call.getArgument(0)));
        when(workspaceMapper.selectOne(any())).thenAnswer(call -> {
            List<String> params = params(call.getArgument(0));
            return workspaces.values().stream().filter(workspace -> params.contains(workspace.getOwnerUserId()))
                .findFirst().orElse(null);
        });
        access = new OfficeProjectAccessService(currentUser, memberMapper, floorMapper, projectMapper, workspaceMapper);
    }

    private void enforcementOn(String userId) {
        enforcementOn(userId, null);
    }

    private void enforcementOn(String userId, String workspaceId) {
        when(currentUser.authEnabled()).thenReturn(true);
        OfficeUser user = new OfficeUser();
        user.setUserId(userId);
        user.setRole("USER");
        user.setWorkspaceId(workspaceId);
        when(currentUser.currentUser()).thenReturn(user);
    }

    private void enforcementOnAdmin(String userId) {
        when(currentUser.authEnabled()).thenReturn(true);
        OfficeUser user = new OfficeUser();
        user.setUserId(userId);
        user.setIsSystemAdmin(true);
        when(currentUser.currentUser()).thenReturn(user);
    }

    private void addMember(String projectId, String userId, String role) {
        OfficeProjectMember member = new OfficeProjectMember();
        member.setProjectId(projectId);
        member.setUserId(userId);
        member.setRole(role);
        member.setPermissionFlags(1 | 2 | 16 | (OfficeProjectMember.ROLE_LEADER.equals(role) ? 32 : 0));
        members.add(member);
    }

    private void addFloor(String floorId, String projectId) {
        OfficeDesignFloor floor = new OfficeDesignFloor();
        floor.setFloorId(floorId);
        floor.setProjectId(projectId);
        floors.put(floorId, floor);
    }

    private void addProject(String projectId, String workspaceId) {
        OfficeDesignProject project = new OfficeDesignProject();
        project.setProjectId(projectId);
        project.setWorkspaceId(workspaceId);
        projects.put(projectId, project);
    }

    private void addWorkspace(String workspaceId, String ownerUserId) {
        OfficeWorkspace workspace = new OfficeWorkspace();
        workspace.setWorkspaceId(workspaceId);
        workspace.setOwnerUserId(ownerUserId);
        workspace.setWorkspaceType("DEALER");
        workspaces.put(workspaceId, workspace);
    }

    @Test void devModeSkipsAllChecks() {
        when(currentUser.authEnabled()).thenReturn(false);
        assertDoesNotThrow(() -> access.requireMember("P1"));
        assertDoesNotThrow(() -> access.requireStatusManager("P1"));
        assertDoesNotThrow(() -> access.requireFloorAccess("UNKNOWN"));
        assertNull(access.accessibleProjectIds());
        assertNull(access.currentUserId());
        assertNull(access.workspaceForProjectCreation());
    }

    @Test void dataEntryCannotUseStaleProjectRolesOrEvenAnIncorrectOwnershipRecord() {
        addWorkspace("W1", "ENTRY");
        addProject("P1", "W1");
        addProject("legacy", null);
        addFloor("F1", "P1");
        enforcementOn("ENTRY", "W1");
        currentUser.currentUser().setRole("DATA_ENTRY");
        for (String project : List.of("P1", "legacy")) {
            addMember(project, "ENTRY", "LEADER");
            members.getLast().setPermissionFlags(127);
            for (var permission : OfficeProjectPermission.values()) assertFalse(access.can(project, permission));
            assertFalse(access.ownsProject(project));
            assertThrows(AccessDeniedException.class, () -> access.requireMember(project));
            assertThrows(AccessDeniedException.class, () -> access.requireStatusManager(project));
            assertThrows(AccessDeniedException.class, () -> access.requireWorkspaceOwner(project));
        }
        assertThrows(AccessDeniedException.class, () -> access.requireFloorAccess("F1"));
        assertThrows(AccessDeniedException.class, access::workspaceForProjectCreation);
        assertTrue(access.accessibleProjectIds().isEmpty());
    }

    @Test void projectCreationAllowsOwnerOrReadableProjectLeaderInOwnDealerWorkspace() {
        addWorkspace("W1", "USR-DEALER");
        addWorkspace("W2", "USR-OTHER-DEALER");
        addProject("P1", "W1");
        addProject("P2", "W2");
        enforcementOn("USR-STAFF", "W1");
        var staff = currentUser.currentUser();
        addMember("P2", "USR-STAFF", "LEADER");
        addMember("P1", "USR-STAFF", "COLLABORATOR");
        assertEquals("只有本区经销商主号或项目负责人可以创建项目", assertThrows(AccessDeniedException.class,
            access::workspaceForProjectCreation).getMessage());

        var membership = members.getLast();
        membership.setRole("LEADER");
        assertEquals("W1", access.workspaceForProjectCreation());
        staff.setSource("FACTORY_SALES");
        assertThrows(AccessDeniedException.class, access::workspaceForProjectCreation);
        staff.setSource(null);
        membership.setPermissionFlags(0);
        assertThrows(AccessDeniedException.class, access::workspaceForProjectCreation);
        membership.setPermissionFlags(1);
        workspaces.get("W1").setWorkspaceType("FACTORY");
        assertThrows(AccessDeniedException.class, access::workspaceForProjectCreation);
        workspaces.get("W1").setWorkspaceType("DEALER");

        staff.setRole("ADMIN");
        assertThrows(AccessDeniedException.class, access::workspaceForProjectCreation);
        staff.setRole("DEALER");
        assertThrows(AccessDeniedException.class, access::workspaceForProjectCreation);

        enforcementOn("USR-DEALER", "W1");
        currentUser.currentUser().setRole("DEALER");
        assertEquals("W1", access.workspaceForProjectCreation());
        workspaces.get("W1").setWorkspaceType("FACTORY");
        assertThrows(AccessDeniedException.class, access::workspaceForProjectCreation);
    }

    @Test void onlyOwningMainAccountOrActualReadableProjectLeaderCanManageStatus() {
        addWorkspace("W1", "OWNER");
        addWorkspace("W2", "OTHER-OWNER");
        addProject("P1", "W1");
        addMember("P1", "LEAD", "LEADER");
        addMember("P1", "STAFF", "COLLABORATOR");
        members.get(1).setPermissionFlags(OfficeProjectPermission.encode(
            List.of(OfficeProjectPermission.READ, OfficeProjectPermission.MANAGE_MEMBERS)));
        enforcementOn("OWNER", "W1");
        currentUser.currentUser().setRole("DEALER");
        assertDoesNotThrow(() -> access.requireStatusManager("P1"));
        enforcementOn("LEAD", "W1");
        assertDoesNotThrow(() -> access.requireStatusManager("P1"));
        members.getFirst().setPermissionFlags(0);
        assertThrows(AccessDeniedException.class, () -> access.requireStatusManager("P1"));
        enforcementOn("STAFF", "W1");
        assertThrows(AccessDeniedException.class, () -> access.requireStatusManager("P1"));
        enforcementOn("OTHER-OWNER", "W2");
        currentUser.currentUser().setRole("DEALER");
        addMember("P1", "OTHER-OWNER", "LEADER");
        assertThrows(AccessDeniedException.class, () -> access.requireStatusManager("P1"));
        enforcementOn("ADMIN", "W1");
        currentUser.currentUser().setRole("ADMIN");
        assertThrows(AccessDeniedException.class, () -> access.requireStatusManager("P1"));
    }

    @Test void memberAndLeaderChecksFollowMembership() {
        addProject("P1", null);
        enforcementOn("USR-1");
        addMember("P1", "USR-1", "LEADER");
        addMember("P1", "USR-2", "COLLABORATOR");
        assertDoesNotThrow(() -> access.requireMember("P1"));
        assertDoesNotThrow(() -> access.requireStatusManager("P1"));
        members.getFirst().setPermissionFlags(OfficeProjectPermission.encode(List.of(OfficeProjectPermission.READ)));
        assertDoesNotThrow(() -> access.requireStatusManager("P1"));

        enforcementOn("USR-2");
        assertDoesNotThrow(() -> access.requireMember("P1"));
        assertEquals("只有项目负责人或所属工作区主号可以修改项目阶段", assertThrows(AccessDeniedException.class,
            () -> access.requireStatusManager("P1")).getMessage());
        members.get(1).setPermissionFlags(OfficeProjectPermission.encode(
            List.of(OfficeProjectPermission.READ, OfficeProjectPermission.MANAGE_MEMBERS)));
        assertThrows(AccessDeniedException.class, () -> access.requireStatusManager("P1"));
        var rights = access.memberRights(projects.get("P1"), members);
        assertFalse(rights.add(), "无归属的历史项目不可跨区邀请");
        assertFalse(rights.remove());
        assertFalse(rights.grant());
        assertThrows(AccessDeniedException.class, () -> access.requirePermission("P1", OfficeProjectPermission.EDIT));

        enforcementOn("USR-9");
        assertEquals("无权访问该项目", assertThrows(AccessDeniedException.class,
            () -> access.requireMember("P1")).getMessage());
    }

    @Test void requirePermissionFollowsGrantedBitsForQuoteAndExport() {
        addProject("P1", null);
        enforcementOn("USR-1");
        addMember("P1", "USR-1", "COLLABORATOR");
        // 只授 项目查看+报价查看：其余权限位逐一拒绝
        members.getFirst().setPermissionFlags(OfficeProjectPermission.encode(
            List.of(OfficeProjectPermission.READ, OfficeProjectPermission.QUOTE_READ)));
        assertDoesNotThrow(() -> access.requirePermission("P1", OfficeProjectPermission.READ));
        assertDoesNotThrow(() -> access.requirePermission("P1", OfficeProjectPermission.QUOTE_READ));
        for (OfficeProjectPermission denied : List.of(OfficeProjectPermission.EDIT,
            OfficeProjectPermission.MARGIN_READ, OfficeProjectPermission.EXPORT_PROJECT,
            OfficeProjectPermission.EXPORT_QUOTE, OfficeProjectPermission.MANAGE_MEMBERS)) {
            assertThrows(AccessDeniedException.class, () -> access.requirePermission("P1", denied));
        }
        // 历史毛利位不能让协作者看到成本。转为负责人后仍须保有该项授权。
        members.getFirst().setPermissionFlags(OfficeProjectPermission.encode(
            List.of(OfficeProjectPermission.READ, OfficeProjectPermission.QUOTE_READ,
                OfficeProjectPermission.MARGIN_READ, OfficeProjectPermission.EXPORT_QUOTE)));
        assertThrows(AccessDeniedException.class, () -> access.requirePermission("P1", OfficeProjectPermission.MARGIN_READ));
        assertFalse(access.canViewQuotationProfit("P1"));
        members.getFirst().setRole(OfficeProjectMember.ROLE_LEADER);
        assertDoesNotThrow(() -> access.requirePermission("P1", OfficeProjectPermission.MARGIN_READ));
        assertTrue(access.canViewQuotationProfit("P1"));
        assertDoesNotThrow(() -> access.requirePermission("P1", OfficeProjectPermission.EXPORT_QUOTE));
        assertThrows(AccessDeniedException.class, () -> access.requirePermission("P1", OfficeProjectPermission.EDIT));
        members.getFirst().setPermissionFlags(OfficeProjectPermission.encode(
            List.of(OfficeProjectPermission.READ, OfficeProjectPermission.QUOTE_READ)));
        assertFalse(access.canViewQuotationProfit("P1"));
    }

    @Test void floorAccessResolvesOwningProjectBeforeMembershipCheck() {
        addProject("P1", null);
        addProject("P2", null);
        enforcementOn("USR-1");
        addMember("P1", "USR-1", "COLLABORATOR");
        addFloor("F1", "P1");
        addFloor("F2", "P2");
        assertDoesNotThrow(() -> access.requireFloorAccess("F1"));
        assertThrows(AccessDeniedException.class, () -> access.requireFloorAccess("F2"));
        assertEquals("楼层不存在，请先创建项目和楼层", assertThrows(BusinessException.class,
            () -> access.requireFloorAccess("UNKNOWN")).getMessage());
    }

    @Test void unknownProjectRejectedAsMissing() {
        enforcementOn("USR-1");
        assertEquals("项目不存在", assertThrows(BusinessException.class,
            () -> access.requireMember("UNKNOWN")).getMessage());
    }

    @Test void crossWorkspaceMemberDeniedEvenWithMembership() {
        addWorkspace("W1", "USR-D1");
        addWorkspace("W2", "USR-D2");
        addProject("P1", "W2");
        addMember("P1", "USR-1", "COLLABORATOR");
        // USR-1 账号归属 W1，却是 W2 项目的成员（异常数据）：写入端拒绝之外，读取端同样拦截。
        enforcementOn("USR-1", "W1");
        assertThrows(AccessDeniedException.class, () -> access.requireMember("P1"));
        assertThrows(AccessDeniedException.class, () -> access.requireStatusManager("P1"));
    }

    @Test void sameWorkspaceMemberAllowed() {
        addWorkspace("W1", "USR-D1");
        addProject("P1", "W1");
        addMember("P1", "USR-1", "LEADER");
        addMember("P1", "USR-2", "COLLABORATOR");
        enforcementOn("USR-2", "W1");
        assertDoesNotThrow(() -> access.requireMember("P1"));
        assertThrows(AccessDeniedException.class, () -> access.requireStatusManager("P1"));
        enforcementOn("USR-1", "W1");
        assertDoesNotThrow(() -> access.requireStatusManager("P1"));
    }

    @Test void dealerOwnerAccessesAndManagesWorkspaceProjectsWithoutMembership() {
        addWorkspace("W1", "USR-D1");
        addProject("P1", "W1");
        addMember("P1", "USR-1", "LEADER");
        enforcementOn("USR-D1", "W1");
        currentUser.currentUser().setRole("DEALER");
        assertDoesNotThrow(() -> access.requireMember("P1"));
        assertDoesNotThrow(() -> access.requireStatusManager("P1"));
    }

    @Test void dealerOwnerCannotTouchOtherWorkspaceProjects() {
        addWorkspace("W1", "USR-D1");
        addWorkspace("W2", "USR-D2");
        addProject("P2", "W2");
        enforcementOn("USR-D1", "W1");
        currentUser.currentUser().setRole("DEALER");
        assertThrows(AccessDeniedException.class, () -> access.requireMember("P2"));
        assertThrows(AccessDeniedException.class, () -> access.requireStatusManager("P2"));
    }

    @Test void accessibleProjectsComeFromMembership() {
        addProject("P1", null);
        addProject("P2", null);
        addProject("P3", null);
        enforcementOn("USR-1");
        addMember("P1", "USR-1", "LEADER");
        addMember("P2", "USR-1", "COLLABORATOR");
        addMember("P3", "USR-2", "LEADER");
        assertEquals(Set.of("P1", "P2"), access.accessibleProjectIds());
    }

    @Test void accessibleProjectsFilterCrossWorkspaceAndIncludeDealerWorkspace() {
        addWorkspace("W1", "USR-D1");
        addWorkspace("W2", "USR-D2");
        addProject("P1", "W1");
        addProject("P2", "W1");
        addProject("P3", "W2");
        addMember("P1", "USR-1", "COLLABORATOR");
        addMember("P3", "USR-1", "COLLABORATOR"); // 异常跨工作区成员关系，不应可见
        enforcementOn("USR-1", "W1");
        assertEquals(Set.of("P1"), access.accessibleProjectIds());
        // 经销商主号可见本工作区全部项目，无论是否成员。
        enforcementOn("USR-D1", "W1");
        currentUser.currentUser().setRole("DEALER");
        assertEquals(Set.of("P1", "P2"), access.accessibleProjectIds());
    }

    @Test void systemAdminUsesDedicatedOversightInsteadOfTheProjectWorkspace() {
        addWorkspace("W1", "USR-D1");
        addWorkspace("W2", "USR-D2");
        addProject("P1", "W1");
        addProject("P2", "W2");
        addFloor("F2", "P2");
        enforcementOnAdmin("USR-ADMIN");

        assertTrue(access.accessibleProjectIds().isEmpty());
        assertTrue(access.isSystemAdminView());
        assertThrows(AccessDeniedException.class, () -> access.requireProjectRead("P2"));
        assertThrows(AccessDeniedException.class, () -> access.requireMember("P2"));
        assertThrows(AccessDeniedException.class, () -> access.requireFloorPermission("F2", OfficeProjectPermission.READ));
        assertThrows(AccessDeniedException.class, () -> access.requirePermission("P2", OfficeProjectPermission.QUOTE_READ));
        assertFalse(access.canManageStatus(projects.get("P2"), List.of()));

        assertThrows(AccessDeniedException.class,
            () -> access.requirePermission("P2", OfficeProjectPermission.EDIT));
        assertThrows(AccessDeniedException.class,
            () -> access.requirePermission("P2", OfficeProjectPermission.MARGIN_READ));
        assertThrows(AccessDeniedException.class,
            () -> access.requirePermission("P2", OfficeProjectPermission.EXPORT_QUOTE));
        assertThrows(AccessDeniedException.class, () -> access.requireWorkspaceOwner("P2"));
        assertThrows(AccessDeniedException.class, access::workspaceForProjectCreation);
    }

    @Test void systemAdminWithLegacyLeaderMembershipStillAuditsReadOnly() {
        addProject("P1", null);
        addMember("P1", "USR-ADMIN", "LEADER");
        enforcementOnAdmin("USR-ADMIN");

        assertThrows(AccessDeniedException.class, () -> access.requireProjectRead("P1"));
        assertFalse(access.canManageStatus(projects.get("P1"), members));
        assertThrows(AccessDeniedException.class, () -> access.requireStatusManager("P1"));
        assertThrows(AccessDeniedException.class, () -> access.requireMember("P1"));
    }

    private List<String> params(QueryWrapper<?> query) {
        query.getSqlSegment();
        return query.getParamNameValuePairs().values().stream().flatMap(value -> {
            if (value instanceof Collection<?> values) return values.stream();
            return Stream.of(value);
        }).filter(String.class::isInstance).map(String.class::cast).toList();
    }
}

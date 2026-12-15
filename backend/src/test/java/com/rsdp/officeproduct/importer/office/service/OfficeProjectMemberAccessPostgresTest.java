package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.auth.AuthService;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.SchemaInitializer;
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
import com.rsdp.officeproduct.importer.office.dto.CreateOfficeFloorRequest;
import com.rsdp.officeproduct.importer.office.dto.CreateOfficeProjectRequest;
import com.rsdp.officeproduct.importer.office.dto.OfficeProjectDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeDealerTeamDto;
import com.rsdp.officeproduct.importer.office.dto.SaveDealerTeamRequest;
import com.rsdp.officeproduct.importer.office.dto.ProjectMemberDto;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDealerTeamMapper;
import com.rsdp.officeproduct.importer.office.dto.UpdateProjectMembersRequest;
import com.rsdp.officeproduct.importer.office.mapper.OfficeAuditLogMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectMemberMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectTeamMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProposalConfirmationMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import com.rsdp.officeproduct.importer.office.mapper.RenderPreviewMapper;
import com.rsdp.officeproduct.importer.util.CurrentUserContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static com.rsdp.officeproduct.importer.office.service.OfficeProjectPermission.EDIT;
import static com.rsdp.officeproduct.importer.office.service.OfficeProjectPermission.READ;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** 真实迁移、项目服务、鉴权、审计和事务，每个用例独立 schema。 */
@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class OfficeProjectMemberAccessPostgresTest {
    private final String schema = "member_access_" + UUID.randomUUID().toString().replace("-", "");
    private JdbcTemplate database;
    private JdbcTemplate jdbc;
    private TransactionTemplate transactions;
    private OfficeProjectService projects;
    private OfficeProjectAccessService access;
    private OfficeDealerTeamService dealerTeams;
    private OfficeWorkspaceMapper workspaces;
    private String projectId;

    @BeforeEach void setUp() throws Exception {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String user = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        database = new JdbcTemplate(new DriverManagerDataSource(url, user, password));
        database.execute("create schema " + schema);
        var scoped = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, user, password);
        new SchemaInitializer(scoped).init();
        jdbc = new JdbcTemplate(scoped);
        transactions = new TransactionTemplate(new DataSourceTransactionManager(scoped));
        jdbc.execute("""
            insert into office_user(user_id, username, password_hash, display_name, role)
            values ('owner','owner','!','本区经销商','DEALER'), ('other','other','!','别区经销商','DEALER');
            insert into office_workspace(workspace_id, name, owner_user_id, dealer_slot_no)
            values ('W','本区','owner',1), ('X','别区','other',2);
            update office_user u set workspace_id = w.workspace_id from office_workspace w where u.user_id = w.owner_user_id;
            insert into office_user(user_id, username, password_hash, display_name, role, workspace_id, source)
            select id, id, '!', id, 'USER', workspace, source from (values
                ('lead','W','DEALER_STAFF'), ('a','W','DEALER_STAFF'), ('b','W','DEALER_STAFF'),
                ('c','W','DEALER_STAFF'), ('outside','X','DEALER_STAFF'),
                ('sales',null,'FACTORY_SALES'), ('sales-other','X','FACTORY_SALES'),
                ('sales-local','W','FACTORY_SALES'), ('sales-off',null,'FACTORY_SALES')
            ) as staff(id, workspace, source);
            update office_user set status = 'disabled' where user_id = 'sales-off';
            insert into office_dealer_salesperson(workspace_id, salesperson_id)
            values ('W','sales'), ('W','sales-off'), ('X','sales-other')
            """);

        var config = new MybatisConfiguration();
        config.setMapUnderscoreToCamelCase(true);
        config.addMapper(OfficeDesignProjectMapper.class);
        config.addMapper(OfficeDesignFloorMapper.class);
        config.addMapper(OfficeProjectMemberMapper.class);
        config.addMapper(OfficeProjectTeamMapper.class);
        config.addMapper(OfficeDealerTeamMapper.class);
        config.addMapper(OfficeWorkspaceMapper.class);
        config.addMapper(OfficeUserMapper.class);
        config.addMapper(OfficeAuditLogMapper.class);
        var factory = new MybatisSqlSessionFactoryBean();
        factory.setConfiguration(config);
        factory.setDataSource(scoped);
        factory.afterPropertiesSet();
        var session = new SqlSessionTemplate(factory.getObject());
        var projectMapper = session.getMapper(OfficeDesignProjectMapper.class);
        var floorMapper = session.getMapper(OfficeDesignFloorMapper.class);
        var memberMapper = session.getMapper(OfficeProjectMemberMapper.class);
        var users = session.getMapper(OfficeUserMapper.class);
        var auth = mock(AuthService.class);
        when(auth.isEnabled()).thenReturn(true);
        var currentUser = new CurrentUserService(auth, users);
        access = new OfficeProjectAccessService(currentUser, memberMapper, floorMapper, projectMapper,
            session.getMapper(OfficeWorkspaceMapper.class));
        var audit = new OfficeAuditService(session.getMapper(OfficeAuditLogMapper.class), currentUser);
        workspaces = session.getMapper(OfficeWorkspaceMapper.class);
        dealerTeams = new OfficeDealerTeamService(currentUser, workspaces, session.getMapper(OfficeDealerTeamMapper.class), audit);
        var teamAssignments = new OfficeProjectTeamService(session.getMapper(OfficeProjectTeamMapper.class), audit);
        projects = new OfficeProjectService(projectMapper, floorMapper, memberMapper, teamAssignments, users, access, audit, mock(OfficeProjectActivityWriter.class), new ObjectMapper(),
            mock(OfficeCartMapper.class), mock(QuotationCatalog.class), mock(SharedCatalogService.class),
            mock(OfficeProposalConfirmationMapper.class), mock(OfficeCanvasMapper.class), mock(OfficeWorkspaceLockMapper.class),
            mock(RenderPreviewMapper.class), mock(SpaceTemplateMapper.class), mock(FloorPlanAnalysisMapper.class),
            mock(FloorPlanRoomMapper.class), mock(FloorPlanSceneRevisionMapper.class), mock(FloorPlanDocumentMapper.class),
            mock(FloorPlanPageMapper.class), mock(FloorPlanSourceSceneMapper.class), mock(FloorPlanDesignSceneMapper.class),
            mock(FloorPlanDesignRevisionMapper.class), mock(FloorPlanCalibrationMapper.class),
            mock(FloorPlanConfirmationMapper.class), mock(FloorPlanOperationReceiptMapper.class), mock(ApplicationEventPublisher.class), workspaces);

        CurrentUserContext.set("owner");
        var floor = new CreateOfficeFloorRequest();
        floor.setName("一楼");
        var create = new CreateOfficeProjectRequest();
        create.setName("成员权限测试");
        create.setFloors(List.of(floor));
        create.setLeaderUserId("lead");
        create.setCollaboratorUserIds(List.of("a"));
        var project = transactions.execute(status -> projects.createProject(create));
        projectId = project.getProjectId();
        assertTrue(project.isCanGrantPermissions());
        assertEquals(List.of(READ), project.getCollaborators().get(0).getPermissions());
    }

    @AfterEach void tearDown() {
        CurrentUserContext.clear();
        if (database != null) database.execute("drop schema if exists " + schema + " cascade");
    }

    private OfficeDealerTeamDto team(String name, String leader, String... members) {
        return transactions.execute(status -> dealerTeams.create(new SaveDealerTeamRequest(name, leader, List.of(members), null)));
    }

    private UpdateProjectMembersRequest assign(OfficeDealerTeamDto team) {
        var request = members("a");
        request.setTeamIds(List.of(team.teamId()));
        request.setTeamVersions(Map.of(team.teamId(), team.version()));
        request.setExpectedTeamIds(List.of());
        return request;
    }

    @Test void onlyHandoffsInvolvingTheOwnerResetTheProjectPrice() {
        jdbc.update("update office_design_project set pricing_coefficient = 1.7 where project_id = ?", projectId);
        var toEmployee = members("lead");
        toEmployee.setLeaderUserId("a");
        replace(toEmployee);
        assertEquals(1, jdbc.queryForObject("""
            select pricing_version from office_design_project where project_id = ? and pricing_coefficient = 1.7
            """, Integer.class, projectId));
        var toOwner = members("lead", "a");
        toOwner.setLeaderUserId("owner");
        replace(toOwner);
        assertEquals(2, jdbc.queryForObject("""
            select pricing_version from office_design_project where project_id = ? and pricing_coefficient is null
            """, Integer.class, projectId));
        replace(toOwner);
        // 模拟旧版本主号名下遗留的单独设置。再交给员工不得自动恢复。
        jdbc.update("update office_design_project set pricing_coefficient = 1.9 where project_id = ?", projectId);
        replace(members("a"));
        assertEquals(3, jdbc.queryForObject("""
            select pricing_version from office_design_project where project_id = ? and pricing_coefficient is null
            """, Integer.class, projectId));
    }

    @Test void projectCreationExpandsOverlappingTeamsButRequiresAnIndependentProjectLeader() {
        var first = team("设计", "a", "a", "b");
        var second = team("交付", "c", "b", "c");
        var floor = new CreateOfficeFloorRequest();
        floor.setName("一楼");
        var create = new CreateOfficeProjectRequest();
        create.setFloors(List.of(floor));
        create.setName("两组协同");
        create.setTeamIds(List.of(first.teamId(), second.teamId()));
        create.setTeamVersions(Map.of(first.teamId(), first.version(), second.teamId(), second.version()));
        create.setCollaboratorUserIds(List.of("b", "sales"));
        assertThrows(BusinessException.class, () -> transactions.execute(status -> projects.createProject(create)));
        create.setLeaderUserId("lead");
        var result = transactions.execute(status -> projects.createProject(create));
        assertEquals("lead", result.getLeader().getUserId());
        assertEquals(2, result.getTeams().size());
        assertEquals(List.of("a", "b", "c", "sales"), result.getCollaborators().stream()
            .map(ProjectMemberDto::getUserId).sorted().toList());
        CurrentUserContext.set("a");
        assertThrows(AccessDeniedException.class, () -> access.requireStatusManager(result.getProjectId()));
        assertEquals(2, projects.listProjects(false).stream().filter(p -> result.getProjectId().equals(p.getProjectId()))
            .findFirst().orElseThrow().getTeams().size());
        CurrentUserContext.set("sales");
        assertTrue(projects.listProjects(false).getFirst().getTeams().isEmpty());
    }

    @Test void rosterChangesAndProjectLeadershipNeverPropagateToTheOtherRole() {
        var team = team("设计", "b", "a", "b");
        CurrentUserContext.set("b");
        assertThrows(AccessDeniedException.class, () -> access.requireMember(projectId));
        CurrentUserContext.set("owner");
        var saved = replace(assign(team));
        assertEquals("lead", saved.getLeader().getUserId());
        assertEquals(2, saved.getCollaborators().size());
        assertEquals(List.of(READ), saved.getCollaborators().stream().filter(m -> "b".equals(m.getUserId()))
            .findFirst().orElseThrow().getPermissions());
        var updated = transactions.execute(status -> dealerTeams.update(team.teamId(),
            new SaveDealerTeamRequest("设计二组", "c", List.of("a", "c"), team.version())));
        CurrentUserContext.set("c");
        assertThrows(AccessDeniedException.class, () -> access.requireMember(projectId));
        CurrentUserContext.set("b");
        access.requireMember(projectId);
        assertThrows(AccessDeniedException.class, () -> replace(members("b")));
        CurrentUserContext.set("owner");
        var transfer = members("lead", "b");
        transfer.setLeaderUserId("a");
        var changed = replace(transfer);
        assertEquals("a", changed.getLeader().getUserId());
        assertEquals("设计二组", changed.getTeams().getFirst().name());
        assertEquals("c", dealerTeams.list().getFirst().leaderUserId());
        CurrentUserContext.set("a");
        var invite = members("lead", "b", "c");
        invite.setLeaderUserId("a");
        assertTrue(replace(invite).isCanRemoveMembers());
        CurrentUserContext.set("owner");
        transactions.executeWithoutResult(status -> dealerTeams.delete(updated.teamId(), updated.version()));
        assertTrue(projects.listProjects(false).getFirst().getTeams().isEmpty());
        assertEquals(4, projects.listMembers(projectId).size());
    }

    @Test void assignmentOnlyIncludesActiveEmployeesAndRejectsEmptyTeams() {
        var active = team("一组", "b", "b", "c");
        var inactive = team("二组", "c", "c");
        jdbc.update("update office_user set status='disabled' where user_id='c'");
        assertThrows(BusinessException.class, () -> replace(assign(inactive)));
        var saved = replace(assign(active));
        assertEquals(List.of("a", "b"), saved.getCollaborators().stream().map(ProjectMemberDto::getUserId).sorted().toList());
        assertEquals(List.of(active.teamId()), saved.getTeams().stream().map(OfficeProjectDto.Team::teamId).toList());
    }

    @Test void teamSelectionRequiresOwnerScopeFreshVersionsAndDoesNotReinviteRemovedEmployees() {
        var team = team("本区", "b", "a", "b");
        CurrentUserContext.set("lead");
        assertThrows(AccessDeniedException.class, () -> replace(assign(team)));
        CurrentUserContext.set("a");
        assertThrows(AccessDeniedException.class, () -> replace(assign(team)));
        CurrentUserContext.set("other");
        var other = team("别区", "outside", "outside");
        CurrentUserContext.set("owner");
        assertThrows(BusinessException.class, () -> replace(assign(other)));
        var stale = assign(team);
        transactions.executeWithoutResult(status -> workspaces.invalidateTeamRosters("b"));
        assertEquals(409, assertThrows(BusinessException.class, () -> replace(stale)).getCode());
        assertEquals(2, projects.listMembers(projectId).size());
        var current = dealerTeams.list().getFirst();
        replace(assign(current));
        assertEquals(409, assertThrows(BusinessException.class, () -> replace(assign(current))).getCode());
        assertEquals(3, projects.listMembers(projectId).size());
        var removed = replace(members("a"));
        assertEquals(1, removed.getCollaborators().size());
        assertEquals(1, removed.getTeams().size());
        var unlink = members("a");
        unlink.setTeamIds(List.of());
        unlink.setExpectedTeamIds(List.of(team.teamId()));
        assertTrue(replace(unlink).getTeams().isEmpty());
        assertEquals(2, projects.listMembers(projectId).size());
        assertEquals(2, dealerTeams.list().getFirst().members().size());
    }

    @Test void newCollaboratorsCanContinueInvitingAndRemovingTheInviterDoesNotRemoveTheirInvitees() {
        CurrentUserContext.set("a");
        var added = replace(members("a", "b"));
        assertTrue(added.isCanAddMembers());
        assertFalse(added.isCanRemoveMembers());
        assertFalse(added.isCanGrantPermissions());
        CurrentUserContext.set("b");
        replace(members("a", "b", "c"));
        assertThrows(AccessDeniedException.class, () -> replace(members("a", "b")));

        CurrentUserContext.set("lead");
        var removed = replace(members("b", "c"));
        assertTrue(removed.isCanRemoveMembers());
        assertFalse(removed.isCanGrantPermissions());
        assertEquals(List.of("a", "b"), jdbc.queryForList("""
            select added_by from office_project_member where project_id = ? and user_id in ('b','c') order by user_id
            """, String.class, projectId));
        CurrentUserContext.set("a");
        assertThrows(AccessDeniedException.class, () -> access.requireMember(projectId));
        CurrentUserContext.set("owner");
        replace(members("c"));
        CurrentUserContext.set("c");
        assertEquals(Set.of(projectId), access.accessibleProjectIds());
        assertTrue(replace(members("c", "a")).isCanAddMembers());
    }

    @Test void legacyManageBitCannotRemoveMembersAndOnlyOwnerCanDelegateOrChangeLeader() {
        replace(members("a", "b"));
        jdbc.update("update office_project_member set permission_flags = 1 | 32 where project_id = ? and user_id = 'a'", projectId);
        var grant = members("a", "b");
        grant.setPermissions(Map.of("a", List.of(READ, EDIT)));
        var transfer = members("a", "lead");
        transfer.setLeaderUserId("b");
        for (String actor : List.of("a", "lead")) {
            CurrentUserContext.set(actor);
            assertThrows(AccessDeniedException.class, () -> replace(grant));
            assertThrows(AccessDeniedException.class, () -> replace(transfer));
        }
        CurrentUserContext.set("a");
        assertThrows(AccessDeniedException.class, () -> replace(members("a")));
        assertFalse(access.can(projectId, EDIT));
        CurrentUserContext.set("owner");
        replace(grant);
        assertEquals("b", replace(transfer).getLeader().getUserId());
        CurrentUserContext.set("a");
        assertTrue(access.can(projectId, EDIT));
    }

    @Test void staleFullListCannotEraseAnInvitationAndNonMembersCannotInviteThemselves() {
        CurrentUserContext.set("b");
        assertThrows(AccessDeniedException.class, () -> replace(members("a", "b")));
        CurrentUserContext.set("a");
        replace(members("a", "b"));
        CurrentUserContext.set("lead");
        var stale = members("a", "c");
        stale.setExpectedMemberIds(List.of("lead", "a"));
        assertThrows(BusinessException.class, () -> replace(stale));
        CurrentUserContext.set("b");
        assertEquals(Set.of(projectId), access.accessibleProjectIds());
        CurrentUserContext.set("c");
        assertTrue(access.accessibleProjectIds().isEmpty());
    }

    @Test void simultaneousEditsWithSameOriginalRosterCannotOverwriteEachOther() throws Exception {
        var start = new CyclicBarrier(2);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var tasks = List.of("b", "c").stream().map(id -> pool.submit(() -> {
                CurrentUserContext.set(id.equals("b") ? "lead" : "a");
                try {
                    var request = members("a", id);
                    request.setExpectedMemberIds(List.of("lead", "a"));
                    start.await(10, TimeUnit.SECONDS);
                    replace(request);
                    return 200;
                } catch (BusinessException e) {
                    return e.getCode();
                } finally {
                    CurrentUserContext.clear();
                }
            })).toList();
            int first = tasks.get(0).get(15, TimeUnit.SECONDS);
            int second = tasks.get(1).get(15, TimeUnit.SECONDS);
            assertEquals(List.of(200, 409), List.of(first, second).stream().sorted().toList());
        }
        assertEquals(3, projects.listMembers(projectId).size());
    }

    @Test void revokedReadCannotBeRecoveredByInvitingOthersAndLegacyProjectsHaveNoInvitationScope() {
        var deny = members("a");
        deny.setPermissions(Map.of("a", List.of()));
        replace(deny);
        CurrentUserContext.set("a");
        assertThrows(AccessDeniedException.class, () -> replace(members("a", "b")));
        assertThrows(AccessDeniedException.class, () -> projects.listAssignableUsers(null, projectId));
        assertTrue(projects.listAssignableUsers(null, null).isEmpty());
        jdbc.update("update office_design_project set workspace_id = null where project_id = ?", projectId);
        CurrentUserContext.set("lead");
        access.requireMember(projectId);
        assertThrows(AccessDeniedException.class, () -> replace(members("a", "outside")));
    }

    @Test void collaboratorInvitationCannotReinstateLegacyRevokedPermissions() {
        jdbc.update("update office_project_member set permission_flags = 0 where project_id = ? and user_id = 'lead'", projectId);
        CurrentUserContext.set("a");
        replace(members("a", "b"));
        CurrentUserContext.set("lead");
        assertThrows(AccessDeniedException.class, () -> access.requireMember(projectId));
        CurrentUserContext.set("b");
        assertTrue(access.can(projectId, READ));
        assertFalse(access.can(projectId, EDIT));
    }

    @Test void grantingCostsToCollaboratorsOrRemovingLeaderReadIsRejected() {
        var grant = members("a");
        grant.setPermissions(Map.of("a", List.of(READ, OfficeProjectPermission.QUOTE_READ, OfficeProjectPermission.MARGIN_READ)));
        assertThrows(BusinessException.class, () -> replace(grant));
        grant.setPermissions(Map.of("lead", List.of()));
        assertThrows(BusinessException.class, () -> replace(grant));
        grant.setPermissions(Map.of("a", List.of(READ, OfficeProjectPermission.MANAGE_MEMBERS)));
        assertThrows(BusinessException.class, () -> replace(grant));
    }

    @Test void factorySalesRequireBothDealerAssignmentAndProjectMembershipAndCannotInviteOrManage() {
        CurrentUserContext.set("sales");
        assertTrue(access.accessibleProjectIds().isEmpty());
        assertThrows(AccessDeniedException.class, () -> access.requireMember(projectId));
        CurrentUserContext.set("a");
        List<AssignableUserDto> candidates = projects.listAssignableUsers("sales", projectId);
        assertEquals(List.of("sales"), candidates.stream().map(AssignableUserDto::getUserId).toList());
        assertTrue(candidates.get(0).isFactorySales());
        for (String user : List.of("sales-other", "sales-local", "sales-off", "outside")) {
            assertThrows(BusinessException.class, () -> replace(members("a", user)), user);
        }
        var added = replace(members("a", "sales"));
        var sales = added.getCollaborators().stream().filter(m -> "sales".equals(m.getUserId())).findFirst().orElseThrow();
        assertTrue(sales.isFactorySales());
        assertEquals(List.of(READ), sales.getPermissions());

        CurrentUserContext.set("owner");
        var promote = members("a", "lead");
        promote.setLeaderUserId("sales");
        assertThrows(BusinessException.class, () -> replace(promote));
        var grant = members("a", "sales");
        grant.setPermissions(Map.of("sales", List.of(READ, EDIT)));
        assertThrows(BusinessException.class, () -> replace(grant));

        CurrentUserContext.set("sales");
        assertEquals(Set.of(projectId), access.accessibleProjectIds());
        access.requireMember(projectId);
        assertFalse(access.can(projectId, EDIT));
        assertTrue(projects.listProjectBudgets().isEmpty());
        assertTrue(projects.listAssignableUsers(null, projectId).isEmpty());
        jdbc.update("update office_project_member set permission_flags = 127 where project_id = ? and user_id = 'sales'", projectId);
        for (var permission : OfficeProjectPermission.values()) {
            assertEquals(permission == READ, access.can(projectId, permission));
        }
        assertThrows(AccessDeniedException.class, () -> replace(members("a", "sales", "b")));
        assertThrows(AccessDeniedException.class, () -> replace(members("sales")));
        jdbc.update("delete from office_dealer_salesperson where workspace_id = 'W' and salesperson_id = 'sales'");
        assertTrue(access.accessibleProjectIds().isEmpty());
        assertThrows(AccessDeniedException.class, () -> access.requireMember(projectId));
    }

    private UpdateProjectMembersRequest members(String... collaborators) {
        var request = new UpdateProjectMembersRequest();
        request.setLeaderUserId("lead");
        request.setCollaboratorUserIds(List.of(collaborators));
        return request;
    }

    private OfficeProjectDto replace(UpdateProjectMembersRequest request) {
        return transactions.execute(status -> projects.replaceMembers(projectId, request));
    }
}

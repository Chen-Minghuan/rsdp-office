package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.config.SchemaInitializer;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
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
import com.rsdp.officeproduct.importer.office.dto.OfficeProjectDto;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectMemberMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProposalConfirmationMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import com.rsdp.officeproduct.importer.office.mapper.RenderPreviewMapper;
import com.rsdp.officeproduct.importer.office.product.LocalOfficeProductCatalog;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * TENANT-006 交付验收：同一系统管理员在真实数据库中巡查两个工作区的项目；
 * 普通成员仍只能看到自己获授权的项目，直接打开其他楼层被拒绝。
 */
@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class OfficeProjectAuditPostgresTest {

    @Test
    void adminAuditsEveryWorkspaceWhileMemberStaysScoped() throws Exception {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String user = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        var database = new DriverManagerDataSource(url, user, password);
        String schema = "project_audit_" + UUID.randomUUID().toString().replace("-", "");
        try (var connection = database.getConnection(); var statement = connection.createStatement()) {
            statement.execute("create schema " + schema);
        }
        try {
            var scoped = new DriverManagerDataSource(
                url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, user, password);
            new SchemaInitializer(scoped).init();
            seedTwoWorkspaces(scoped);

            var configuration = new MybatisConfiguration();
            configuration.setMapUnderscoreToCamelCase(true);
            configuration.addMapper(OfficeDesignProjectMapper.class);
            configuration.addMapper(OfficeDesignFloorMapper.class);
            configuration.addMapper(OfficeProjectMemberMapper.class);
            configuration.addMapper(OfficeWorkspaceMapper.class);
            var factory = new MybatisSqlSessionFactoryBean();
            factory.setConfiguration(configuration);
            factory.setDataSource(scoped);
            factory.afterPropertiesSet();
            var sqlSession = new SqlSessionTemplate(factory.getObject());

            var currentUser = mock(CurrentUserService.class);
            when(currentUser.authEnabled()).thenReturn(true);
            var projectMapper = sqlSession.getMapper(OfficeDesignProjectMapper.class);
            var floorMapper = sqlSession.getMapper(OfficeDesignFloorMapper.class);
            var memberMapper = sqlSession.getMapper(OfficeProjectMemberMapper.class);
            var workspaceMapper = sqlSession.getMapper(OfficeWorkspaceMapper.class);
            var access = new OfficeProjectAccessService(currentUser, memberMapper, floorMapper, projectMapper, workspaceMapper);
            var service = service(projectMapper, floorMapper, memberMapper, workspaceMapper, access);

            when(currentUser.currentUser()).thenReturn(user("USR-ADMIN", null, true));
            List<OfficeProjectDto> audited = service.listProjects();
            assertEquals(Set.of("OPRJ-A", "OPRJ-B", "OPRJ-LEGACY"),
                audited.stream().map(OfficeProjectDto::getProjectId).collect(Collectors.toSet()));
            assertTrue(audited.stream().allMatch(OfficeProjectDto::isAuditView));
            assertEquals(Map.of("OPRJ-A", "工作区甲", "OPRJ-B", "工作区乙"),
                audited.stream().filter(project -> project.getWorkspaceName() != null)
                    .collect(Collectors.toMap(OfficeProjectDto::getProjectId, OfficeProjectDto::getWorkspaceName)));
            assertEquals(Set.of("OFLR-A"), floorIds(audited, "OPRJ-A"));
            assertEquals(Set.of("OFLR-B"), floorIds(audited, "OPRJ-B"));
            assertDoesNotThrow(() -> access.requireFloorAccess("OFLR-B"));
            assertThrows(AccessDeniedException.class,
                () -> access.requirePermission("OPRJ-B", OfficeProjectPermission.EDIT));
            assertTrue(audited.stream().noneMatch(OfficeProjectDto::isCanManageStatus));
            assertThrows(AccessDeniedException.class, () -> service.updateStatus("OPRJ-LEGACY", "COMPLETED"));
            assertThrows(AccessDeniedException.class, () -> access.requireMember("OPRJ-LEGACY"));
            assertEquals("DESIGNING", projectMapper.selectById("OPRJ-LEGACY").getStatus());

            when(currentUser.currentUser()).thenReturn(user("USR-MEMBER", "WS-A", false));
            List<OfficeProjectDto> scopedProjects = service.listProjects();
            assertEquals(List.of("OPRJ-A"),
                scopedProjects.stream().map(OfficeProjectDto::getProjectId).toList());
            assertDoesNotThrow(() -> access.requireFloorAccess("OFLR-A"));
            assertThrows(AccessDeniedException.class, () -> access.requireFloorAccess("OFLR-B"));
        } finally {
            try (var connection = database.getConnection(); var statement = connection.createStatement()) {
                statement.execute("drop schema if exists " + schema + " cascade");
            }
        }
    }

    private void seedTwoWorkspaces(DriverManagerDataSource scoped) throws Exception {
        try (var connection = scoped.getConnection(); var statement = connection.createStatement()) {
            statement.execute("""
                insert into office_user(user_id, username, password_hash, display_name, role, status, workspace_id, is_system_admin)
                values ('USR-ADMIN', 'admin', 'x', '系统管理员', 'ADMIN', 'active', null, true),
                       ('USR-D1', 'dealer1', 'x', '经销商甲', 'DEALER', 'active', null, false),
                       ('USR-D2', 'dealer2', 'x', '经销商乙', 'DEALER', 'active', null, false),
                       ('USR-MEMBER', 'member1', 'x', '成员一', 'USER', 'active', null, false)
                """);
            statement.execute("""
                insert into office_workspace(workspace_id, name, owner_user_id, dealer_slot_no)
                values ('WS-A', '工作区甲', 'USR-D1', 1), ('WS-B', '工作区乙', 'USR-D2', 2)
                """);
            statement.execute("update office_user set workspace_id = 'WS-A' where user_id = 'USR-MEMBER'");
            statement.execute("""
                insert into office_design_project(project_id, name, status, workspace_id)
                values ('OPRJ-A', '同名项目', 'DESIGNING', 'WS-A'),
                       ('OPRJ-B', '同名项目', 'DESIGNING', 'WS-B'),
                       ('OPRJ-LEGACY', '历史项目', 'DESIGNING', null)
                """);
            statement.execute("""
                insert into office_design_floor(floor_id, project_id, name, sort_order)
                values ('OFLR-A', 'OPRJ-A', '一层', 0), ('OFLR-B', 'OPRJ-B', '一层', 0)
                """);
            statement.execute("""
                insert into office_project_member(project_id, user_id, role, permission_flags)
                values ('OPRJ-A', 'USR-MEMBER', 'COLLABORATOR', 1),
                       ('OPRJ-LEGACY', 'USR-ADMIN', 'LEADER', 3)
                """);
        }
    }

    private OfficeProjectService service(OfficeDesignProjectMapper projectMapper, OfficeDesignFloorMapper floorMapper,
                                         OfficeProjectMemberMapper memberMapper, OfficeWorkspaceMapper workspaceMapper,
                                         OfficeProjectAccessService access) {
        var confirmationMapper = mock(OfficeProposalConfirmationMapper.class);
        when(confirmationMapper.confirmedFloorIds(anyList())).thenReturn(List.of());
        var canvasMapper = mock(OfficeCanvasMapper.class);
        when(canvasMapper.selectLatestByFloorIds(anyList())).thenReturn(List.of());
        var cartMapper = mock(OfficeCartMapper.class);
        when(cartMapper.selectList(any())).thenReturn(List.of());
        var userMapper = mock(OfficeUserMapper.class);
        when(userMapper.selectBatchIds(any(Collection.class))).thenReturn(List.of());
        return new OfficeProjectService(projectMapper, floorMapper, memberMapper, userMapper, access,
            mock(OfficeAuditService.class), new ObjectMapper(), cartMapper,
            new QuotationCatalog(mock(RsdpCatalogGateway.class), mock(LocalOfficeProductCatalog.class),
                mock(OfficeCatalogLinks.class), mock(SharedCatalogService.class)),
            mock(SharedCatalogService.class), confirmationMapper, canvasMapper,
            mock(OfficeWorkspaceLockMapper.class), mock(RenderPreviewMapper.class), mock(SpaceTemplateMapper.class),
            mock(FloorPlanAnalysisMapper.class), mock(FloorPlanRoomMapper.class), mock(FloorPlanSceneRevisionMapper.class),
            mock(FloorPlanDocumentMapper.class), mock(FloorPlanPageMapper.class), mock(FloorPlanSourceSceneMapper.class),
            mock(FloorPlanDesignSceneMapper.class), mock(FloorPlanDesignRevisionMapper.class),
            mock(FloorPlanCalibrationMapper.class), mock(FloorPlanConfirmationMapper.class),
            mock(FloorPlanOperationReceiptMapper.class), workspaceMapper);
    }

    private Set<String> floorIds(List<OfficeProjectDto> projects, String projectId) {
        return projects.stream().filter(project -> projectId.equals(project.getProjectId()))
            .flatMap(project -> project.getFloors().stream())
            .map(floor -> floor.getFloorId()).collect(Collectors.toSet());
    }

    private OfficeUser user(String userId, String workspaceId, boolean systemAdmin) {
        var user = new OfficeUser();
        user.setUserId(userId);
        user.setWorkspaceId(workspaceId);
        user.setIsSystemAdmin(systemAdmin);
        return user;
    }
}

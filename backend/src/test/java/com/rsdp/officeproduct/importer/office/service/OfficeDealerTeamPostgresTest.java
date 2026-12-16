package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.rsdp.officeproduct.importer.auth.AuthService;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.SchemaInitializer;
import com.rsdp.officeproduct.importer.mapper.OfficeUserMapper;
import com.rsdp.officeproduct.importer.office.dto.OfficeDealerTeamDto;
import com.rsdp.officeproduct.importer.office.dto.SaveDealerTeamRequest;
import com.rsdp.officeproduct.importer.office.mapper.OfficeAuditLogMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDealerTeamMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import com.rsdp.officeproduct.importer.util.CurrentUserContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class OfficeDealerTeamPostgresTest {
    private final String schema = "dealer_teams_" + UUID.randomUUID().toString().replace("-", "");
    private JdbcTemplate database;
    private JdbcTemplate jdbc;
    private TransactionTemplate tx;
    private OfficeDealerTeamService service;

    @BeforeEach void setup() throws Exception {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String login = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        database = new JdbcTemplate(new DriverManagerDataSource(url, login, password));
        database.execute("create schema " + schema);
        var db = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, login, password);
        new SchemaInitializer(db).init();
        jdbc = new JdbcTemplate(db);
        tx = new TransactionTemplate(new DataSourceTransactionManager(db));
        jdbc.execute("""
            insert into office_user(user_id, username, password_hash, display_name, role)
            values ('owner','owner','!','经销商甲','DEALER'), ('other','other','!','经销商乙','DEALER');
            insert into office_workspace(workspace_id, name, owner_user_id, dealer_slot_no)
            values ('W','甲区','owner',1), ('X','乙区','other',2);
            update office_user u set workspace_id = w.workspace_id from office_workspace w where u.user_id = w.owner_user_id;
            insert into office_user(user_id, username, password_hash, display_name, role, workspace_id, source)
            select id, id, '!', id, 'USER', workspace, source from (values
                ('a','W','DEALER_STAFF'), ('b','W','DEALER_STAFF'), ('c','W','DEALER_STAFF'),
                ('out','X','DEALER_STAFF'), ('sales','W','FACTORY_SALES'), ('off','W','DEALER_STAFF')
            ) as staff(id, workspace, source);
            update office_user set status = 'disabled' where user_id = 'off'
            """);
        var config = new MybatisConfiguration();
        config.setMapUnderscoreToCamelCase(true);
        config.addMapper(OfficeDealerTeamMapper.class);
        config.addMapper(OfficeWorkspaceMapper.class);
        config.addMapper(OfficeUserMapper.class);
        config.addMapper(OfficeAuditLogMapper.class);
        var factory = new MybatisSqlSessionFactoryBean();
        factory.setConfiguration(config);
        factory.setDataSource(db);
        factory.afterPropertiesSet();
        var session = new SqlSessionTemplate(factory.getObject());
        var auth = mock(AuthService.class);
        when(auth.isEnabled()).thenReturn(true);
        var current = new CurrentUserService(auth, session.getMapper(OfficeUserMapper.class));
        service = new OfficeDealerTeamService(current, session.getMapper(OfficeWorkspaceMapper.class),
            session.getMapper(OfficeDealerTeamMapper.class), new OfficeAuditService(session.getMapper(OfficeAuditLogMapper.class), current));
        CurrentUserContext.set("owner");
    }

    @AfterEach void cleanup() {
        CurrentUserContext.clear();
        if (database != null) database.execute("drop schema if exists " + schema + " cascade");
    }

    @Test void employeeCanJoinMultipleTeamsAndSeeOnlyTheTeamsTheyBelongTo() {
        var first = create("  一组  ", "b", "a", "b");
        var second = create("二组", "a", "a", "c");
        assertEquals("一组", first.name());
        assertEquals(1, first.version());
        assertEquals(List.of("b", "a"), first.members().stream().map(OfficeDealerTeamDto.Member::userId).toList());
        assertEquals(2, service.list().size());
        CurrentUserContext.set("a");
        assertEquals(2, service.list().size());
        CurrentUserContext.set("b");
        assertEquals(List.of(first), service.list());
        assertThrows(AccessDeniedException.class, () -> tx.executeWithoutResult(s -> service.delete(first.teamId(), 1)));
        CurrentUserContext.set("c");
        assertEquals(List.of(second), service.list());
        CurrentUserContext.set("sales");
        assertThrows(AccessDeniedException.class, service::list);
        CurrentUserContext.set("other");
        assertTrue(service.list().isEmpty());
        assertThrows(BusinessException.class, () -> tx.executeWithoutResult(s -> service.delete(first.teamId(), 1)));
        assertEquals("一组", create("一组", "out", "out").name());
    }

    @Test void teamChangesAndDissolutionPreserveProjectLeaderMembersAndGrants() {
        var first = create("一组", "a", "a", "b");
        jdbc.execute("""
            insert into office_design_project(project_id, name, workspace_id) values ('P','测试项目','W');
            insert into office_project_member(project_id,user_id,role,permission_flags)
            values ('P','c','LEADER',3), ('P','a','COLLABORATOR',1)
            """);
        jdbc.update("insert into office_project_team(project_id,team_id,workspace_id,added_by) values ('P',?,'W','owner')",
            first.teamId());
        var before = jdbc.queryForList("select * from office_project_member where project_id='P' order by user_id");
        jdbc.update("update office_user set status='disabled' where user_id='b'");
        assertEquals("disabled", service.list().getFirst().members().getLast().status());
        var updated = tx.execute(s -> service.update(first.teamId(),
            new SaveDealerTeamRequest("更名", "c", List.of("a", "c"), first.version())));
        assertEquals("c", updated.leaderUserId());
        assertEquals(2, updated.version());
        assertEquals("更名", updated.name());
        assertEquals(before, jdbc.queryForList("select * from office_project_member where project_id='P' order by user_id"));
        assertEquals(409, assertThrows(BusinessException.class,
            () -> tx.executeWithoutResult(s -> service.delete(first.teamId(), 1))).getCode());
        tx.executeWithoutResult(s -> service.delete(first.teamId(), updated.version()));
        assertTrue(service.list().isEmpty());
        assertEquals(0, jdbc.queryForObject("select count(*) from office_project_team", Integer.class));
        assertEquals(0, jdbc.queryForObject("select count(*) from office_dealer_team_member", Integer.class));
        assertEquals(before, jdbc.queryForList("select * from office_project_member where project_id='P' order by user_id"));
        assertEquals(List.of("TEAM_CREATED", "TEAM_UPDATED", "TEAM_DELETED"), jdbc.queryForList(
            "select action from office_audit_log where actor_user_id='owner' and target_id=? order by audit_id",
            String.class, first.teamId()));
    }

    @Test void rejectsWrongDealerSalespeopleOwnerDisabledUsersAndDuplicateNames() {
        for (String id : List.of("out", "sales", "off", "owner", "missing")) {
            assertThrows(BusinessException.class, () -> create("一组", "a", "a", id));
            assertThrows(BusinessException.class, () -> create("一组", id, id));
        }
        var first = create("Studio", "a", "a");
        assertEquals(409, assertThrows(BusinessException.class, () -> create("studio", "b", "b")).getCode());
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update(
            "insert into office_dealer_team_member(team_id,workspace_id,user_id) values (?, 'W', 'out')", first.teamId()));
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update(
            "update office_dealer_team set leader_user_id = 'b' where team_id = ?", first.teamId()));
        assertEquals(List.of(first), service.list());
        assertEquals(1, jdbc.queryForObject("select count(*) from office_audit_log where target_type='TEAM'", Integer.class));
    }

    @Test void twoEditorsCannotOverwriteTheSameTeamVersion() throws Exception {
        var team = create("一组", "a", "a");
        var start = new CyclicBarrier(2);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var tasks = List.of("b", "c").stream().map(id -> pool.submit(() -> {
                CurrentUserContext.set("owner");
                try {
                    start.await(10, TimeUnit.SECONDS);
                    tx.executeWithoutResult(s -> service.update(team.teamId(),
                        new SaveDealerTeamRequest("一组", id, List.of(id), team.version())));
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
        assertEquals(2, service.list().getFirst().version());
    }

    private OfficeDealerTeamDto create(String name, String leader, String... ids) {
        return tx.execute(s -> service.create(new SaveDealerTeamRequest(name, leader, List.of(ids), null)));
    }
}

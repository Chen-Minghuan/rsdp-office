package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.rsdp.officeproduct.importer.auth.AuthService;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.SchemaInitializer;
import com.rsdp.officeproduct.importer.mapper.OfficeUserMapper;
import com.rsdp.officeproduct.importer.office.dto.DealerOversightGrants;
import com.rsdp.officeproduct.importer.office.mapper.OfficeAuditLogMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDealerOversightGrantMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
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
class OfficeDealerOversightGrantPostgresTest {
    private final String schema = "oversight_grants_" + UUID.randomUUID().toString().replace("-", "");
    private final AuthService auth = mock(AuthService.class);
    private JdbcTemplate database;
    private JdbcTemplate jdbc;
    private TransactionTemplate tx;
    private OfficeDealerOversightGrantService service;
    private OfficeWorkspaceService workspaces;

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
            values ('owner','owner','!','经销商甲','DEALER'), ('other','other','!','经销商乙','DEALER'),
                   ('factory','factory','!','工厂','DEALER'), ('admin','admin','!','管理员','ADMIN');
            update office_user set is_system_admin=true where user_id='admin';
            insert into office_workspace(workspace_id, name, owner_user_id, dealer_slot_no, workspace_type)
            values ('W','甲区','owner',1,'DEALER'), ('X','乙区','other',2,'DEALER'), ('F','工厂','factory',3,'FACTORY');
            update office_user u set workspace_id=w.workspace_id from office_workspace w where u.user_id=w.owner_user_id;
            insert into office_user(user_id, username, password_hash, display_name, role, workspace_id, source)
            values ('member','member','!','员工','USER','W','DEALER_STAFF'),
                   ('sales','sales','!','业务员','USER','F','FACTORY_SALES');
            """);
        var config = new MybatisConfiguration();
        config.setMapUnderscoreToCamelCase(true);
        config.addMapper(OfficeDealerOversightGrantMapper.class);
        config.addMapper(OfficeWorkspaceMapper.class);
        config.addMapper(OfficeUserMapper.class);
        config.addMapper(OfficeAuditLogMapper.class);
        config.addMapper(OfficeDesignProjectMapper.class);
        var factory = new MybatisSqlSessionFactoryBean();
        factory.setConfiguration(config);
        factory.setDataSource(db);
        factory.afterPropertiesSet();
        var session = new SqlSessionTemplate(factory.getObject());
        when(auth.isEnabled()).thenReturn(true);
        var users = session.getMapper(OfficeUserMapper.class);
        var current = new CurrentUserService(auth, users);
        var workspaceMapper = session.getMapper(OfficeWorkspaceMapper.class);
        var audit = new OfficeAuditService(session.getMapper(OfficeAuditLogMapper.class), current);
        service = new OfficeDealerOversightGrantService(current, workspaceMapper,
            session.getMapper(OfficeDealerOversightGrantMapper.class), audit);
        workspaces = new OfficeWorkspaceService(workspaceMapper, users, session.getMapper(OfficeDesignProjectMapper.class), current, audit);
        CurrentUserContext.set("owner");
    }

    @AfterEach void cleanup() {
        CurrentUserContext.clear();
        if (database != null) database.execute("drop schema if exists " + schema + " cascade");
    }

    @Test void ownerChoosesIndependentFlagsAndOnlyRealChangesAreAudited() {
        assertEquals(new DealerOversightGrants("W", false, false, 0), service.get());
        assertEquals(new DealerOversightGrants("W", true, false, 1), save(true, false, 0));
        assertEquals(service.get(), save(true, false, 1));
        assertEquals(new DealerOversightGrants("W", false, true, 2), save(false, true, 1));
        assertEquals(409, assertThrows(BusinessException.class, () -> save(true, true, 1)).getCode());
        assertEquals(new DealerOversightGrants("W", false, false, 3), save(false, false, 2));
        assertEquals(3, jdbc.queryForObject("""
            select count(*) from office_audit_log where actor_user_id='owner' and target_id='W'
            and action='DEALER_OVERSIGHT_UPDATED' and detail like '%before=%after=%'
            """, Integer.class));
        CurrentUserContext.set("other");
        assertEquals(new DealerOversightGrants("X", false, false, 0), service.get());
        assertThrows(AccessDeniedException.class, () -> save(true, true, 0));
    }

    @Test void onlyAuthenticatedActiveDealerOwnerCanReadOrUpdateAndMissingFlagsAreRejected() {
        assertThrows(BusinessException.class, () -> save(null, true, 0));
        assertThrows(BusinessException.class, () -> save(false, null, 0));
        assertThrows(BusinessException.class, () -> save(false, false, null));
        for (String username : List.of("admin", "member", "sales", "factory")) {
            CurrentUserContext.set(username);
            assertThrows(AccessDeniedException.class, service::get);
            assertThrows(AccessDeniedException.class, () -> save(true, false, 0));
        }
        CurrentUserContext.set("owner");
        when(auth.isEnabled()).thenReturn(false);
        assertThrows(AccessDeniedException.class, service::get);
        assertThrows(AccessDeniedException.class, () -> save(true, false, 0));
        when(auth.isEnabled()).thenReturn(true);
        jdbc.update("update office_user set workspace_id='X' where user_id='owner'");
        assertThrows(AccessDeniedException.class, service::get);
        jdbc.update("update office_user set workspace_id='W', status='disabled' where user_id='owner'");
        assertThrows(AccessDeniedException.class, () -> save(true, false, 0));
        assertEquals(0, jdbc.queryForObject("select count(*) from office_dealer_oversight", Integer.class));
    }

    @Test void dedicatedDataEntryDoesNotBelongToTheDealerRosterOrControlOversight() {
        CurrentUserContext.set("admin");
        var account = tx.execute(s -> workspaces.adminCreateDataEntryUser(
            new OfficeWorkspaceService.CreateDataEntryRequest("W", "entry", "录入员", "secret1")));
        assertNotNull(account);
        assertEquals("DATA_ENTRY", account.getRole());
        assertEquals(1, jdbc.queryForObject("""
            select count(*) from office_user where user_id = ? and workspace_id = 'W'
                and role = 'DATA_ENTRY' and source = 'DATA_ENTRY' and product_entry_enabled and not is_system_admin
            """, Integer.class, account.getUserId()));
        assertThrows(BusinessException.class, () -> tx.executeWithoutResult(s ->
            workspaces.adminUpdateWorkspaceType("W", "FACTORY")));
        CurrentUserContext.set("owner");
        assertEquals(2, workspaces.myWorkspace().getUserCount());
        assertEquals(List.of("member", "owner"), workspaces.listWorkspaceUsers().stream()
            .map(row -> row.getUserId()).sorted().toList());
        assertThrows(AccessDeniedException.class, () -> tx.executeWithoutResult(s ->
            workspaces.setProductEntry(account.getUserId(), false)));
        CurrentUserContext.set("entry");
        assertThrows(AccessDeniedException.class, workspaces::listWorkspaceUsers);
        assertThrows(AccessDeniedException.class, service::get);
        assertThrows(AccessDeniedException.class, () -> save(true, true, 0));
    }

    @Test void changingToFactoryResetsBothFlagsAndInvalidatesOldForms() {
        save(true, true, 0);
        CurrentUserContext.set("admin");
        tx.executeWithoutResult(s -> workspaces.adminUpdateWorkspaceType("W", "FACTORY"));
        CurrentUserContext.set("owner");
        assertThrows(AccessDeniedException.class, service::get);
        CurrentUserContext.set("admin");
        tx.executeWithoutResult(s -> workspaces.adminUpdateWorkspaceType("W", "DEALER"));
        CurrentUserContext.set("owner");
        assertEquals(new DealerOversightGrants("W", false, false, 2), service.get());
        assertEquals(409, assertThrows(BusinessException.class, () -> save(true, false, 1)).getCode());
    }

    @Test void failureToAuditRollsBackTheGrant() {
        jdbc.execute("alter table office_audit_log add constraint reject_change check (action <> 'DEALER_OVERSIGHT_UPDATED')");
        assertThrows(DataIntegrityViolationException.class, () -> save(true, false, 0));
        assertEquals(new DealerOversightGrants("W", false, false, 0), service.get());
    }

    @Test void concurrentFirstGrantCanOnlyBeSavedOnce() throws Exception {
        var start = new CyclicBarrier(2);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var tasks = List.of(true, false).stream().map(business -> pool.submit(() -> {
                CurrentUserContext.set("owner");
                try {
                    start.await(10, TimeUnit.SECONDS);
                    save(business, !business, 0);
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
        assertEquals(1, service.get().version());
        assertEquals(1, jdbc.queryForObject("select count(*) from office_audit_log", Integer.class));
    }

    private DealerOversightGrants save(Boolean business, Boolean finance, Integer version) {
        return tx.execute(s -> service.update(new DealerOversightGrants("W", business, finance, version)));
    }
}

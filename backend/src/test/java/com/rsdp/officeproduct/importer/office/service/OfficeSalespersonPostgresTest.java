package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.mapper.OfficeUserMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectMemberMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeSalespersonMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class OfficeSalespersonPostgresTest {
    @Test void onlyExplicitAssignmentsAreVisibleAndRevocationIsScopedToTheSelectedDealer() throws Exception {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String login = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        var root = new JdbcTemplate(new DriverManagerDataSource(url, login, password));
        String schema = "sales_" + UUID.randomUUID().toString().replace("-", "");
        root.execute("create schema " + schema);
        try {
            var db = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, login, password);
            var jdbc = new JdbcTemplate(db);
            seed(db, jdbc);
            var migration = new ResourceDatabasePopulator(new ClassPathResource("db/migrations/20261210_sales_visibility.sql"));
            migration.execute(db);

            var config = new MybatisConfiguration();
            config.setMapUnderscoreToCamelCase(true);
            config.addMapper(OfficeSalespersonMapper.class);
            config.addMapper(OfficeProjectMemberMapper.class);
            config.addMapper(OfficeWorkspaceMapper.class);
            config.addMapper(OfficeUserMapper.class);
            var factory = new MybatisSqlSessionFactoryBean();
            factory.setConfiguration(config);
            factory.setDataSource(db);
            factory.afterPropertiesSet();
            var session = new SqlSessionTemplate(factory.getObject());
            var tx = new TransactionTemplate(new DataSourceTransactionManager(db));
            var grants = session.getMapper(OfficeSalespersonMapper.class);
            var members = session.getMapper(OfficeProjectMemberMapper.class);
            var workspaces = session.getMapper(OfficeWorkspaceMapper.class);
            var users = session.getMapper(OfficeUserMapper.class);
            var admin = mock(CurrentUserService.class);
            when(admin.authEnabled()).thenReturn(true);
            var audit = mock(OfficeAuditService.class);
            var dealer = mock(CurrentUserService.class);
            when(dealer.authEnabled()).thenReturn(true);
            when(dealer.currentUser()).thenReturn(users.selectById("owner"));
            var accounts = new OfficeWorkspaceService(workspaces, users, mock(OfficeDesignProjectMapper.class), dealer, audit);
            var service = new OfficeSalespersonService(admin, accounts, workspaces, users, grants, members, audit);

            assertTrue(grants.listAssignments().isEmpty(), "历史来源不是管理员授权");
            tx.executeWithoutResult(status -> service.setVisibility("legacy", "A", true));
            migration.execute(db);
            assertEquals(List.of(new OfficeSalespersonMapper.Assignment("legacy", "A")), grants.listAssignments());
            assertEquals(List.of("legacy", "new"), service.list().stream().map(OfficeSalespersonService.Salesperson::userId).sorted().toList());
            assertEquals(List.of("owner"), accounts.listWorkspaceUsers().stream().map(item -> item.getUserId()).toList());
            assertThrows(AccessDeniedException.class, () -> accounts.setProductEntry("legacy", true));
            tx.executeWithoutResult(status -> service.setVisibility("legacy", "B", true));
            tx.executeWithoutResult(status -> service.setVisibility("legacy", "B", true));
            verify(audit, times(1)).record("SALESPERSON_GRANTED", "USER", "legacy", "workspace=B");
            assertEquals(List.of("A", "B"), service.list().stream().filter(item -> "legacy".equals(item.userId()))
                .findFirst().orElseThrow().dealerWorkspaceIds());
            assertThrows(BusinessException.class, () -> tx.executeWithoutResult(status -> service.setVisibility("legacy", "B", false)));
            assertEquals(2, grants.listAssignments().size(), "原负责人必须先完成移交");

            tx.executeWithoutResult(status -> service.setVisibility("legacy", "A", false));
            verify(audit).record("SALESPERSON_REVOKED", "USER", "legacy", "workspace=A; projects=[P1, P2]");
            migration.execute(db);
            assertEquals(List.of(new OfficeSalespersonMapper.Assignment("legacy", "B")), grants.listAssignments());
            tx.executeWithoutResult(status -> service.setVisibility("legacy", "A", true));
            assertEquals(List.of("P3"), jdbc.queryForList(
                "select project_id from office_project_member where user_id = 'legacy'", String.class),
                "重新分配不能恢复已移除的协作关系");
            assertEquals(1, jdbc.queryForObject("select count(*) from office_project_member where user_id='owner'", Integer.class));
        } finally {
            root.execute("drop schema " + schema + " cascade");
        }
    }

    private void seed(DriverManagerDataSource db, JdbcTemplate jdbc) {
        new ResourceDatabasePopulator(new ClassPathResource("db/migrations/20261019_user_auth.sql")).execute(db);
        jdbc.execute("""
            alter table office_user add column workspace_id varchar(64), add column source varchar(32),
                add column product_entry_enabled boolean default false, add column is_system_admin boolean default false;
            create table office_workspace (workspace_id varchar(64) primary key, name text, workspace_type text,
                owner_user_id text, dealer_slot_no int, shared_catalog_enabled boolean, created_at timestamp, updated_at timestamp);
            create table office_design_project (project_id text primary key, workspace_id text);
            create table office_project_member (project_id text, user_id text, role text, primary key(project_id, user_id));
            insert into office_workspace(workspace_id, workspace_type, owner_user_id) values
                ('A','DEALER','owner'), ('B','DEALER','other'), ('F','FACTORY','factoryOwner');
            insert into office_user(user_id, username, password_hash, display_name, role, source, workspace_id) values
                ('legacy','legacy','!','旧账号','USER','FACTORY_SALES','A'),
                ('new','new','!','工厂成员','USER','FACTORY_SALES','F'),
                ('owner','owner','!','经销商','DEALER','DEALER_STAFF','A'),
                ('factoryOwner','factoryOwner','!','工厂主号','DEALER','FACTORY_SALES','F');
            insert into office_design_project values ('P1','A'), ('P2','A'), ('P3','B');
            insert into office_project_member values ('P1','legacy','COLLABORATOR'), ('P2','legacy','COLLABORATOR'),
                ('P1','owner','LEADER'), ('P3','legacy','LEADER');
            """);
    }
}

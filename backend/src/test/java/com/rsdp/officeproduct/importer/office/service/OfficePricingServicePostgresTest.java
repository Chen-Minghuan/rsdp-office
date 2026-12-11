package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.rsdp.officeproduct.importer.auth.AuthService;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.SchemaInitializer;
import com.rsdp.officeproduct.importer.mapper.OfficeUserMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeAuditLogMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectMemberMapper;
import com.rsdp.officeproduct.importer.office.service.OfficePricingService.ProjectPricing;
import com.rsdp.officeproduct.importer.office.service.OfficePricingService.UpdateProject;
import com.rsdp.officeproduct.importer.office.service.OfficePricingService.WorkspacePricing;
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

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class OfficePricingServicePostgresTest {
    private final String schema = "pricing_" + UUID.randomUUID().toString().replace("-", "");
    private final AuthService auth = mock(AuthService.class);
    private JdbcTemplate database;
    private JdbcTemplate jdbc;
    private TransactionTemplate tx;
    private OfficePricingService service;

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
        tx.executeWithoutResult(status -> seed());
        var config = new MybatisConfiguration();
        config.setMapUnderscoreToCamelCase(true);
        config.addMapper(OfficeProjectMemberMapper.class);
        config.addMapper(OfficeUserMapper.class);
        config.addMapper(OfficeAuditLogMapper.class);
        var factory = new MybatisSqlSessionFactoryBean();
        factory.setConfiguration(config);
        factory.setDataSource(db);
        factory.afterPropertiesSet();
        var session = new SqlSessionTemplate(factory.getObject());
        when(auth.isEnabled()).thenReturn(true);
        var current = new CurrentUserService(auth, session.getMapper(OfficeUserMapper.class));
        service = new OfficePricingService(current, jdbc, session.getMapper(OfficeProjectMemberMapper.class),
            new OfficeAuditService(session.getMapper(OfficeAuditLogMapper.class), current));
        CurrentUserContext.set("owner");
    }

    @AfterEach void cleanup() {
        CurrentUserContext.clear();
        if (database != null) database.execute("drop schema if exists " + schema + " cascade");
    }

    @Test void defaultAndExplicitValuesAreIndependentAcrossDealersAndUseFactoryPrices() {
        assertEquals(new WorkspacePricing("W", price("1.2"), 1), service.workspace());
        assertEquals(new ProjectPricing("P", price("1.2"), null, price("1.2"), 1, 1), service.project("P"));
        assertEquals(new WorkspacePricing("W", price("1.3456"), 2), region("1.3456", 1));
        assertEquals(price("1.3456"), service.project("P").effectiveCoefficient());
        CurrentUserContext.set("other");
        assertEquals(new WorkspacePricing("X", price("1.2"), 1), service.workspace());
        assertEquals(price("1.2"), service.project("Q").effectiveCoefficient());
        var rules = service.rules(List.of("P", "Q", "legacy", "plant"));
        assertEquals(Set.of("P", "Q"), rules.keySet());
        assertEquals(new BigDecimal("13.47"), rules.get("P").unitPrice(new BigDecimal("10.01")));
        assertEquals(new BigDecimal("12.01"), rules.get("Q").unitPrice(new BigDecimal("10.01")));
        assertNull(rules.get("P").unitPrice(null));
    }

    @Test void onlyActualOwnerOrReadableProjectLeaderCanManagePricing() {
        for (String actor : List.of("staff", "sales", "entry", "admin", "factory", "wrongOwner", "teamLead")) {
            CurrentUserContext.set(actor);
            denyRegion();
            denyProject("P");
        }
        CurrentUserContext.set("other");
        assertThrows(AccessDeniedException.class, () -> region("1.5", 1));
        denyProject("P");
        CurrentUserContext.set("owner");
        denyProject("Q");
        denyProject("legacy");
        assertThrows(AccessDeniedException.class, () -> service.updateProject("P", new UpdateProject("Q", price("1.5"), 1, 1)));
        CurrentUserContext.set("lead");
        denyRegion();
        denyProject("H");
        assertEquals(1, service.project("P").version());
        assertEquals(price("1.5"), project("P", "1.5", 1, 1).effectiveCoefficient());
        jdbc.update("update office_project_member set permission_flags = 0 where project_id = 'P' and user_id = 'lead'");
        denyProject("P");
        CurrentUserContext.set("owner");
        assertEquals(price("1.6"), project("P", "1.6", 2, 1).effectiveCoefficient());
        assertEquals(List.of("lead", "owner"), jdbc.queryForList("""
            select actor_user_id from office_audit_log where action = 'PROJECT_PRICING_UPDATED'
                and target_type = 'PROJECT' and target_id = 'P' order by audit_id
            """, String.class));
        when(auth.isEnabled()).thenReturn(false);
        denyRegion();
        denyProject("P");
        assertTrue(service.rules(List.of("P")).isEmpty());
    }

    @Test void explicitResetFollowsRegionAndBothVersionsProtectNewerChanges() {
        var set = project("P", "1.4", 1, 1);
        assertEquals(set, project("P", "1.4000", 2, 1));
        assertEquals(409, assertThrows(BusinessException.class, () -> project("P", "1.5", 1, 1)).getCode());
        region("1.3", 1);
        assertEquals(409, assertThrows(BusinessException.class, () -> region("1.5", 1)).getCode());
        assertEquals(409, assertThrows(BusinessException.class, () -> project("P", null, 2, 1)).getCode());
        var reset = project("P", null, 2, 2);
        assertEquals(new ProjectPricing("P", price("1.3"), null, price("1.3"), 3, 2), reset);
        assertEquals(reset, project("P", null, 3, 2));
        assertEquals(3, jdbc.queryForObject("select count(*) from office_audit_log", Integer.class));
    }

    @Test void raisingFloorClearsOnlyLowerOverridesAndLoweringItDoesNotReviveThem() {
        project("P", "1.3", 1, 1);
        project("H", "1.7", 1, 1);
        project("E", "1.5", 1, 1);
        region("1.5", 1);
        assertEquals(new ProjectPricing("P", price("1.5"), null, price("1.5"), 3, 2), service.project("P"));
        assertEquals(new ProjectPricing("H", price("1.5"), price("1.7"), price("1.7"), 2, 2), service.project("H"));
        assertEquals(price("1.5"), service.project("E").projectCoefficient());
        assertEquals(1, jdbc.queryForObject("""
            select count(*) from office_audit_log where actor_user_id = 'owner' and target_id = 'W'
              and action = 'WORKSPACE_PRICING_UPDATED' and detail like '%resetProjects=1%'
            """, Integer.class));
        region("1.1", 2);
        assertEquals(new ProjectPricing("P", price("1.1"), null, price("1.1"), 3, 3), service.project("P"));
        assertEquals(price("1.7"), service.project("H").effectiveCoefficient());
        assertEquals(price("1.5"), service.project("E").effectiveCoefficient());
    }

    @Test void rejectsOutOfRangeExtraPrecisionAndBelowFloorWithoutRounding() {
        for (String invalid : List.of("0", "-0.8", "100.0001", "1.33333")) {
            assertThrows(BusinessException.class, () -> region(invalid, 1));
            assertThrows(BusinessException.class, () -> project("P", invalid, 1, 1));
        }
        assertThrows(BusinessException.class, () -> region(null, 1));
        assertThrows(BusinessException.class, () -> project("P", "1.1999", 1, 1));
        assertEquals(0, jdbc.queryForObject("select count(*) from office_audit_log", Integer.class));
        assertEquals(price("0.0001"), region("0.0001", 1).coefficient());
        assertEquals(price("0.0001"), project("P", "0.0001", 1, 2).projectCoefficient());
        assertEquals(price("100"), project("P", "100", 2, 2).effectiveCoefficient());
        assertEquals(price("100"), region("100", 2).coefficient());
    }

    @Test void auditFailureRollsBackBothWorkspaceChangeAndProjectReset() {
        project("P", "1.3", 1, 1);
        jdbc.execute("alter table office_audit_log add constraint refuse_change check (action <> 'WORKSPACE_PRICING_UPDATED')");
        assertThrows(DataIntegrityViolationException.class, () -> region("1.6", 1));
        assertEquals(new WorkspacePricing("W", price("1.2"), 1), service.workspace());
        assertEquals(new ProjectPricing("P", price("1.2"), price("1.3"), price("1.3"), 2, 1), service.project("P"));
    }

    private void denyRegion() {
        assertThrows(AccessDeniedException.class, service::workspace);
        assertThrows(AccessDeniedException.class, () -> region("1.8", 1));
    }

    private void denyProject(String id) {
        assertThrows(AccessDeniedException.class, () -> service.project(id));
        assertThrows(AccessDeniedException.class, () -> project(id, "1.8", 1, 1));
    }

    private WorkspacePricing region(String value, int version) {
        return tx.execute(status -> service.updateWorkspace(new WorkspacePricing("W", amount(value), version)));
    }

    private ProjectPricing project(String id, String value, int version, int workspaceVersion) {
        return tx.execute(status -> service.updateProject(id, new UpdateProject(id, amount(value), version, workspaceVersion)));
    }

    private static BigDecimal amount(String value) {
        return value == null ? null : new BigDecimal(value);
    }

    private static BigDecimal price(String value) {
        return new BigDecimal(value).setScale(4);
    }

    private void seed() {
        jdbc.execute("""
            insert into office_user(user_id, username, password_hash, display_name, role, is_system_admin)
            values ('owner','owner','!','甲区主号','DEALER',false), ('other','other','!','乙区主号','DEALER',false),
                   ('factory','factory','!','工厂主号','DEALER',false), ('admin','admin','!','管理员','ADMIN',true);
            insert into office_workspace(workspace_id, name, owner_user_id, dealer_slot_no, workspace_type)
            values ('W','甲区','owner',1,'DEALER'), ('X','乙区','other',2,'DEALER'), ('F','工厂','factory',3,'FACTORY');
            update office_user u set workspace_id = w.workspace_id from office_workspace w where u.user_id = w.owner_user_id;
            insert into office_user(user_id, username, password_hash, display_name, role, workspace_id, source, product_entry_enabled)
            values ('lead','lead','!','负责人','USER','W','DEALER_STAFF',false),
                   ('staff','staff','!','协作者','USER','W','DEALER_STAFF',true),
                   ('teamLead','teamLead','!','组长','USER','W','DEALER_STAFF',false),
                   ('sales','sales','!','业务员','USER','F','FACTORY_SALES',false),
                   ('entry','entry','!','录入员','DATA_ENTRY','W','DATA_ENTRY',true),
                   ('wrongOwner','wrongOwner','!','非主号','DEALER','W','DEALER_STAFF',false);
            insert into office_design_project(project_id, workspace_id, name)
            values ('P','W','甲区项目'), ('H','W','高系数项目'), ('E','W','相同下限项目'),
                   ('Q','X','乙区项目'), ('plant','F','工厂项目'), ('legacy',null,'历史项目');
            insert into office_dealer_salesperson(workspace_id, salesperson_id) values ('W','sales');
            insert into office_dealer_team(team_id, workspace_id, name, leader_user_id) values ('T','W','设计组','teamLead');
            insert into office_dealer_team_member(team_id, workspace_id, user_id) values ('T','W','teamLead');
            insert into office_project_team(project_id, team_id, workspace_id, added_by) values ('P','T','W','owner');
            insert into office_project_member(project_id, user_id, role, permission_flags)
            values ('P','lead','LEADER',1), ('P','staff','COLLABORATOR',127),
                   ('P','sales','COLLABORATOR',1), ('P','teamLead','COLLABORATOR',1);
            """);
    }
}

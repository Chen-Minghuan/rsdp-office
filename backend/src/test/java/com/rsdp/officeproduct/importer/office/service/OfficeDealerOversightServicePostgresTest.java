package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.auth.AuthService;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.SchemaInitializer;
import com.rsdp.officeproduct.importer.mapper.OfficeUserMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeAuditLogMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectMemberMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import com.rsdp.officeproduct.importer.util.CurrentUserContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** 在独立 schema 中使用实际管理员身份、授权查询、报价快照和审计写入。 */
@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class OfficeDealerOversightServicePostgresTest {
    private final String schema = "oversight_" + UUID.randomUUID().toString().replace("-", "");
    private final ObjectMapper json = new ObjectMapper().findAndRegisterModules();
    private JdbcTemplate database;
    private JdbcTemplate jdbc;
    private TransactionTemplate tx;
    private OfficeDealerOversightService service;
    private OfficeProjectAccessService access;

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
        config.addMapper(OfficeUserMapper.class);
        config.addMapper(OfficeAuditLogMapper.class);
        config.addMapper(OfficeProjectMemberMapper.class);
        config.addMapper(OfficeDesignFloorMapper.class);
        config.addMapper(OfficeDesignProjectMapper.class);
        config.addMapper(OfficeWorkspaceMapper.class);
        var factory = new MybatisSqlSessionFactoryBean();
        factory.setConfiguration(config);
        factory.setDataSource(db);
        factory.afterPropertiesSet();
        var session = new SqlSessionTemplate(factory.getObject());
        var auth = mock(AuthService.class);
        when(auth.isEnabled()).thenReturn(true);
        var current = new CurrentUserService(auth, session.getMapper(OfficeUserMapper.class));
        service = new OfficeDealerOversightService(current, jdbc,
            new OfficeAuditService(session.getMapper(OfficeAuditLogMapper.class), current));
        access = new OfficeProjectAccessService(current, session.getMapper(OfficeProjectMemberMapper.class),
            session.getMapper(OfficeDesignFloorMapper.class), session.getMapper(OfficeDesignProjectMapper.class),
            session.getMapper(OfficeWorkspaceMapper.class));
        CurrentUserContext.set("admin");
    }

    @AfterEach void cleanup() {
        CurrentUserContext.clear();
        if (database != null) database.execute("drop schema if exists " + schema + " cascade");
    }

    @Test void overviewAndRosterCountEachRelationOnceAndKeepLeadershipIndependent() {
        JsonNode list = json.valueToTree(service.list());
        assertEquals(List.of("W", "X"), list.findValuesAsText("workspaceId").stream().sorted().toList());
        JsonNode w = find(list, "workspaceId", "W");
        assertEquals("经销商甲", w.get("ownerDisplayName").asText());
        assertEquals(3, w.get("employeeCount").asInt());
        assertEquals(2, w.get("activeEmployeeCount").asInt());
        assertEquals(2, w.get("teamCount").asInt());
        assertEquals(1, w.get("salespersonCount").asInt());
        assertEquals(3, w.get("projectCount").asInt());
        for (String field : List.of("designingCount", "deliveringCount", "completedCount")) {
            assertEquals(1, w.get(field).asInt(), field);
        }
        assertEquals(0, find(list, "workspaceId", "X").get("teamCount").asInt());

        JsonNode detail = json.valueToTree(service.detail("W"));
        assertEquals(w, detail.get("overview"));
        assertFalse(detail.get("businessEnabled").asBoolean());
        assertFalse(detail.get("financeEnabled").asBoolean());
        assertEquals(List.of("a", "b", "off"), detail.get("employees").findValuesAsText("userId").stream().sorted().toList());
        assertEquals(List.of("sales"), detail.get("salespeople").findValuesAsText("userId"));
        JsonNode team = find(detail.get("teams"), "teamId", "T");
        assertEquals("a", team.get("leaderUserId").asText());
        assertEquals(2, team.get("memberUserIds").size());
        JsonNode project = find(detail.get("projects"), "projectId", "P");
        assertEquals("b", project.get("leaderUserId").asText());
        assertEquals(2, project.get("floorCount").asInt());
        assertEquals(2, project.get("teamIds").size());
        assertEquals(3, project.get("memberCount").asInt());
        JsonNode basic = project();
        assertEquals(List.of("a", "b", "sales"), basic.get("members").findValuesAsText("userId").stream().sorted().toList());
        assertTrue(find(basic.get("members"), "userId", "sales").get("factorySales").asBoolean());
        assertFalse(basic.has("business"));
        assertFalse(basic.has("finance"));
        for (var response : List.of(list, detail, basic)) {
            assertFalse(response.toString().contains("保密"));
            assertNull(response.findValue("pricingValue"));
            assertNull(response.findValue("totalAmount"));
        }
    }

    @Test void rejectsForgedWorkspaceProjectPairsAndNonAdminSessionsEvenWithBothGrants() {
        grant(true, true);
        for (String id : List.of("F", "missing")) {
            assertThrows(BusinessException.class, () -> service.detail(id));
            assertThrows(BusinessException.class, () -> service.project(id, "R"));
        }
        for (String id : List.of("Q", "R", "legacy", "missing")) {
            assertThrows(BusinessException.class, () -> service.project("W", id));
        }
        assertThrows(BusinessException.class, () -> service.project("X", "P"));
        JsonNode other = json.valueToTree(service.project("X", "Q"));
        assertFalse(other.has("finance"));
        assertFalse(other.has("business"));
        for (String user : List.of("owner", "b", "sales", "off", "other")) {
            CurrentUserContext.set(user);
            assertThrows(AccessDeniedException.class, service::list);
            assertThrows(AccessDeniedException.class, () -> service.detail("W"));
            assertThrows(AccessDeniedException.class, () -> service.project("W", "P"));
        }
    }

    @Test void readingBothSummariesDoesNotGiveTheAdministratorOperationalAccess() {
        grant(true, true);
        var members = jdbc.queryForList("select * from office_project_member where project_id='P' order by user_id");
        JsonNode read = project();
        assertTrue(read.hasNonNull("business"));
        assertTrue(read.hasNonNull("finance"));
        assertEquals(members, jdbc.queryForList("select * from office_project_member where project_id='P' order by user_id"));
        assertTrue(access.accessibleProjectIds().isEmpty());
        assertThrows(AccessDeniedException.class, access::workspaceForProjectCreation);
        assertThrows(AccessDeniedException.class, () -> access.requireFloorAccess("L1"));
        assertThrows(AccessDeniedException.class, () -> access.requireStatusManager("P"));
        assertThrows(AccessDeniedException.class, () -> access.requireWorkspaceOwner("P"));
    }

    @Test void independentGrantsExposeOnlySummariesAndRevocationAppliesToTheNextRead() {
        grant(true, false);
        JsonNode businessOnly = project();
        assertFalse(businessOnly.has("finance"));
        JsonNode business = businessOnly.get("business");
        assertEquals("客户保密需求", business.get("customerRequirements").asText());
        var floors = business.get("floors");
        assertEquals(2, floors.size());
        assertTrue(find(floors, "name", "首层").hasNonNull("confirmedAt"));
        assertFalse(find(floors, "name", "二层").hasNonNull("confirmedAt"));
        assertFalse(businessOnly.toString().contains("保密快照"));
        assertFalse(businessOnly.toString().contains("保密图纸"));

        grant(false, true);
        JsonNode financeOnly = project();
        assertFalse(financeOnly.has("business"));
        assertFalse(financeOnly.toString().contains("保密"));
        JsonNode quote = financeOnly.at("/finance/quotation");
        assertEquals(2, quote.get("revision").asInt());
        assertEquals("COEFFICIENT", quote.get("pricingMode").asText());
        assertEquals(0, new BigDecimal("1.30").compareTo(quote.get("pricingValue").decimalValue()));
        assertEquals(0, new BigDecimal("410.50").compareTo(quote.get("totalAmount").decimalValue()));
        assertEquals(0, new BigDecimal("70.50").compareTo(quote.get("productGrossProfit").decimalValue()));
        assertNull(quote.findValue("factoryPrice"));

        grant(true, true);
        JsonNode both = project();
        assertEquals(business, both.get("business"));
        assertEquals(quote, both.at("/finance/quotation"));
        assertFalse(json.valueToTree(service.detail("W")).toString().contains("保密"));
        grant(false, false);
        JsonNode revoked = project();
        assertFalse(revoked.has("business"));
        assertFalse(revoked.has("finance"));
        var logs = jdbc.queryForList("select detail from office_audit_log where actor_user_id='admin'", String.class);
        assertTrue(logs.size() >= 3);
        assertFalse(logs.toString().contains("保密"));
        assertFalse(logs.toString().contains("410.50"));
    }

    @Test void missingCostsOrLinesDoNotInventProfitAndForeignOrSupersededQuotesStayHidden() {
        grant(false, true);
        jdbc.update("update office_quotation_line set factory_price = null where quotation_id='new' and line_no=1");
        assertFalse(project().at("/finance/quotation").hasNonNull("productGrossProfit"));
        jdbc.update("delete from office_quotation_line where quotation_id='new'");
        assertFalse(project().at("/finance/quotation").hasNonNull("productGrossProfit"));
        jdbc.update("update office_quotation set workspace_id='X' where quotation_id='new'");
        assertFalse(project().get("finance").hasNonNull("quotation"));
        jdbc.update("delete from office_quotation where quotation_id='new'");
        assertFalse(project().get("finance").hasNonNull("quotation"));
    }

    private JsonNode project() {
        return json.valueToTree(tx.execute(status -> service.project("W", "P")));
    }

    private void grant(boolean business, boolean finance) {
        jdbc.update("""
            insert into office_dealer_oversight(workspace_id, business_enabled, finance_enabled) values ('W', ?, ?)
            on conflict (workspace_id) do update set business_enabled = excluded.business_enabled,
                finance_enabled = excluded.finance_enabled, version = office_dealer_oversight.version + 1
            """, business, finance);
    }

    private static JsonNode find(JsonNode array, String key, String value) {
        for (JsonNode row : array) if (value.equals(row.path(key).asText())) return row;
        return fail("未找到 " + key + "=" + value);
    }

    private void seed() {
        jdbc.execute("""
            insert into office_user(user_id, username, password_hash, display_name, role, is_system_admin)
            values ('owner','owner','保密口令','经销商甲','DEALER',false), ('other','other','!','乙','DEALER',false),
                   ('factory','factory','!','厂','DEALER',false), ('admin','admin','!','管理员','ADMIN',true);
            insert into office_workspace(workspace_id, name, owner_user_id, dealer_slot_no, workspace_type)
            values ('W','甲区','owner',1,'DEALER'), ('X','乙区','other',2,'DEALER'), ('F','工厂','factory',3,'FACTORY');
            update office_user u set workspace_id = w.workspace_id from office_workspace w where u.user_id = w.owner_user_id;
            insert into office_user(user_id, username, password_hash, display_name, role, workspace_id, source)
            select id, id, '保密口令', id, 'USER', workspace, source from (values
                ('a','W','DEALER_STAFF'), ('b','W',null), ('off','W','DEALER_STAFF'), ('out','X','DEALER_STAFF'),
                ('sales',null,'FACTORY_SALES'), ('unassigned','W','FACTORY_SALES')
            ) as staff(id, workspace, source);
            update office_user set status='disabled' where user_id='off';
            insert into office_dealer_salesperson(workspace_id,salesperson_id) values ('W','sales'), ('X','unassigned');
            insert into office_dealer_team(team_id,workspace_id,name,leader_user_id)
            values ('T','W','一组','a'), ('U','W','二组','a');
            insert into office_dealer_team_member(team_id,workspace_id,user_id)
            values ('T','W','a'), ('T','W','b'), ('U','W','a');
            insert into office_design_project(project_id,workspace_id,name,status,customer_requirements)
            values ('P','W','项目甲','DESIGNING','客户保密需求'), ('D','W','交付中','DELIVERING',''),
                ('C','W','已完成','COMPLETED',''), ('Q','X','项目乙','DESIGNING','乙区保密需求'),
                ('R','F','工厂项目','DESIGNING',''), ('legacy',null,'历史项目','DESIGNING','');
            insert into office_project_team(project_id,team_id,workspace_id,added_by)
            values ('P','T','W','owner'), ('P','U','W','owner');
            insert into office_project_member(project_id,user_id,role,permission_flags)
            values ('P','b','LEADER',3), ('P','a','COLLABORATOR',1), ('P','sales','COLLABORATOR',1),
                   ('P','out','COLLABORATOR',1), ('P','unassigned','COLLABORATOR',1);
            insert into office_design_floor(floor_id,project_id,name,sort_order,reference_images)
            values ('L1','P','首层',1,'["保密图纸"]'), ('L2','P','二层',2,null);
            insert into office_proposal_confirmation(confirmation_id,floor_id,canvas_revision,fingerprint,snapshot_json,confirmed_at,retired)
            values ('A','L1',1,'a','{"secret":"保密快照"}',now(),false), ('B','L2',2,'b','{}',now(),true);
            insert into office_quotation(quotation_id,project_id,project_name,workspace_id,revision,status,pricing_mode,pricing_value,total_amount,fees_json)
            values ('old','P','旧报价','W',1,'SUPERSEDED','COEFFICIENT',1.1,500,'[]'),
                   ('new','P','现报价','W',2,'CONFIRMED','COEFFICIENT',1.3,410.50,'[{"name":"保密费用","amount":40}]');
            insert into office_quotation_line(quotation_id,line_no,product_id,product_name,qty,factory_price,unit_price)
            values ('new',1,'sku1','保密商品',2,100,130.25), ('new',2,'sku2','保密商品',1,100,110)
            """);
    }
}

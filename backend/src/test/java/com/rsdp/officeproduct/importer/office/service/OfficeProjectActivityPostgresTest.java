package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.rsdp.officeproduct.importer.auth.AuthService;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.config.SchemaInitializer;
import com.rsdp.officeproduct.importer.mapper.OfficeUserMapper;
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
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static com.rsdp.officeproduct.importer.office.service.OfficeProjectActivityService.Type.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class OfficeProjectActivityPostgresTest {
    private final String schema = "project_activity_" + UUID.randomUUID().toString().replace("-", "");
    private JdbcTemplate database;
    private JdbcTemplate jdbc;
    private DriverManagerDataSource dataSource;
    private OfficeProjectActivityService activity;
    private CurrentUserService users;

    @BeforeEach
    void setup() throws Exception {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String login = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        database = new JdbcTemplate(new DriverManagerDataSource(url, login, password));
        database.execute("CREATE SCHEMA " + schema);
        dataSource = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, login, password);
        new SchemaInitializer(dataSource).init();
        jdbc = new JdbcTemplate(dataSource);
        jdbc.execute("""
            INSERT INTO office_user(user_id, username, password_hash, display_name, role, is_system_admin)
            VALUES ('owner','owner','!','甲区主号','DEALER',false), ('other','other','!','乙区主号','DEALER',false),
                   ('sales','sales','!','业务员','USER',false), ('admin','admin','!','系统管理员','ADMIN',true),
                   ('member','member','!','经销商员工','USER',false);
            INSERT INTO office_workspace(workspace_id,name,owner_user_id,dealer_slot_no) VALUES ('W','甲区','owner',1),('X','乙区','other',2);
            INSERT INTO office_user(user_id,username,password_hash,display_name,role,workspace_id,source,product_entry_enabled)
            VALUES ('entry','entry','!','录入员','DATA_ENTRY','W','DATA_ENTRY',true);
            UPDATE office_user SET workspace_id='W', source='DEALER_STAFF' WHERE user_id='member';
            UPDATE office_user SET source='FACTORY_SALES' WHERE user_id='sales';
            INSERT INTO office_design_project(project_id,name,workspace_id) VALUES ('P','甲区项目','W'),('Q','乙区项目','X');
            INSERT INTO office_design_floor(floor_id,project_id,name) VALUES ('F','P','首层');
            INSERT INTO office_project_member(project_id,user_id,role,permission_flags)
            VALUES ('P','member','LEADER',5),('P','sales','COLLABORATOR',1);
            INSERT INTO office_dealer_salesperson(workspace_id,salesperson_id) VALUES ('W','sales');
            """);

        var config = new MybatisConfiguration();
        config.setMapUnderscoreToCamelCase(true);
        config.addMapper(OfficeUserMapper.class);
        config.addMapper(OfficeDesignProjectMapper.class);
        config.addMapper(OfficeDesignFloorMapper.class);
        config.addMapper(OfficeProjectMemberMapper.class);
        config.addMapper(OfficeWorkspaceMapper.class);
        var factory = new MybatisSqlSessionFactoryBean();
        factory.setDataSource(dataSource);
        factory.setConfiguration(config);
        factory.afterPropertiesSet();
        var session = new SqlSessionTemplate(factory.getObject());
        var auth = mock(AuthService.class);
        when(auth.isEnabled()).thenReturn(true);
        users = new CurrentUserService(auth, session.getMapper(OfficeUserMapper.class));
        var access = new OfficeProjectAccessService(users, session.getMapper(OfficeProjectMemberMapper.class),
            session.getMapper(OfficeDesignFloorMapper.class), session.getMapper(OfficeDesignProjectMapper.class),
            session.getMapper(OfficeWorkspaceMapper.class));
        activity = new OfficeProjectActivityService(new NamedParameterJdbcTemplate(jdbc), access, users);
    }

    @AfterEach
    void cleanup() {
        CurrentUserContext.clear();
        if (database != null) database.execute("DROP SCHEMA " + schema + " CASCADE");
    }

    @Test
    void scopesEveryPageToCurrentProjectAndBusinessOnlyOversight() {
        as("owner");
        assertThrows(AccessDeniedException.class, () -> all("W"));
        var writer = new OfficeProjectActivityWriter(jdbc);
        writer.created("P", users.currentUser());
        writer.created("Q", null);
        writer.membersChanged("P", users.currentUser(), Set.of("member"), Set.of("member", "sales"), false);
        jdbc.execute("""
            INSERT INTO office_quotation(quotation_id,project_id,project_name,workspace_id,revision,pricing_mode,pricing_value,total_amount,created_by)
            VALUES ('quote','P','甲区项目','W',1,'markup',9.9,123456.78,'owner');
            INSERT INTO office_proposal_confirmation(confirmation_id,floor_id,canvas_revision,fingerprint,snapshot_json,confirmed_by,confirmed_at)
            VALUES ('confirmed','F',1,'fingerprint','{}','member',now());
            UPDATE office_proposal_confirmation SET retired=true WHERE confirmation_id='confirmed';
            INSERT INTO office_audit_log(actor_user_id,action,target_type,target_id,detail)
            VALUES ('member','PROJECT_STATUS_CHANGED','PROJECT','P','status=COMPLETED');
            """);
        jdbc.execute("UPDATE office_project_activity SET occurred_at = now() - interval '60 days' WHERE event_type = 'PROJECT_CREATED'");
        jdbc.execute("UPDATE office_project_activity SET occurred_at = date_trunc('second', now()) WHERE event_type <> 'PROJECT_CREATED'");

        var page = activity.list(null, null, null, null, null, false, null, 2);
        assertEquals(List.of(STATUS_CHANGED, PROPOSAL_INVALIDATED), types(page));
        var next = activity.list(null, null, null, null, null, false, page.nextCursor(), 4);
        assertEquals(List.of(PROPOSAL_CONFIRMED, QUOTATION_CONFIRMED, MEMBERS_ADDED), types(next));
        assertNull(next.nextCursor());
        assertEquals("1", next.items().get(1).detail());
        assertEquals(List.of(PROJECT_CREATED), types(activity.list(null, "P", null,
            null, LocalDate.now(ZoneId.of("Asia/Shanghai")).minusDays(31), false, null, 20)));
        assertThrows(AccessDeniedException.class, () -> activity.list(null, "Q", null, null, null, true, null, 20));

        as("member");
        assertTrue(types(all(null)).contains(QUOTATION_CONFIRMED));
        jdbc.execute("UPDATE office_project_member SET permission_flags=1 WHERE user_id='member'");
        assertFalse(types(all(null)).contains(QUOTATION_CONFIRMED));
        jdbc.execute("DELETE FROM office_project_member WHERE user_id='member'");
        assertTrue(all(null).items().isEmpty());
        assertThrows(AccessDeniedException.class, () -> activity.list(null, "P", null, null, null, true, page.nextCursor(), 20));

        as("sales");
        assertEquals(List.of(STATUS_CHANGED, PROPOSAL_INVALIDATED, PROPOSAL_CONFIRMED, PROJECT_CREATED), types(all(null)));
        jdbc.execute("DELETE FROM office_dealer_salesperson WHERE salesperson_id='sales'");
        assertTrue(all(null).items().isEmpty());

        as("entry");
        assertThrows(AccessDeniedException.class, () -> all(null));
        as("admin");
        assertThrows(AccessDeniedException.class, () -> all(null));
        var expected = List.of(STATUS_CHANGED, PROPOSAL_INVALIDATED, PROPOSAL_CONFIRMED, MEMBERS_ADDED, PROJECT_CREATED);
        assertEquals(expected, types(all("W")));
        jdbc.execute("INSERT INTO office_dealer_oversight(workspace_id,business_enabled,finance_enabled) VALUES ('W',false,true)");
        assertEquals(expected, types(all("W")));
        assertTrue(activity.list("W", "P", QUOTATION_CONFIRMED, null, null, true, null, 20).items().isEmpty());
        assertTrue(activity.list("W", "Q", null, null, null, true, null, 20).items().isEmpty());
        var first = activity.list("W", "P", null, null, null, true, null, 3);
        assertEquals(expected.subList(3, 5), types(activity.list("W", "P", null, null, null, true, first.nextCursor(), 3)));
        assertEquals(List.of(PROJECT_CREATED), types(all("X")));
    }

    @Test
    void milestonesAreDurableAndRecognitionRetriesAreDeduplicated() {
        as("owner");
        var writer = new OfficeProjectActivityWriter(jdbc);
        writer.created("P", users.currentUser());
        writer.membersChanged("P", users.currentUser(), Set.of("member"), Set.of("member"), false);
        jdbc.execute("""
            INSERT INTO floor_plan_analysis(analysis_id,project_id,input_mode) VALUES ('A','F','image');
            INSERT INTO floor_plan_scene_revision(analysis_id,analysis_revision,revision_trigger,revision_status,parse_status,created_by)
            VALUES ('A',1,'INITIAL_PARSE','PROCESSING','SUCCESS','member'),
                   ('A',2,'MANUAL_EDIT','PROCESSING','SUCCESS','member'),
                   ('A',3,'INITIAL_PARSE','PROCESSING','FAILED','member');
            UPDATE floor_plan_scene_revision SET ready_at=now(), revision_status='READY';
            UPDATE floor_plan_scene_revision SET ready_at=now() WHERE analysis_revision=1;
            """);
        assertEquals(List.of(RECOGNITION_COMPLETED, PROJECT_CREATED), types(all(null)));
        assertEquals("首层", all(null).items().getFirst().floorName());

        new SchemaInitializer(dataSource).init();
        assertEquals(List.of(RECOGNITION_COMPLETED, PROJECT_CREATED), types(all(null)));
        jdbc.execute("DELETE FROM floor_plan_scene_revision; DELETE FROM floor_plan_analysis; DELETE FROM office_design_floor WHERE floor_id='F'");
        assertEquals(List.of(RECOGNITION_COMPLETED, PROJECT_CREATED), types(all(null)));
        assertEquals("首层", all(null).items().getFirst().floorName());
        jdbc.execute("DELETE FROM office_design_project WHERE project_id='P'");
        assertEquals(0L, jdbc.queryForObject("SELECT count(*) FROM office_project_activity WHERE project_id='P'", Long.class));
    }

    private OfficeProjectActivityService.Page all(String workspace) {
        return activity.list(workspace, null, null, null, null, true, null, 20);
    }

    private List<OfficeProjectActivityService.Type> types(OfficeProjectActivityService.Page page) {
        return page.items().stream().map(OfficeProjectActivityService.Item::type).toList();
    }

    private void as(String username) {
        CurrentUserContext.set(username);
    }
}

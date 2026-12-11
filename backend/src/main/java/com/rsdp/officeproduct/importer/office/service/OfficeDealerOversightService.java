package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.OfficeDealerOversightDto.*;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.util.List;

/** 系统管理员跨区只读监管。不切换当前工作区，也不向项目业务接口授予任何权限。 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
public class OfficeDealerOversightService {
    private final CurrentUserService currentUser;
    private final JdbcTemplate jdbc;
    private final OfficeAuditService audit;

    private static final String EMPLOYEE = """
        u.role = 'USER' and not u.is_system_admin and (u.source is null or u.source = 'DEALER_STAFF')
        """;
    private static final String SALESPERSON = """
        u.role = 'USER' and not u.is_system_admin and u.source = 'FACTORY_SALES'
        """;

    // 每个经销区按各自的主键分别聚合，避免小组、项目与业务员之间的多对多关联导致重复计数。
    private static final String OVERVIEW = """
        select w.workspace_id, w.name, owner.display_name, owner.username, owner.status,
               e.employee_count, e.active_count, p.project_count, p.designing, p.delivering, p.completed,
               (select count(*) from office_dealer_team t where t.workspace_id = w.workspace_id) team_count,
               (select count(*) from office_dealer_salesperson s join office_user u on u.user_id = s.salesperson_id
                where s.workspace_id = w.workspace_id and %s) sales_count
        from office_workspace w join office_user owner on owner.user_id = w.owner_user_id
        cross join lateral (
            select count(*) employee_count, count(*) filter (where u.status = 'active') active_count
            from office_user u where u.workspace_id = w.workspace_id and %s
        ) e
        cross join lateral (
            select count(*) project_count, count(*) filter (where status = 'DESIGNING') designing,
                   count(*) filter (where status = 'DELIVERING') delivering,
                   count(*) filter (where status = 'COMPLETED') completed
            from office_design_project where workspace_id = w.workspace_id
        ) p
        where w.workspace_type = 'DEALER'
        """.formatted(SALESPERSON, EMPLOYEE);

    // 监管展示项目实际登记的名单。排除历史遗留的跨区员工及已不在该经销区分配范围内的业务员。
    private static final String MEMBERS = """
        select p.project_id, m.role, u.user_id, u.display_name, u.source = 'FACTORY_SALES' factory_sales
        from office_design_project p
        join office_project_member m on m.project_id = p.project_id
        join office_user u on u.user_id = m.user_id
        where p.workspace_id = ? and (
            (u.workspace_id = p.workspace_id and (%s or (u.role = 'DEALER' and not u.is_system_admin)))
            or (%s and m.role = 'COLLABORATOR' and exists (
                select 1 from office_dealer_salesperson s
                where s.workspace_id = p.workspace_id and s.salesperson_id = u.user_id
            ))
        )
        """.formatted(EMPLOYEE, SALESPERSON);

    public List<Overview> list() {
        requireAdmin();
        return jdbc.query(OVERVIEW + " order by w.created_at, w.workspace_id", this::overview);
    }

    public Detail detail(String workspaceId) {
        requireAdmin();
        Overview overview = jdbc.query(OVERVIEW + " and w.workspace_id = ?", this::overview, workspaceId)
            .stream().findFirst().orElseThrow(() -> new BusinessException(404, "经销区不存在"));
        Scope scope = jdbc.query("""
            select business_enabled, finance_enabled from office_dealer_oversight where workspace_id = ?
            """, this::scope, workspaceId).stream().findFirst().orElse(Scope.BASIC);
        List<Person> employees = jdbc.query("""
            select u.user_id, u.username, u.display_name, u.status
            from office_user u where u.workspace_id = ? and %s order by u.username
            """.formatted(EMPLOYEE), this::person, workspaceId);
        List<Person> salespeople = jdbc.query("""
            select u.user_id, u.username, u.display_name, u.status
            from office_dealer_salesperson s join office_user u on u.user_id = s.salesperson_id
            where s.workspace_id = ? and %s order by u.username
            """.formatted(SALESPERSON), this::person, workspaceId);
        List<Team> teams = jdbc.query("""
            select t.team_id, t.name, t.leader_user_id,
                   array(select m.user_id from office_dealer_team_member m
                         where m.team_id = t.team_id and m.workspace_id = t.workspace_id
                         order by m.user_id) member_ids
            from office_dealer_team t where t.workspace_id = ? order by t.name, t.team_id
            """, (rs, n) -> new Team(rs.getString("team_id"), rs.getString("name"),
                rs.getString("leader_user_id"), ids(rs, "member_ids")), workspaceId);
        return new Detail(overview, employees, teams, salespeople, projects(workspaceId), scope.business(), scope.finance());
    }

    /** 仅为敏感访问写审计。授权与对应数据在同一事务快照中读取，每次展开都重新校验。 */
    @Transactional(isolation = Isolation.REPEATABLE_READ)
    public ProjectDetail project(String workspaceId, String projectId) {
        requireAdmin();
        Scope scope = jdbc.query("""
            select g.business_enabled, g.finance_enabled
            from office_workspace w join office_design_project p on p.workspace_id = w.workspace_id
            left join office_dealer_oversight g on g.workspace_id = w.workspace_id
            where w.workspace_type = 'DEALER' and w.workspace_id = ? and p.project_id = ?
            """, this::scope, workspaceId, projectId).stream().findFirst()
            .orElseThrow(() -> new BusinessException(404, "经销区项目不存在"));
        List<Member> members = jdbc.query(MEMBERS + " and p.project_id = ? order by m.role desc, u.username",
            (rs, n) -> new Member(rs.getString("user_id"), rs.getString("display_name"),
                rs.getString("role"), rs.getBoolean("factory_sales")), workspaceId, projectId);
        Business business = scope.business() ? business(workspaceId, projectId) : null;
        Finance finance = scope.finance() ? finance(workspaceId, projectId) : null;
        if (scope.business() || scope.finance()) {
            audit.record("DEALER_OVERSIGHT_VIEWED", "PROJECT", projectId,
                "workspace=" + workspaceId + ", business=" + scope.business() + ", finance=" + scope.finance());
        }
        return new ProjectDetail(projectId, members, business, finance);
    }

    private List<Project> projects(String workspaceId) {
        return jdbc.query("""
            with members as (%s)
            select p.project_id, p.name, p.status, p.updated_at, m.leader_id, m.leader_name,
                   coalesce(m.member_count, 0) member_count,
                   array(select pt.team_id from office_project_team pt
                         where pt.workspace_id = p.workspace_id and pt.project_id = p.project_id
                         order by pt.team_id) team_ids,
                   (select count(*) from office_design_floor f where f.project_id = p.project_id) floor_count
            from office_design_project p
            left join (
                select project_id, max(user_id) filter (where role = 'LEADER') leader_id,
                       max(display_name) filter (where role = 'LEADER') leader_name, count(*) member_count
                from members group by project_id
            ) m on m.project_id = p.project_id
            where p.workspace_id = ? order by p.updated_at desc, p.project_id
            """.formatted(MEMBERS), (rs, n) -> new Project(rs.getString("project_id"), rs.getString("name"),
                rs.getString("status"), rs.getObject("updated_at", LocalDateTime.class), rs.getString("leader_id"),
                rs.getString("leader_name"), rs.getInt("member_count"), ids(rs, "team_ids"), rs.getInt("floor_count")),
            workspaceId, workspaceId);
    }

    private Business business(String workspaceId, String projectId) {
        String requirements = jdbc.queryForObject("""
            select customer_requirements from office_design_project where workspace_id = ? and project_id = ?
            """, String.class, workspaceId, projectId);
        List<Floor> floors = jdbc.query("""
            select f.name, (select max(c.confirmed_at) from office_proposal_confirmation c
                            where c.floor_id = f.floor_id and not c.retired) confirmed_at
            from office_design_floor f where f.project_id = ? order by f.sort_order, f.created_at, f.floor_id
            """, (rs, n) -> new Floor(rs.getString("name"), rs.getObject("confirmed_at", LocalDateTime.class)), projectId);
        return new Business(requirements, floors);
    }

    private Finance finance(String workspaceId, String projectId) {
        // 只统计确认时保存的商品价差，不混入费用，不以当前目录价格补算旧报价。
        Quotation quotation = jdbc.query("""
            select q.revision, q.created_at, q.total_amount, q.pricing_mode, q.pricing_value,
                   (select case when bool_and(l.unit_price is not null and l.factory_price is not null)
                                then sum((l.unit_price - l.factory_price) * l.qty) end
                    from office_quotation_line l where l.quotation_id = q.quotation_id) gross_profit
            from office_quotation q
            where q.workspace_id = ? and q.project_id = ? and q.status = 'CONFIRMED'
            """, (rs, n) -> new Quotation(rs.getInt("revision"), rs.getObject("created_at", LocalDateTime.class),
                rs.getBigDecimal("total_amount"), rs.getString("pricing_mode"), rs.getBigDecimal("pricing_value"),
                rs.getBigDecimal("gross_profit")), workspaceId, projectId).stream().findFirst().orElse(null);
        return new Finance(quotation);
    }

    private void requireAdmin() {
        if (!currentUser.authEnabled()) throw new AccessDeniedException("经销区监管需要登录系统管理员账号");
        currentUser.requireAdmin();
    }

    private Overview overview(ResultSet rs, int row) throws SQLException {
        return new Overview(rs.getString("workspace_id"), rs.getString("name"), rs.getString("display_name"),
            rs.getString("username"), rs.getString("status"), rs.getInt("employee_count"), rs.getInt("active_count"),
            rs.getInt("team_count"), rs.getInt("sales_count"), rs.getInt("project_count"), rs.getInt("designing"),
            rs.getInt("delivering"), rs.getInt("completed"));
    }

    private Person person(ResultSet rs, int row) throws SQLException {
        return new Person(rs.getString("user_id"), rs.getString("username"), rs.getString("display_name"),
            rs.getString("status"));
    }

    private Scope scope(ResultSet rs, int row) throws SQLException {
        // 未建立授权记录时 LEFT JOIN 的两个 NULL 均按 false 处理。
        return new Scope(rs.getBoolean("business_enabled"), rs.getBoolean("finance_enabled"));
    }

    private List<String> ids(ResultSet rs, String column) throws SQLException {
        return List.of((String[]) rs.getArray(column).getArray());
    }

    private record Scope(boolean business, boolean finance) {
        static final Scope BASIC = new Scope(false, false);
    }
}

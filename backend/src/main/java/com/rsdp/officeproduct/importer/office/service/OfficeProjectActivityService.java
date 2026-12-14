package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class OfficeProjectActivityService {
    private static final ZoneId OFFICE_ZONE = ZoneId.of("Asia/Shanghai");

    public enum Type {
        PROJECT_CREATED, STATUS_CHANGED, MEMBERS_ADDED, MEMBERS_REMOVED, LEADER_CHANGED,
        RECOGNITION_COMPLETED, PROPOSAL_CONFIRMED, PROPOSAL_INVALIDATED, QUOTATION_CONFIRMED
    }

    // 监管只开放明确列出的业务动态，报价事件及后续新增类型不会自动进入监管时间线。
    private static final Set<Type> OVERSIGHT = EnumSet.of(Type.PROJECT_CREATED, Type.STATUS_CHANGED,
        Type.MEMBERS_ADDED, Type.MEMBERS_REMOVED, Type.LEADER_CHANGED, Type.RECOGNITION_COMPLETED,
        Type.PROPOSAL_CONFIRMED, Type.PROPOSAL_INVALIDATED);
    private static final Set<Type> FACTORY = EnumSet.of(Type.PROJECT_CREATED, Type.STATUS_CHANGED,
        Type.RECOGNITION_COMPLETED, Type.PROPOSAL_CONFIRMED, Type.PROPOSAL_INVALIDATED);

    private final NamedParameterJdbcTemplate jdbc;
    private final OfficeProjectAccessService access;
    private final CurrentUserService currentUser;

    public record Item(long id, String projectId, String projectName, Type type, String actorName,
                       String floorId, String floorName, String detail, Instant occurredAt) {}
    public record Page(List<Item> items, String nextCursor) {}
    private record Cursor(Instant at, long id) {}

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Page list(String workspaceId, String projectId, Type type, LocalDate from, LocalDate to,
                     boolean allDates, String before, int limit) {
        if (limit < 1 || limit > 50) throw new BusinessException("每页条数必须在 1 到 50 之间");
        if (from != null && to != null && from.isAfter(to)) throw new BusinessException("起始日期不能晚于结束日期");
        var cursor = parseCursor(before);
        var params = new MapSqlParameterSource("rowLimit", limit + 1);
        var sql = new StringBuilder("""
            SELECT a.activity_id, p.project_id, p.name, a.event_type, a.actor_name, a.floor_id,
                   a.floor_name, a.detail, a.occurred_at
            FROM office_project_activity a
            JOIN office_design_project p ON p.project_id = a.project_id
            WHERE true
            """);

        if (workspaceId != null) {
            requireDealerOversight(workspaceId);
            sql.append(" AND p.workspace_id = :workspace AND a.event_type IN (:visibleTypes)");
            params.addValue("workspace", workspaceId).addValue("visibleTypes", OVERSIGHT.stream().map(Type::name).toList());
        } else if (access.enforcementEnabled()) {
            OfficeUser user = currentUser.currentUser();
            if (user == null || OfficeUser.ROLE_DATA_ENTRY.equals(user.getRole())
                    || Boolean.TRUE.equals(user.getIsSystemAdmin())) {
                throw new AccessDeniedException("请选择有权查看的项目或经销区");
            }
            Set<String> projectIds = access.accessibleProjectIds();
            if (projectId != null && !projectIds.contains(projectId)) throw new AccessDeniedException("无权访问该项目");
            if (projectIds.isEmpty()) return new Page(List.of(), null);
            sql.append(" AND a.project_id IN (:projectIds)");
            params.addValue("projectIds", projectId == null ? projectIds : Set.of(projectId));
            if (OfficeProjectAccessService.isFactorySales(user)) {
                sql.append(" AND a.event_type IN (:visibleTypes)");
                params.addValue("visibleTypes", FACTORY.stream().map(Type::name).toList());
            } else {
                sql.append("""
                     AND (a.event_type <> 'QUOTATION_CONFIRMED'
                       OR EXISTS (SELECT 1 FROM office_workspace w WHERE w.workspace_id = p.workspace_id
                                  AND w.owner_user_id = :viewer)
                       OR EXISTS (SELECT 1 FROM office_project_member m WHERE m.project_id = p.project_id
                                  AND m.user_id = :viewer AND (m.permission_flags & :quoteFlags) = :quoteFlags))
                    """);
                params.addValue("viewer", user.getUserId());
                params.addValue("quoteFlags", OfficeProjectPermission.encode(List.of(
                    OfficeProjectPermission.READ, OfficeProjectPermission.QUOTE_READ)));
            }
        }

        if (projectId != null) {
            sql.append(" AND a.project_id = :project");
            params.addValue("project", projectId);
        }
        if (type != null) {
            sql.append(" AND a.event_type = :type");
            params.addValue("type", type.name());
        }
        if (!allDates && from == null && to == null) {
            LocalDate today = LocalDate.now(OFFICE_ZONE);
            from = today.minusDays(29);
            to = today;
        }
        if (from != null) {
            sql.append(" AND a.occurred_at >= :from");
            params.addValue("from", from.atStartOfDay(OFFICE_ZONE).toOffsetDateTime());
        }
        if (to != null) {
            sql.append(" AND a.occurred_at < :to");
            params.addValue("to", to.plusDays(1).atStartOfDay(OFFICE_ZONE).toOffsetDateTime());
        }
        if (cursor != null) {
            sql.append(" AND (a.occurred_at, a.activity_id) < (:beforeTime, :beforeId)");
            params.addValue("beforeTime", cursor.at().atOffset(ZoneOffset.UTC)).addValue("beforeId", cursor.id());
        }
        sql.append(" ORDER BY a.occurred_at DESC, a.activity_id DESC LIMIT :rowLimit");

        List<Item> rows = jdbc.query(sql.toString(), params, (rs, row) -> new Item(
            rs.getLong("activity_id"), rs.getString("project_id"), rs.getString("name"),
            Type.valueOf(rs.getString("event_type")), rs.getString("actor_name"), rs.getString("floor_id"),
            rs.getString("floor_name"), rs.getString("detail"), rs.getObject("occurred_at", OffsetDateTime.class).toInstant()));
        if (rows.size() <= limit) return new Page(rows, null);
        List<Item> items = new ArrayList<>(rows.subList(0, limit));
        Item tail = items.getLast();
        String next = tail.occurredAt() + "|" + tail.id();
        return new Page(items, Base64.getUrlEncoder().withoutPadding().encodeToString(next.getBytes(StandardCharsets.UTF_8)));
    }

    private void requireDealerOversight(String workspaceId) {
        if (!currentUser.authEnabled()) throw new AccessDeniedException("经销区监管需要登录系统管理员账号");
        currentUser.requireAdmin();
        Boolean dealer = jdbc.queryForObject("""
            SELECT EXISTS (SELECT 1 FROM office_workspace WHERE workspace_type = 'DEALER' AND workspace_id = :workspace)
            """, new MapSqlParameterSource("workspace", workspaceId), Boolean.class);
        if (!Boolean.TRUE.equals(dealer)) throw new BusinessException(404, "经销区不存在");
    }

    private Cursor parseCursor(String value) {
        if (value == null) return null;
        try {
            String decoded = new String(Base64.getUrlDecoder().decode(value), StandardCharsets.UTF_8);
            String[] parts = decoded.split("\\|", -1);
            if (parts.length != 2) throw new BusinessException("动态分页参数无效");
            long id = Long.parseLong(parts[1]);
            if (id < 1) throw new BusinessException("动态分页参数无效");
            return new Cursor(Instant.parse(parts[0]), id);
        } catch (DateTimeParseException | IllegalArgumentException ignored) {
            throw new BusinessException("动态分页参数无效");
        }
    }
}

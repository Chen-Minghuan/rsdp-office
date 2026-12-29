package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectMemberMapper;
import com.rsdp.officeproduct.importer.office.product.LocalProductVisibility;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Collection;
import java.util.HashSet;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/** 系数归属于经销区和项目。只在设置接口返回系数，选品和预算只返回已计算的金额。 */
@Service
@RequiredArgsConstructor
public class OfficePricingService {
    private final CurrentUserService current;
    private final JdbcTemplate jdbc;
    private final OfficeProjectMemberMapper members;
    private final OfficeAuditService audit;
    private final ApplicationEventPublisher events;

    // 按项目归属和负责人判断，与当前查看报价、预算或选品的人无关。
    private static final String OWNER_LEADS = """
        exists (select 1 from office_project_member lead
                where lead.project_id = p.project_id and lead.role = 'LEADER'
                  and lead.user_id = w.owner_user_id)
        """;

    /** pricingMode 只存于工作区。MARGIN 的数值是小数，例 20% 存为 0.2000。 */
    public record WorkspacePricing(String workspaceId, BigDecimal coefficient, Integer version, String pricingMode) {}
    public record ProjectPricing(String projectId, BigDecimal workspaceCoefficient, BigDecimal projectCoefficient,
                                 BigDecimal effectiveCoefficient, int version, int workspaceVersion, String pricingMode) {}
    public record UpdateProject(String projectId, @JsonProperty(required = true) BigDecimal projectCoefficient,
                                Integer version, Integer workspaceVersion, String pricingMode) {}

    record Rule(String projectId, String workspaceId, BigDecimal coefficient, QuotationPricing.Mode mode) {
        BigDecimal unitPrice(BigDecimal factoryPrice) {
            return QuotationPricing.projectUnitPrice(factoryPrice, coefficient, mode);
        }
    }

    @Transactional(readOnly = true)
    public WorkspacePricing workspace() {
        return ownedWorkspace(false);
    }

    @Transactional
    public WorkspacePricing updateWorkspace(WorkspacePricing input) {
        WorkspacePricing before = ownedWorkspace(true);
        if (input == null || !before.workspaceId().equals(input.workspaceId())) throw denied();
        if (!before.version().equals(input.version())) throw stale();
        String mode = input.pricingMode();
        if (!"COEFFICIENT".equals(mode) && !"MARGIN".equals(mode)) {
            throw new BusinessException("请选择乘法或除法计价");
        }
        BigDecimal value = validate(input.coefficient(), mode);
        boolean modeChanged = !mode.equals(before.pricingMode());
        if (!modeChanged && before.coefficient().compareTo(value) == 0) return before;
        jdbc.update("""
            update office_workspace set pricing_mode = ?, pricing_coefficient = ?, pricing_version = pricing_version + 1,
                updated_at = now() where workspace_id = ?
            """, mode, value, before.workspaceId());
        // 同一方式调价只改本区下限，读取时取两者较大值。倍数与毛利率不能跨方式沿用。
        int reset = modeChanged ? jdbc.update("""
            update office_design_project set pricing_coefficient = null, pricing_version = pricing_version + 1,
                updated_at = now() where workspace_id = ? and pricing_coefficient is not null
            """, before.workspaceId()) : 0;
        audit.record("WORKSPACE_PRICING_UPDATED", "WORKSPACE", before.workspaceId(),
            "before=" + before.pricingMode() + ":" + before.coefficient() + ", after=" + mode + ":" + value
                + ", resetProjects=" + reset);
        events.publishEvent(OfficePriceStream.Change.workspace(before.workspaceId()));
        return new WorkspacePricing(before.workspaceId(), value, before.version() + 1, mode);
    }

    @Transactional(readOnly = true)
    public ProjectPricing project(String projectId) {
        return authorizedProject(projectId, false);
    }

    @Transactional
    public ProjectPricing updateProject(String projectId, UpdateProject input) {
        if (input == null || !projectId.equals(input.projectId())) throw denied();
        ProjectPricing before = authorizedProject(projectId, true);
        if (!Integer.valueOf(before.version()).equals(input.version())
                || !Integer.valueOf(before.workspaceVersion()).equals(input.workspaceVersion())) throw stale();
        String mode = before.pricingMode();
        if (mode == null) throw new BusinessException("请先由经销商主号设置经销区计价方式");
        if (!mode.equals(input.pricingMode())) throw new BusinessException(409, "项目须沿用经销区计价方式，请重新加载");
        BigDecimal value = input.projectCoefficient() == null ? null : validate(input.projectCoefficient(), mode);
        if (value != null && value.compareTo(before.workspaceCoefficient()) < 0) {
            throw new BusinessException("MARGIN".equals(mode) ? "项目毛利率不能低于经销区毛利率" : "项目系数不能低于经销区系数");
        }
        if (Objects.equals(before.projectCoefficient(), value)) return before;
        jdbc.update("""
            update office_design_project set pricing_coefficient = ?, pricing_version = pricing_version + 1,
                updated_at = now() where project_id = ?
            """, value, projectId);
        audit.record("PROJECT_PRICING_UPDATED", "PROJECT", projectId,
            "mode=" + mode + ", before=" + before.projectCoefficient() + ", after=" + value + ", workspaceFloor=" + before.workspaceCoefficient());
        events.publishEvent(OfficePriceStream.Change.project(projectId));
        return new ProjectPricing(projectId, before.workspaceCoefficient(), value,
            value == null ? before.workspaceCoefficient() : value, before.version() + 1, before.workspaceVersion(), mode);
    }

    private WorkspacePricing ownedWorkspace(boolean lock) {
        OfficeUser actor = actor();
        if (!"DEALER".equals(actor.getRole())) throw denied();
        return jdbc.query("""
            select workspace_id, pricing_coefficient, pricing_version, pricing_mode from office_workspace
            where workspace_id = ? and owner_user_id = ? and workspace_type = 'DEALER'
            """ + (lock ? " for update" : ""), (r, n) -> new WorkspacePricing(r.getString(1),
            r.getBigDecimal(2), r.getInt(3), r.getString(4)), actor.getWorkspaceId(), actor.getUserId())
            .stream().findFirst().orElseThrow(this::denied);
    }

    private ProjectPricing authorizedProject(String id, boolean lock) {
        OfficeUser actor = actor();
        if (lock) {
            // 与调区价、项目成员交接串行，取得锁后再查询负责人和两个最新版本。
            jdbc.query("select 1 from office_workspace where workspace_id = ? for share",
                (r, n) -> 1, actor.getWorkspaceId());
            members.lockProjectMembers(id);
        }
        boolean owner = "DEALER".equals(actor.getRole());
        return jdbc.query("""
            select p.project_id, w.pricing_coefficient, p.pricing_coefficient,
                   greatest(w.pricing_coefficient, p.pricing_coefficient), p.pricing_version, w.pricing_version, w.pricing_mode
            from office_design_project p join office_workspace w on w.workspace_id = p.workspace_id
            where p.project_id = ? and w.workspace_id = ? and w.workspace_type = 'DEALER'
              and not %s
              and ((? and w.owner_user_id = ?) or (? and exists (
                   select 1 from office_project_member m where m.project_id = p.project_id
                   and m.user_id = ? and m.role = 'LEADER' and (m.permission_flags & 1) = 1)))
            """.formatted(OWNER_LEADS) + (lock ? " for update of p" : ""),
            (r, n) -> new ProjectPricing(r.getString(1), r.getBigDecimal(2), r.getBigDecimal(3),
                r.getBigDecimal(4), r.getInt(5), r.getInt(6), r.getString(7)),
            id, actor.getWorkspaceId(), owner, actor.getUserId(), !owner, actor.getUserId())
            .stream().findFirst().orElseThrow(this::denied);
    }

    private OfficeUser actor() {
        if (!current.authEnabled()) throw denied();
        OfficeUser user = current.currentUser();
        if (user == null || Boolean.TRUE.equals(user.getIsSystemAdmin()) || user.getWorkspaceId() == null
                || !("DEALER".equals(user.getRole()) || ("USER".equals(user.getRole())
                && (user.getSource() == null || "DEALER_STAFF".equals(user.getSource()))))) throw denied();
        return user;
    }

    /** 仅供已经验证了项目可见范围的服务调用。一次加载所有项目，避免将一个经销区的系数复用于另一区。 */
    Map<String, Rule> rules(Collection<String> projectIds) {
        if (projectIds.isEmpty() || !current.authEnabled()) return Map.of();
        return new NamedParameterJdbcTemplate(jdbc).query("""
            select p.project_id, p.workspace_id,
                   case when %s then w.pricing_coefficient
                        else greatest(w.pricing_coefficient, p.pricing_coefficient) end,
                   coalesce(w.pricing_mode, 'COEFFICIENT')
            from office_design_project p join office_workspace w on w.workspace_id = p.workspace_id
            where w.workspace_type = 'DEALER' and p.project_id in (:ids)
            """.formatted(OWNER_LEADS), Map.of("ids", projectIds), (r, n) -> new Rule(r.getString(1), r.getString(2), r.getBigDecimal(3),
                QuotationPricing.Mode.valueOf(r.getString(4))))
            .stream().collect(Collectors.toMap(Rule::projectId, Function.identity()));
    }

    /** 厂家业务员的出厂价范围只包括当前楼层实际选用的商品，无权按任意规格查成本。 */
    Set<String> selectedIds(String floorId) {
        return new HashSet<>(jdbc.queryForList("""
            with latest as (
                select objects_json from office_canvas where project_id = ?
                order by created_at desc, canvas_id desc limit 1
            )
            select product_id from office_cart where project_id = ?
            union
            select item ->> 'productId' from latest
            cross join lateral jsonb_array_elements(
                case when jsonb_typeof(objects_json) = 'array' then objects_json else '[]'::jsonb end
            ) item where item ->> 'kind' = 'furniture' and item ->> 'productId' is not null
            """, String.class, floorId, floorId));
    }

    Map<String, String> selectedParents(String floorId) {
        return jdbc.query("""
            with latest as (
                select objects_json from office_canvas where project_id = ?
                order by created_at desc, canvas_id desc limit 1
            )
            select item ->> 'productId', item #>> '{productSelection,product,rspuId}' from latest
            cross join lateral jsonb_array_elements(
                case when jsonb_typeof(objects_json) = 'array' then objects_json else '[]'::jsonb end
            ) item where item ->> 'kind' = 'furniture'
                and item ->> 'productId' = item #>> '{productSelection,product,id}'
                and item #>> '{productSelection,product,rspuId}' is not null
            """, (row, index) -> Map.entry(row.getString(1), row.getString(2)), floorId).stream()
            .collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue, (first, other) -> first));
    }

    /** 确认时锁定目录、经销区以及当前项目，防止重算后到保存前价格被替换。 */
    void lockForConfirmation(String workspaceId, String projectId) {
        if (workspaceId == null || !current.authEnabled()) return;
        jdbc.query("select pg_advisory_xact_lock_shared(hashtextextended(?, 0))",
            (r, n) -> 1, LocalProductVisibility.WRITE_LOCK);
        jdbc.query("select 1 from office_workspace where workspace_id = ? for share", (r, n) -> 1, workspaceId);
        if (jdbc.query("select 1 from office_design_project where workspace_id = ? and project_id = ? for update",
                (r, n) -> 1, workspaceId, projectId).isEmpty()) throw stale();
    }

    private BigDecimal validate(BigDecimal value, String mode) {
        if ("MARGIN".equals(mode) && (value == null || value.signum() <= 0
                || value.compareTo(BigDecimal.ONE) >= 0 || value.stripTrailingZeros().scale() > 4)) {
            throw new BusinessException("毛利率须大于 0% 且小于 100%，百分数最多保留两位小数");
        }
        if (value == null || value.signum() <= 0 || value.compareTo(BigDecimal.valueOf(100)) > 0
                || value.stripTrailingZeros().scale() > 4) {
            throw new BusinessException("系数须大于 0 且不超过 100，最多保留四位小数");
        }
        return value.setScale(4, RoundingMode.UNNECESSARY);
    }

    private AccessDeniedException denied() {
        return new AccessDeniedException("无权操作此项计价设置。主号负责的项目直接使用经销区系数");
    }

    private BusinessException stale() {
        return new BusinessException(409, "经销区或项目定价已变化，请重新加载后再操作");
    }
}

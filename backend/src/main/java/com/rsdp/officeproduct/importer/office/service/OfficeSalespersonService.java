package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.mapper.OfficeUserMapper;
import com.rsdp.officeproduct.importer.office.dto.WorkspaceUserDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeProjectMember;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectMemberMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeSalespersonMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeSalespersonMapper.Assignment;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

import static com.rsdp.officeproduct.importer.office.service.OfficeWorkspaceService.SOURCE_FACTORY_SALES;
import static java.util.stream.Collectors.groupingBy;
import static java.util.stream.Collectors.mapping;
import static java.util.stream.Collectors.toList;

/** 厂家业务员由系统管理员开户。经销区可见与参与具体项目是两次独立授权。 */
@Service
@RequiredArgsConstructor
public class OfficeSalespersonService {
    private final CurrentUserService currentUser;
    private final OfficeWorkspaceService workspaceService;
    private final OfficeWorkspaceMapper workspaces;
    private final OfficeUserMapper users;
    private final OfficeSalespersonMapper salespeople;
    private final OfficeProjectMemberMapper members;
    private final OfficeAuditService audit;

    public record Salesperson(String userId, String username, String displayName, String workspaceId,
                              String status, List<String> dealerWorkspaceIds) {}

    public record CreateRequest(String workspaceId, String username, String displayName, String password) {}

    public List<Salesperson> list() {
        requireAdmin();
        var dealerIds = salespeople.listAssignments().stream()
            .collect(groupingBy(Assignment::salespersonId, mapping(Assignment::workspaceId, toList())));
        return users.selectList(new QueryWrapper<OfficeUser>()
                .select("user_id", "username", "display_name", "workspace_id", "status")
                .eq("role", "USER").eq("source", SOURCE_FACTORY_SALES).eq("is_system_admin", false)
                .orderByAsc("created_at", "user_id"))
            .stream().map(user -> new Salesperson(user.getUserId(), user.getUsername(), user.getDisplayName(),
                user.getWorkspaceId(), user.getStatus(), dealerIds.getOrDefault(user.getUserId(), List.of()))).toList();
    }

    @Transactional
    public WorkspaceUserDto create(CreateRequest request) {
        requireAdmin();
        if (request == null || !"FACTORY".equals(workspaces.lockWorkspaceType(request.workspaceId()))) {
            throw new BusinessException("请选择厂家业务员所属的工厂工作区");
        }
        return workspaceService.createMember(request.workspaceId(), request.username(), request.displayName(),
            request.password(), SOURCE_FACTORY_SALES);
    }

    @Transactional
    public void setVisibility(String salespersonId, String workspaceId, Boolean visible) {
        requireAdmin();
        if (visible == null) {
            throw new BusinessException("请指定业务员是否对经销商可见");
        }
        if (!"DEALER".equals(workspaces.lockWorkspaceType(workspaceId))) {
            throw new BusinessException("请选择经销商工作区");
        }
        OfficeUser user = users.selectById(salespersonId);
        if (user == null || !OfficeProjectAccessService.isFactorySales(user) || Boolean.TRUE.equals(user.getIsSystemAdmin())) {
            throw new BusinessException("请选择厂家业务员账号");
        }
        var assignment = new Assignment(salespersonId, workspaceId);
        if (visible) {
            if (!"active".equals(user.getStatus())) {
                throw new BusinessException("请先启用厂家业务员账号");
            }
            if (salespeople.grant(assignment) == 1) {
                audit.record("SALESPERSON_GRANTED", "USER", salespersonId, "workspace=" + workspaceId);
            }
        } else {
            revoke(assignment);
        }
    }

    private void revoke(Assignment assignment) {
        // 新增成员在相同顺序下先取授权行的 KEY SHARE 锁。撤权期间不会漏掉并发新增的协作关系。
        if (salespeople.lockAssignment(assignment) == null) {
            return;
        }
        List<String> projectIds = salespeople.assignedProjectIds(assignment);
        if (!projectIds.isEmpty()) {
            projectIds.forEach(members::lockProjectMembers);
            if (members.selectCount(membership(assignment, projectIds, OfficeProjectMember.ROLE_LEADER)) > 0) {
                throw new BusinessException("该业务员仍是本经销区的项目负责人，请先更换负责人再撤销可见范围");
            }
            members.delete(membership(assignment, projectIds, OfficeProjectMember.ROLE_COLLABORATOR));
        }
        salespeople.revoke(assignment);
        audit.record("SALESPERSON_REVOKED", "USER", assignment.salespersonId(),
            "workspace=" + assignment.workspaceId() + "; projects=" + projectIds);
    }

    private QueryWrapper<OfficeProjectMember> membership(Assignment assignment, List<String> projectIds, String role) {
        return new QueryWrapper<OfficeProjectMember>().eq("user_id", assignment.salespersonId())
            .eq("role", role).in("project_id", projectIds);
    }

    private void requireAdmin() {
        if (!currentUser.authEnabled()) {
            throw new AccessDeniedException("请使用系统管理员账号登录");
        }
        currentUser.requireAdmin();
    }
}

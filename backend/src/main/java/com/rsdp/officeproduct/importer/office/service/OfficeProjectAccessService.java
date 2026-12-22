package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.entity.OfficeProjectMember;
import com.rsdp.officeproduct.importer.office.entity.OfficeWorkspace;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectMemberMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 项目级访问校验。认证关闭（开发模式）时全部放行，与 AuthFilter 的开关一致。
 * 经销商员工需要有效项目成员关系。厂家业务员还须有管理员分配的经销商可见关系。
 * workspace_id 为空的历史项目按其成员授权判断。
 */
@Service
@RequiredArgsConstructor
public class OfficeProjectAccessService {

    private final CurrentUserService currentUserService;
    private final OfficeProjectMemberMapper memberMapper;
    private final OfficeDesignFloorMapper floorMapper;
    private final OfficeDesignProjectMapper projectMapper;
    private final OfficeWorkspaceMapper workspaceMapper;

    public boolean enforcementEnabled() {
        return currentUserService.authEnabled();
    }

    /** 当前用户；认证关闭返回 null。 */
    public OfficeUser currentUserOrNull() {
        return currentUserService.currentUser();
    }

    /** 当前用户 ID；认证关闭返回 null。 */
    public String currentUserId() {
        OfficeUser user = currentUserOrNull();
        return user != null ? user.getUserId() : null;
    }

    /** 主号和有查看权的项目负责人可在本经销区创建项目。认证关闭时返回 null。 */
    public String workspaceForProjectCreation() {
        if (!enforcementEnabled()) {
            return null;
        }
        OfficeUser user = currentUserOrNull();
        if (user != null && !Boolean.TRUE.equals(user.getIsSystemAdmin()) && !isFactorySales(user)) {
            if ("DEALER".equalsIgnoreCase(user.getRole())) {
                OfficeWorkspace workspace = ownedWorkspace(user);
                if (workspace != null && "DEALER".equals(workspace.getWorkspaceType())) {
                    return workspace.getWorkspaceId();
                }
            } else if ("USER".equalsIgnoreCase(user.getRole()) && StringUtils.hasText(user.getWorkspaceId())
                    && memberMapper.leadsReadableDealerProject(user.getUserId(), user.getWorkspaceId(),
                        OfficeProjectPermission.encode(List.of(OfficeProjectPermission.READ)))) {
                return user.getWorkspaceId();
            }
        }
        throw new AccessDeniedException("只有本区经销商主号或项目负责人可以创建项目");
    }

    public boolean isMember(String projectId, String userId) {
        if (!StringUtils.hasText(projectId) || !StringUtils.hasText(userId)) {
            return false;
        }
        return memberMapper.selectCount(new QueryWrapper<OfficeProjectMember>()
            .eq("project_id", projectId).eq("user_id", userId)) > 0;
    }

    public void requireMember(String projectId) {
        if (!enforcementEnabled()) {
            return;
        }
        OfficeUser user = currentUserOrNull();
        if (isSystemAdmin(user) || !canAccessProject(user, requireProject(projectId))) {
            throw new AccessDeniedException("无权访问该项目");
        }
    }

    /**
     * 读权限：项目成员、工作区主号或系统管理员。管理员只读巡查全部工作区，
     * 写权限（EDIT、成员管理、导出等）仍按项目授权判断。
     */
    public void requireProjectRead(String projectId) {
        if (!enforcementEnabled()) {
            return;
        }
        if (!can(currentUserOrNull(), requireProject(projectId), OfficeProjectPermission.READ)) {
            throw new AccessDeniedException("无权访问该项目");
        }
    }

    /** 系统管理员巡查视图；认证关闭的开发模式不标记。 */
    public boolean isSystemAdminView() {
        return enforcementEnabled() && isSystemAdmin(currentUserOrNull());
    }

    public boolean can(String projectId, OfficeProjectPermission permission) {
        if (!enforcementEnabled()) return true;
        return can(currentUserOrNull(), requireProject(projectId), permission);
    }

    public void requirePermission(String projectId, OfficeProjectPermission permission) {
        if (!can(projectId, permission)) throw new AccessDeniedException("无权执行该项目操作");
    }

    public boolean canViewQuotationProfit(String projectId) {
        if (!enforcementEnabled()) return false;
        OfficeUser user = currentUserOrNull();
        if (user == null || !"USER".equals(user.accountRole()) || isFactorySales(user)) return false;
        OfficeDesignProject project = requireProject(projectId);
        return sameWorkspace(user, project) && hasMemberPermission(user, project, OfficeProjectPermission.MARGIN_READ);
    }

    /** 认证关闭仅用于开发模式；已登录时核验实际工作区归属。 */
    public boolean ownsProject(String projectId) {
        return !enforcementEnabled() || isWorkspaceOwner(currentUserOrNull(), requireProject(projectId).getWorkspaceId());
    }

    /**
     * 经销商主号专属入口（项目报价等）：认证开启时要求当前账号是项目所属工作区的主号。
     * 历史无工作区项目没有主号归属，按拒绝处理，避免退化成全员可见。
     */
    public void requireWorkspaceOwner(String projectId) {
        if (!enforcementEnabled()) {
            return;
        }
        OfficeUser user = currentUserOrNull();
        OfficeDesignProject project = requireProject(projectId);
        if (user == null || isSystemAdmin(user) || !"DEALER".equalsIgnoreCase(user.getRole())
            || !isWorkspaceOwner(user, project.getWorkspaceId())) {
            throw new AccessDeniedException("只有经销商主号可以查看项目报价");
        }
    }

    public static boolean isFactorySales(OfficeUser user) {
        return user != null && "USER".equalsIgnoreCase(user.getRole())
            && "FACTORY_SALES".equalsIgnoreCase(user.getSource());
    }

    public record MemberRights(boolean add, boolean remove, boolean grant) {
        private static final MemberRights NONE = new MemberRights(false, false, false);
        private static final MemberRights OWNER = new MemberRights(true, true, true);
    }

    /** 每次按本项目中的实际身份判断，添加人的身份、邀请层级和历史管理位均不参与。 */
    public MemberRights memberRights(OfficeDesignProject project, List<OfficeProjectMember> members) {
        if (!enforcementEnabled()) return MemberRights.OWNER;
        OfficeUser user = currentUserOrNull();
        if (excludedFromProjects(user) || isFactorySales(user)) return MemberRights.NONE;
        if ("DEALER".equalsIgnoreCase(user.getRole()) && isWorkspaceOwner(user, project.getWorkspaceId())) {
            return MemberRights.OWNER;
        }
        if (!"USER".equalsIgnoreCase(user.getRole()) || !sameWorkspace(user, project)) return MemberRights.NONE;
        return members.stream()
            .filter(member -> project.getProjectId().equals(member.getProjectId()) && user.getUserId().equals(member.getUserId())
                && OfficeProjectPermission.READ.granted(member.getPermissionFlags()))
            .map(member -> new MemberRights(StringUtils.hasText(project.getWorkspaceId()),
                OfficeProjectMember.ROLE_LEADER.equals(member.getRole()), false))
            .findFirst().orElse(MemberRights.NONE);
    }

    public boolean canManageStatus(OfficeDesignProject project, List<OfficeProjectMember> members) {
        return memberRights(project, members).remove();
    }

    public void requireStatusManager(String projectId) {
        if (!enforcementEnabled()) return;
        OfficeDesignProject project = requireProject(projectId);
        List<OfficeProjectMember> members = memberMapper.selectList(
            new QueryWrapper<OfficeProjectMember>().eq("project_id", projectId).eq("user_id", currentUserId()));
        if (!canManageStatus(project, members)) {
            throw new AccessDeniedException("只有项目负责人或所属工作区主号可以修改项目阶段");
        }
    }

    /**
     * 历史画布等接口的路径参数名为 projectId，实际承载楼层工作区 ID；
     * 先由楼层查证所属项目，再校验成员权限。
     */
    public void requireFloorAccess(String floorId) {
        requireFloorPermission(floorId, OfficeProjectPermission.READ);
    }

    public void requireFloorPermission(String floorId, OfficeProjectPermission permission) {
        if (!StringUtils.hasText(floorId)) {
            throw new BusinessException("请先选择项目和楼层");
        }
        if (!enforcementEnabled()) {
            return;
        }
        OfficeDesignFloor floor = floorMapper.selectById(floorId);
        if (floor == null) {
            throw new BusinessException("楼层不存在，请先创建项目和楼层");
        }
        if (permission == OfficeProjectPermission.READ) requireProjectRead(floor.getProjectId());
        else requirePermission(floor.getProjectId(), permission);
    }

    /** 与 requireFloorPermission 同一口径的布尔查询，供只读状态展示使用。 */
    public boolean canFloor(String floorId, OfficeProjectPermission permission) {
        if (!StringUtils.hasText(floorId)) return false;
        if (!enforcementEnabled()) return true;
        OfficeDesignFloor floor = floorMapper.selectById(floorId);
        if (floor == null) return false;
        return can(currentUserOrNull(), requireProject(floor.getProjectId()), permission);
    }

    /** 当前用户可访问的项目 ID 集合；认证关闭返回 null 表示不过滤。 */
    public Set<String> accessibleProjectIds() {
        if (!enforcementEnabled()) {
            return null;
        }
        OfficeUser user = currentUserOrNull();
        if (excludedFromProjects(user) || !StringUtils.hasText(user.getUserId())) {
            return Set.of();
        }
        Set<String> result = new LinkedHashSet<>();
        boolean external = isFactorySales(user);
        List<String> dealers = external ? memberMapper.visibleDealerIds(user.getUserId()) : List.of();
        List<OfficeProjectMember> memberships = memberMapper.selectList(
            new QueryWrapper<OfficeProjectMember>().eq("user_id", user.getUserId()));
        if (!memberships.isEmpty()) {
            Set<String> projectIds = memberships.stream()
                .map(OfficeProjectMember::getProjectId).collect(Collectors.toSet());
            Map<String, OfficeDesignProject> projectsById = projectMapper.selectBatchIds(projectIds)
                .stream().collect(Collectors.toMap(OfficeDesignProject::getProjectId, p -> p));
            for (OfficeProjectMember membership : memberships) {
                OfficeDesignProject project = projectsById.get(membership.getProjectId());
                if (project != null && (external
                        ? project.getWorkspaceId() != null && dealers.contains(project.getWorkspaceId())
                        : sameWorkspace(user, project))
                        && OfficeProjectPermission.READ.granted(membership.getPermissionFlags())) {
                    result.add(membership.getProjectId());
                }
            }
        }
        if (external) return result;
        OfficeWorkspace owned = ownedWorkspace(user);
        if (owned != null) {
            projectMapper.selectList(new QueryWrapper<OfficeDesignProject>()
                    .eq("workspace_id", owned.getWorkspaceId()))
                .forEach(project -> result.add(project.getProjectId()));
        }
        return result;
    }

    private boolean canAccessProject(OfficeUser user, OfficeDesignProject project) {
        return can(user, project, OfficeProjectPermission.READ);
    }

    // 管理员通过独立的只读监管入口访问，历史成员或主号关系不能授予项目操作和报价权限。
    private static boolean excludedFromProjects(OfficeUser user) {
        return user == null || Boolean.TRUE.equals(user.getIsSystemAdmin()) || OfficeUser.ROLE_DATA_ENTRY.equals(user.getRole());
    }

    private boolean can(OfficeUser user, OfficeDesignProject project, OfficeProjectPermission permission) {
        if (excludedFromProjects(user)) return false;
        if (isFactorySales(user)) {
            if (permission != OfficeProjectPermission.READ || !StringUtils.hasText(project.getWorkspaceId())
                    || !memberMapper.visibleDealerIds(user.getUserId()).contains(project.getWorkspaceId())) return false;
        } else {
            if (isWorkspaceOwner(user, project.getWorkspaceId())) return true;
            if (!sameWorkspace(user, project) || permission == OfficeProjectPermission.MANAGE_MEMBERS) return false;
        }
        return hasMemberPermission(user, project, permission);
    }

    private boolean hasMemberPermission(OfficeUser user, OfficeDesignProject project, OfficeProjectPermission permission) {
        return memberMapper.selectList(new QueryWrapper<OfficeProjectMember>()
            .eq("project_id", project.getProjectId()).eq("user_id", user.getUserId())).stream()
            .anyMatch(member -> project.getProjectId().equals(member.getProjectId())
                && (permission != OfficeProjectPermission.MARGIN_READ || OfficeProjectMember.ROLE_LEADER.equals(member.getRole()))
                && permission.granted(member.getPermissionFlags()));
    }

    private boolean isSystemAdmin(OfficeUser user) {
        return user != null && Boolean.TRUE.equals(user.getIsSystemAdmin());
    }

    /** 历史项目（无工作区）不限制账号归属；有工作区的项目要求账号同属。 */
    private boolean sameWorkspace(OfficeUser user, OfficeDesignProject project) {
        if (!StringUtils.hasText(project.getWorkspaceId())) {
            return true;
        }
        return project.getWorkspaceId().equals(user.getWorkspaceId());
    }

    private boolean isWorkspaceOwner(OfficeUser user, String workspaceId) {
        if (excludedFromProjects(user) || !StringUtils.hasText(workspaceId)) return false;
        OfficeWorkspace workspace = workspaceMapper.selectById(workspaceId);
        return workspace != null && workspace.getOwnerUserId().equals(user.getUserId());
    }

    private OfficeWorkspace ownedWorkspace(OfficeUser user) {
        return workspaceMapper.selectOne(new QueryWrapper<OfficeWorkspace>()
            .eq("owner_user_id", user.getUserId()).last("limit 1"));
    }

    private OfficeDesignProject requireProject(String projectId) {
        OfficeDesignProject project = StringUtils.hasText(projectId) ? projectMapper.selectById(projectId) : null;
        if (project == null) {
            throw new BusinessException("项目不存在");
        }
        return project;
    }
}

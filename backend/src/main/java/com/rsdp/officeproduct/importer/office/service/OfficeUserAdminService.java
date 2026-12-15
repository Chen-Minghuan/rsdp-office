package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.rsdp.officeproduct.importer.auth.PasswordHasher;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.entity.OfficeUserSession;
import com.rsdp.officeproduct.importer.mapper.OfficeUserMapper;
import com.rsdp.officeproduct.importer.mapper.OfficeUserSessionMapper;
import com.rsdp.officeproduct.importer.office.dto.AdminUserDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeProjectMember;
import com.rsdp.officeproduct.importer.office.entity.OfficeWorkspace;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectMemberMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.List;
import java.util.stream.Collectors;

/** 管理现有 Office 账号的状态、密码和删除。 */
@Service
@RequiredArgsConstructor
public class OfficeUserAdminService {

    private static final int MIN_PASSWORD_LENGTH = 6;

    private final OfficeUserMapper userMapper;
    private final OfficeUserSessionMapper sessionMapper;
    private final OfficeProjectMemberMapper memberMapper;
    private final OfficeWorkspaceMapper workspaceMapper;
    private final CurrentUserService currentUserService;
    private final OfficeWorkspaceService workspaceService;

    public List<AdminUserDto> listUsers() {
        currentUserService.requireAdmin();
        var owners = workspaceMapper.selectList(new QueryWrapper<OfficeWorkspace>().select("owner_user_id"))
            .stream().map(OfficeWorkspace::getOwnerUserId).collect(Collectors.toSet());
        return userMapper.selectList(new QueryWrapper<OfficeUser>().orderByAsc("created_at"))
            .stream().filter(user -> Boolean.TRUE.equals(user.getIsSystemAdmin())
                || owners.contains(user.getUserId()) || isSpecialist(user))
            .map(this::toDto).toList();
    }

    @Transactional
    public AdminUserDto updateStatus(String userId, String status) {
        return updateStatus(requireAdminTarget(userId), status);
    }

    @Transactional
    public void updateWorkspaceStatus(String userId, String status) {
        updateStatus(requireWorkspaceEmployee(userId), status);
    }

    private AdminUserDto updateStatus(OfficeUser user, String status) {
        String next = status == null ? "" : status.trim().toLowerCase();
        if (!"active".equals(next) && !"disabled".equals(next)) {
            throw new BusinessException("状态只能是 active 或 disabled");
        }
        if (!next.equals(user.getStatus())) invalidateTeamRosters(user, false);
        user.setStatus(next);
        user.setUpdatedAt(LocalDateTime.now());
        userMapper.updateById(user);
        if ("disabled".equals(next)) {
            invalidateSessions(user.getUserId());
        }
        return toDto(user);
    }

    @Transactional
    public AdminUserDto resetPassword(String userId, String password) {
        return resetPassword(requireAdminTarget(userId), password);
    }

    @Transactional
    public void resetWorkspacePassword(String userId, String password) {
        resetPassword(requireWorkspaceEmployee(userId), password);
    }

    private AdminUserDto resetPassword(OfficeUser user, String password) {
        user.setPasswordHash(PasswordHasher.hash(requirePassword(password, "新密码至少 6 位")));
        user.setUpdatedAt(LocalDateTime.now());
        userMapper.updateById(user);
        invalidateSessions(user.getUserId());
        return toDto(user);
    }

    /**
     * 删除账号：协作者成员关系与会话一并删除；仍是项目负责人的账号禁止删除，
     * 避免项目失去负责人；仍拥有工作区的经销商主号禁止删除（一期无工作区转让/解散接口），
     * 工作区与项目保留，可由管理员先停用该主号。系统管理员账号不可删除。
     */
    @Transactional
    public void deleteUser(String userId) {
        deleteUser(requireAdminTarget(userId));
    }

    @Transactional
    public void deleteWorkspaceUser(String userId) {
        deleteUser(requireWorkspaceEmployee(userId));
    }

    private void deleteUser(OfficeUser user) {
        long leaderProjects = memberMapper.selectCount(new QueryWrapper<OfficeProjectMember>()
            .eq("user_id", user.getUserId()).eq("role", OfficeProjectMember.ROLE_LEADER));
        if (leaderProjects > 0) {
            throw new BusinessException("该用户仍是 " + leaderProjects + " 个项目的负责人，请先在项目中更换负责人");
        }
        long ownedWorkspaces = workspaceMapper.selectCount(new QueryWrapper<OfficeWorkspace>()
            .eq("owner_user_id", user.getUserId()));
        if (ownedWorkspaces > 0) {
            throw new BusinessException("该用户仍是经销商主号，请先停用或移交其工作区后再删除");
        }
        invalidateTeamRosters(user, true);
        memberMapper.delete(new QueryWrapper<OfficeProjectMember>().eq("user_id", user.getUserId()));
        invalidateSessions(user.getUserId());
        userMapper.deleteById(user.getUserId());
    }

    /** 停用仍可立即执行，删除组长须先移交。普通员工删除后由外键清理组员关系。 */
    private void invalidateTeamRosters(OfficeUser user, boolean deleting) {
        if (!StringUtils.hasText(user.getWorkspaceId()) || !"USER".equals(user.getRole())
                || OfficeProjectAccessService.isFactorySales(user)) return;
        workspaceMapper.lockWorkspaceType(user.getWorkspaceId());
        if (deleting && workspaceMapper.leadsTeam(user.getUserId())) {
            throw new BusinessException("该用户仍是小组组长，请先更换组长或解散小组");
        }
        workspaceMapper.invalidateTeamRosters(user.getUserId());
    }

    private OfficeUser requireAdminTarget(String userId) {
        currentUserService.requireAdmin();
        OfficeUser user = requireUser(userId);
        if (Boolean.TRUE.equals(user.getIsSystemAdmin())) {
            throw new BusinessException("不能操作系统管理员账号");
        }
        if (!isSpecialist(user) && workspaceMapper.selectCount(new QueryWrapper<OfficeWorkspace>()
                .eq("owner_user_id", user.getUserId())) == 0) {
            throw new AccessDeniedException("系统管理员只能管理工作区主号、厂家业务员和数据录入员");
        }
        return user;
    }

    private OfficeUser requireWorkspaceEmployee(String userId) {
        OfficeWorkspace workspace = workspaceService.requireOwnedWorkspace();
        OfficeUser user = requireUser(userId);
        if (!"USER".equals(user.getRole()) || Boolean.TRUE.equals(user.getIsSystemAdmin())
                || isSpecialist(user) || !workspace.getWorkspaceId().equals(user.getWorkspaceId())
                || workspace.getOwnerUserId().equals(user.getUserId())) {
            throw new AccessDeniedException("只能管理本工作区的普通员工账号");
        }
        return user;
    }

    private boolean isSpecialist(OfficeUser user) {
        return OfficeUser.ROLE_DATA_ENTRY.equals(user.getRole()) || OfficeProjectAccessService.isFactorySales(user);
    }

    private OfficeUser requireUser(String userId) {
        OfficeUser user = StringUtils.hasText(userId) ? userMapper.selectById(userId) : null;
        if (user == null) {
            throw new BusinessException("用户不存在");
        }
        return user;
    }

    private String requirePassword(String password, String message) {
        if (password == null || password.length() < MIN_PASSWORD_LENGTH) {
            throw new BusinessException(message);
        }
        return password;
    }

    private void invalidateSessions(String userId) {
        sessionMapper.delete(new QueryWrapper<OfficeUserSession>().eq("user_id", userId));
    }

    private AdminUserDto toDto(OfficeUser user) {
        AdminUserDto dto = new AdminUserDto();
        dto.setUserId(user.getUserId());
        dto.setUsername(user.getUsername());
        dto.setDisplayName(user.getDisplayName());
        dto.setRole(user.accountRole());
        dto.setWorkspaceId(user.getWorkspaceId());
        dto.setStatus(user.getStatus());
        dto.setLastLoginAt(user.getLastLoginAt());
        dto.setCreatedAt(user.getCreatedAt());
        return dto;
    }
}

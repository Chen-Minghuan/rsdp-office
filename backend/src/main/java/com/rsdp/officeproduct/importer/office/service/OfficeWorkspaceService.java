package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.rsdp.officeproduct.importer.auth.PasswordHasher;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.mapper.OfficeUserMapper;
import com.rsdp.officeproduct.importer.office.dto.CreateWorkspaceRequest;
import com.rsdp.officeproduct.importer.office.dto.CreateWorkspaceUserRequest;
import com.rsdp.officeproduct.importer.office.dto.WorkspaceDto;
import com.rsdp.officeproduct.importer.office.dto.WorkspaceUserDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.entity.OfficeWorkspace;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import com.rsdp.officeproduct.importer.util.IdGenerator;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * 系统管理员创建工作区与主号，主号在自己工作区内开户。
 * 工作区是项目隔离单位（office_design_project.workspace_id），主号角色为 office_user.role='DEALER'。
 * 专职数据录入员由系统管理员开通，工作区仅用于记录商品来源。
 */
@Service
@RequiredArgsConstructor
public class OfficeWorkspaceService {

    public static final String SOURCE_DEALER_STAFF = "DEALER_STAFF";
    public static final String SOURCE_FACTORY_SALES = "FACTORY_SALES";
    private static final String TYPE_DEALER = "DEALER";
    private static final String TYPE_FACTORY = "FACTORY";

    private static final Pattern USERNAME_PATTERN = Pattern.compile("^[A-Za-z0-9_.\\-]{2,32}$");
    private static final int MIN_PASSWORD_LENGTH = 6;

    private final OfficeWorkspaceMapper workspaceMapper;
    private final OfficeUserMapper userMapper;
    private final OfficeDesignProjectMapper projectMapper;
    private final CurrentUserService currentUserService;
    private final OfficeAuditService auditService;

    // ---------- 系统管理员：工作区与经销商主号 ----------

    public List<WorkspaceDto> adminListWorkspaces() {
        currentUserService.requireAdmin();
        List<OfficeWorkspace> workspaces = workspaceMapper.selectList(
            new QueryWrapper<OfficeWorkspace>().orderByAsc("created_at").orderByAsc("workspace_id"));
        if (workspaces.isEmpty()) {
            return List.of();
        }
        Map<String, OfficeUser> ownersById = userMapper.selectBatchIds(
                workspaces.stream().map(OfficeWorkspace::getOwnerUserId).collect(Collectors.toSet()))
            .stream().collect(Collectors.toMap(OfficeUser::getUserId, Function.identity()));
        return workspaces.stream().map(workspace -> toDto(workspace, ownersById.get(workspace.getOwnerUserId()))).toList();
    }

    /** 创建工作区与经销商主号，单事务：主号角色 DEALER、归属新建工作区。 */
    @Transactional
    public WorkspaceDto adminCreateWorkspace(CreateWorkspaceRequest request) {
        currentUserService.requireAdmin();
        if (request == null) {
            throw new BusinessException("工作区参数不能为空");
        }
        String name = requireName(request.getName(), "工作区名称");
        String workspaceType = request.getWorkspaceType() == null
            ? TYPE_DEALER : requireWorkspaceType(request.getWorkspaceType());
        String username = requireUsername(request.getOwnerUsername());
        String displayName = requireDisplayName(request.getOwnerDisplayName());
        String password = requirePassword(request.getOwnerPassword());

        workspaceMapper.lockDealerSlots();
        Integer slot = workspaceMapper.nextDealerSlot();
        if (slot == null) {
            throw new BusinessException(409, "已使用 20/20 个工作区主号名额");
        }
        LocalDateTime now = LocalDateTime.now();
        OfficeUser owner = new OfficeUser();
        owner.setUserId("USR-" + UUID.randomUUID().toString().replace("-", ""));
        owner.setUsername(username);
        owner.setPasswordHash(PasswordHasher.hash(password));
        owner.setDisplayName(displayName);
        owner.setRole("DEALER");
        owner.setStatus("active");
        owner.setSource(defaultMemberSource(workspaceType));
        owner.setCreatedAt(now);
        owner.setUpdatedAt(now);
        try {
            userMapper.insert(owner);
        } catch (DuplicateKeyException e) {
            throw new BusinessException("账号已存在");
        }

        OfficeWorkspace workspace = new OfficeWorkspace();
        workspace.setWorkspaceId(IdGenerator.spatialId("OWKS"));
        workspace.setName(name);
        workspace.setWorkspaceType(workspaceType);
        workspace.setOwnerUserId(owner.getUserId());
        workspace.setDealerSlotNo(slot);
        workspace.setCreatedAt(now);
        workspace.setUpdatedAt(now);
        workspaceMapper.insert(workspace);

        owner.setWorkspaceId(workspace.getWorkspaceId());
        userMapper.updateById(owner);

        auditService.record("WORKSPACE_CREATED", "WORKSPACE", workspace.getWorkspaceId(),
            "name=" + name + "; owner=" + username + "; type=" + workspaceType);
        return toDto(workspace, owner);
    }

    /** 更新存量工作区的业务类型，保留账号、项目和公共库设置。 */
    @Transactional
    public WorkspaceDto adminUpdateWorkspaceType(String workspaceId, String requestedType) {
        currentUserService.requireAdmin();
        String workspaceType = requireWorkspaceType(requestedType);
        workspaceMapper.lockProductCatalog();
        OfficeWorkspace workspace = workspaceMapper.selectOne(new QueryWrapper<OfficeWorkspace>()
            .eq("workspace_id", workspaceId).last("FOR UPDATE"));
        if (workspace == null) {
            throw new BusinessException("工作区不存在");
        }
        String previousType = workspace.getWorkspaceType();
        if (!workspaceType.equals(previousType)) {
            if (workspaceMapper.hasDataEntryUsers(workspaceId)) {
                throw new BusinessException("该工作区仍关联专职数据录入员，变更类型会改变其商品库范围");
            }
            if (TYPE_DEALER.equals(previousType) && workspaceMapper.hasTeams(workspaceId)) {
                throw new BusinessException("经销商仍有小组，请先解散小组再变更工作区类型");
            }
            if (TYPE_DEALER.equals(previousType) && workspaceMapper.hasSalespeople(workspaceId)) {
                throw new BusinessException("请先撤销该经销商的厂家业务员可见范围，再变更工作区类型");
            }
            int updated = workspaceMapper.update(null, new LambdaUpdateWrapper<OfficeWorkspace>()
                .eq(OfficeWorkspace::getWorkspaceId, workspaceId)
                .eq(OfficeWorkspace::getWorkspaceType, previousType)
                .set(OfficeWorkspace::getWorkspaceType, workspaceType)
                .set(OfficeWorkspace::getUpdatedAt, LocalDateTime.now()));
            if (updated != 1) {
                throw new BusinessException("工作区已变更，请刷新后重试");
            }
            if (TYPE_DEALER.equals(workspaceType)) {
                userMapper.revokeEmployeeProductEntry(workspaceId);
            }
            auditService.record("WORKSPACE_TYPE_UPDATED", "WORKSPACE", workspaceId,
                "before=" + previousType + "; after=" + workspaceType);
            workspace.setWorkspaceType(workspaceType);
        }
        return toDto(workspace, null);
    }

    public record CreateDataEntryRequest(String workspaceId, String username, String displayName, String password) {}

    /** 仅系统管理员能创建专职账号。与工作区类型切换共用行锁，确保录入范围与来源工作区一致。 */
    @Transactional
    public WorkspaceUserDto adminCreateDataEntryUser(CreateDataEntryRequest request) {
        if (!currentUserService.authEnabled()) throw new AccessDeniedException("开通数据录入员需要登录系统管理员账号");
        currentUserService.requireAdmin();
        String type = request != null && StringUtils.hasText(request.workspaceId())
            ? workspaceMapper.lockWorkspaceType(request.workspaceId()) : null;
        if (!TYPE_DEALER.equals(type) && !TYPE_FACTORY.equals(type)) {
            throw new BusinessException("请选择有效的商品来源工作区");
        }
        return createAccount(request.workspaceId(), request.username(), request.displayName(), request.password(),
            OfficeUser.ROLE_DATA_ENTRY, OfficeUser.ROLE_DATA_ENTRY);
    }

    // ---------- 经销商主号：本工作区账号 ----------

    public WorkspaceDto myWorkspace() {
        OfficeWorkspace workspace = requireOwnedWorkspace();
        return toDto(workspace, null, managedUsers(workspace));
    }

    public List<WorkspaceUserDto> listWorkspaceUsers() {
        OfficeWorkspace workspace = requireOwnedWorkspace();
        return userMapper.selectList(managedUsers(workspace).orderByAsc("created_at"))
            .stream().map(this::toUserDto).toList();
    }

    // 录入员的来源工作区仅供商品落库。历史业务员也只在获分配后的项目候选列表中展示。
    private QueryWrapper<OfficeUser> managedUsers(OfficeWorkspace workspace) {
        return new QueryWrapper<OfficeUser>().eq("workspace_id", workspace.getWorkspaceId())
            .in("role", "DEALER", "USER")
            .and(q -> q.ne("role", "USER").or().isNull("source").or().ne("source", SOURCE_FACTORY_SALES));
    }

    @Transactional
    public void setProductEntry(String userId, boolean enabled) {
        OfficeWorkspace workspace = requireOwnedWorkspace();
        if (!TYPE_FACTORY.equals(workspaceMapper.lockWorkspaceType(workspace.getWorkspaceId()))) {
            throw new AccessDeniedException("经销商主号不能分配商品录入权限，请联系系统管理员开通数据录入员");
        }
        int updated = userMapper.update(null, new UpdateWrapper<OfficeUser>()
            .eq("user_id", userId).eq("workspace_id", workspace.getWorkspaceId()).eq("role", "USER")
            .and(q -> q.isNull("source").or().ne("source", SOURCE_FACTORY_SALES))
            .set("product_entry_enabled", enabled).set("updated_at", LocalDateTime.now()));
        if (updated != 1) {
            throw new AccessDeniedException("只能修改本工作区普通成员的商品录入权限");
        }
        auditService.record(enabled ? "PRODUCT_ENTRY_GRANTED" : "PRODUCT_ENTRY_REVOKED", "USER", userId,
            "workspace=" + workspace.getWorkspaceId());
    }

    /** 经销商主号不能通过来源参数创建厂家业务员。 */
    @Transactional
    public WorkspaceUserDto createWorkspaceUser(CreateWorkspaceUserRequest request) {
        OfficeWorkspace workspace = requireOwnedWorkspace();
        if (request == null) {
            throw new BusinessException("用户参数不能为空");
        }
        if (!TYPE_DEALER.equals(workspace.getWorkspaceType())
            || (StringUtils.hasText(request.getSource()) && !SOURCE_DEALER_STAFF.equalsIgnoreCase(request.getSource().trim()))) {
            throw new AccessDeniedException("经销商主号只能开通经销商员工账号，厂家业务员由系统管理员开通");
        }
        return createMember(workspace.getWorkspaceId(), request.getUsername(), request.getDisplayName(),
            request.getPassword(), SOURCE_DEALER_STAFF);
    }

    WorkspaceUserDto createMember(String workspaceId, String rawUsername, String rawDisplayName, String rawPassword, String source) {
        return createAccount(workspaceId, rawUsername, rawDisplayName, rawPassword, "USER", source);
    }

    private WorkspaceUserDto createAccount(String workspaceId, String rawUsername, String rawDisplayName,
                                           String rawPassword, String role, String source) {
        String username = requireUsername(rawUsername);
        String displayName = requireDisplayName(rawDisplayName);
        String password = requirePassword(rawPassword);
        LocalDateTime now = LocalDateTime.now();
        OfficeUser user = new OfficeUser();
        user.setUserId("USR-" + UUID.randomUUID().toString().replace("-", ""));
        user.setUsername(username);
        user.setPasswordHash(PasswordHasher.hash(password));
        user.setDisplayName(displayName);
        user.setRole(role);
        user.setStatus("active");
        user.setWorkspaceId(workspaceId);
        user.setSource(source);
        user.setProductEntryEnabled(OfficeUser.ROLE_DATA_ENTRY.equals(role));
        user.setCreatedAt(now);
        user.setUpdatedAt(now);
        try {
            userMapper.insert(user);
        } catch (DuplicateKeyException e) {
            throw new BusinessException("账号已存在");
        }
        auditService.record("ACCOUNT_CREATED", "USER", user.getUserId(),
            "workspace=" + workspaceId + "; username=" + username + "; source=" + source);
        return toUserDto(user);
    }

    /** 当前登录的经销商主号拥有的工作区；开发模式或非主号明确报错。 */
    OfficeWorkspace requireOwnedWorkspace() {
        if (!currentUserService.authEnabled()) {
            throw new BusinessException("工作区接口需要开启认证并登录经销商主号后使用");
        }
        OfficeUser user = currentUserService.currentUser();
        if (!"DEALER".equalsIgnoreCase(user.getRole())) {
            throw new AccessDeniedException("只有经销商主号可以管理工作区账号");
        }
        OfficeWorkspace workspace = workspaceMapper.selectOne(
            new QueryWrapper<OfficeWorkspace>().eq("owner_user_id", user.getUserId()).last("limit 1"));
        if (workspace == null) {
            throw new BusinessException("当前经销商主号未绑定工作区");
        }
        return workspace;
    }

    private String requireName(String value, String label) {
        if (!StringUtils.hasText(value)) {
            throw new BusinessException(label + "不能为空");
        }
        String name = value.trim();
        if (name.length() > 200) {
            throw new BusinessException(label + "不能超过 200 个字符");
        }
        return name;
    }

    private String requireWorkspaceType(String type) {
        if (!TYPE_DEALER.equals(type) && !TYPE_FACTORY.equals(type)) {
            throw new BusinessException("请选择经销商或工厂工作区");
        }
        return type;
    }

    private String defaultMemberSource(String workspaceType) {
        return TYPE_FACTORY.equals(workspaceType) ? SOURCE_FACTORY_SALES : SOURCE_DEALER_STAFF;
    }

    private String requireUsername(String username) {
        String value = username == null ? "" : username.trim();
        if (!USERNAME_PATTERN.matcher(value).matches()) {
            throw new BusinessException("账号需为 2-32 位字母、数字或 _ . -");
        }
        return value;
    }

    private String requireDisplayName(String displayName) {
        String value = displayName == null ? "" : displayName.trim();
        if (!StringUtils.hasText(value)) {
            throw new BusinessException("用户名不能为空");
        }
        if (value.codePointCount(0, value.length()) > 255) {
            throw new BusinessException("用户名不能超过 255 个字符");
        }
        return value;
    }

    private String requirePassword(String password) {
        if (password == null || password.length() < MIN_PASSWORD_LENGTH) {
            throw new BusinessException("初始密码至少 6 位");
        }
        return password;
    }

    private WorkspaceDto toDto(OfficeWorkspace workspace, OfficeUser owner) {
        return toDto(workspace, owner, new QueryWrapper<OfficeUser>().eq("workspace_id", workspace.getWorkspaceId()));
    }

    private WorkspaceDto toDto(OfficeWorkspace workspace, OfficeUser owner, QueryWrapper<OfficeUser> accounts) {
        OfficeUser resolvedOwner = owner != null ? owner : userMapper.selectById(workspace.getOwnerUserId());
        WorkspaceDto dto = new WorkspaceDto();
        dto.setWorkspaceId(workspace.getWorkspaceId());
        dto.setName(workspace.getName());
        dto.setWorkspaceType(workspace.getWorkspaceType());
        dto.setOwnerUserId(workspace.getOwnerUserId());
        dto.setDealerSlotNo(workspace.getDealerSlotNo());
        dto.setOwnerUsername(resolvedOwner != null ? resolvedOwner.getUsername() : "");
        dto.setOwnerDisplayName(resolvedOwner != null ? resolvedOwner.getDisplayName() : "");
        dto.setOwnerStatus(resolvedOwner != null ? resolvedOwner.getStatus() : "");
        dto.setUserCount(userMapper.selectCount(accounts));
        dto.setProjectCount(projectMapper.selectCount(
            new QueryWrapper<OfficeDesignProject>().eq("workspace_id", workspace.getWorkspaceId())));
        dto.setCreatedAt(workspace.getCreatedAt());
        return dto;
    }

    private WorkspaceUserDto toUserDto(OfficeUser user) {
        WorkspaceUserDto dto = new WorkspaceUserDto();
        dto.setUserId(user.getUserId());
        dto.setUsername(user.getUsername());
        dto.setDisplayName(user.getDisplayName());
        dto.setRole(user.getRole());
        dto.setSource(user.getSource());
        dto.setStatus(user.getStatus());
        dto.setProductEntryEnabled("DEALER".equals(user.getRole()) || Boolean.TRUE.equals(user.getProductEntryEnabled()));
        dto.setCreatedAt(user.getCreatedAt());
        return dto;
    }
}

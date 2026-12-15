package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.entity.OfficeWorkspace;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

/**
 * 公共库（主项目全库商品）可见性判定：工作区级单开关。
 *
 * <p>开关（office_workspace.shared_catalog_enabled）只由经销商主号控制，
 * 是工作区全员的门——关了全工作区（负责人/协作者等成员）只看本厂产品；
 * 成员没有个人开关，完全跟随主号设置。判定按请求实时查库，切换即时生效。</p>
 */
@Service
@RequiredArgsConstructor
public class SharedCatalogService {

    private final CurrentUserService currentUserService;
    private final OfficeWorkspaceMapper workspaceMapper;
    private final OfficeCatalogAccess catalogAccess;

    /**
     * 解析当前用户请求主项目产品列表的 viewMode。
     *
     * <p>认证关闭（开发模式）、系统管理员、无工作区的平台内部账号默认全库（full）；
     * 工作区账号（主号与成员）一律跟随工作区级开关。</p>
     *
     * @return "full" 共享目录，"managed" 本厂归属，"none" 无目录权限
     */
    public String resolveViewMode() {
        if (!currentUserService.authEnabled()) {
            return "full";
        }
        OfficeUser user = currentUserService.currentUser();
        if (canViewSharedCatalog(user)) {
            return "full";
        }
        return catalogAccess.capabilities().managed() ? "managed" : "none";
    }

    /** 仅用于已核验项目访问权的外部成员，来源必须由项目记录解析。 */
    String projectViewMode(String workspaceId) {
        if (!StringUtils.hasText(workspaceId)) return "full";
        OfficeWorkspace workspace = workspaceMapper.selectById(workspaceId);
        if (workspace == null) return "none";
        if (Boolean.TRUE.equals(workspace.getSharedCatalogEnabled())) return "full";
        return catalogAccess.boundFactoryCode(workspaceId) == null ? "none" : "managed";
    }

    String externalProjectViewMode(String workspaceId) {
        var workspace = workspaceMapper.selectById(workspaceId);
        if (workspace == null || !"DEALER".equals(workspace.getWorkspaceType())) return "none";
        if (Boolean.TRUE.equals(workspace.getSharedCatalogEnabled())) return "full";
        return catalogAccess.boundFactoryCode(workspaceId) != null ? "managed" : "none";
    }

    /** 当前用户是否可见公共库（仅工作区级开关；成员无个人开关）。 */
    public boolean canViewSharedCatalog(OfficeUser user) {
        if (user == null || Boolean.TRUE.equals(user.getIsSystemAdmin())) {
            return true;
        }
        // 工作区级的门：仅约束归属工作区的账号；无工作区账号（管理员/内部账号）不受此限
        OfficeWorkspace workspace = user.getWorkspaceId() == null ? null
            : workspaceMapper.selectById(user.getWorkspaceId());
        return workspace == null || Boolean.TRUE.equals(workspace.getSharedCatalogEnabled());
    }

    /** 经销商主号切换工作区级公共库开关（即时生效，工作区全员受约束）。 */
    public void setWorkspaceSharedCatalog(boolean enabled) {
        OfficeUser user = currentUserService.currentUser();
        if (!"DEALER".equalsIgnoreCase(user.getRole())) {
            throw new AccessDeniedException("只有经销商主号可以切换公共库开关");
        }
        OfficeWorkspace workspace = user.getWorkspaceId() == null ? null
            : workspaceMapper.selectById(user.getWorkspaceId());
        if (workspace == null) {
            throw new BusinessException("当前账号未归属工作区");
        }
        workspace.setSharedCatalogEnabled(enabled);
        workspaceMapper.updateById(workspace);
    }

    /** 当前用户的公共库开关状态（前端回显用）。 */
    public SharedCatalogStatus currentStatus() {
        if (!currentUserService.authEnabled()) {
            return new SharedCatalogStatus(true, false, true);
        }
        OfficeUser user = currentUserService.currentUser();
        OfficeWorkspace workspace = user.getWorkspaceId() == null ? null
            : workspaceMapper.selectById(user.getWorkspaceId());
        boolean workspaceEnabled = workspace == null || Boolean.TRUE.equals(workspace.getSharedCatalogEnabled());
        boolean dealer = "DEALER".equalsIgnoreCase(user.getRole());
        return new SharedCatalogStatus(workspaceEnabled, dealer, workspaceEnabled || Boolean.TRUE.equals(user.getIsSystemAdmin()));
    }

    /**
     * 公共库开关状态。
     *
     * @param workspaceEnabled  工作区级开关（仅主号可切换，成员跟随）
     * @param dealer            当前用户是否经销商主号（可切换工作区级开关）
     * @param effectiveVisible  综合可见性（= 工作区级开关）
     */
    public record SharedCatalogStatus(boolean workspaceEnabled, boolean dealer, boolean effectiveVisible) {
    }
}

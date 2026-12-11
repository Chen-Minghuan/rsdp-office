package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.dto.DealerOversightGrants;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDealerOversightGrantMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

/** 经销商主号只控制本区的附加监管范围。监管设置不参与项目成员或操作权限判定。 */
@Service
@RequiredArgsConstructor
public class OfficeDealerOversightGrantService {
    private final CurrentUserService currentUser;
    private final OfficeWorkspaceMapper workspaces;
    private final OfficeDealerOversightGrantMapper grants;
    private final OfficeAuditService audit;

    @Transactional(readOnly = true)
    public DealerOversightGrants get() {
        return ownedGrants(false);
    }

    @Transactional
    public DealerOversightGrants update(DealerOversightGrants input) {
        DealerOversightGrants before = ownedGrants(true);
        if (input == null || input.businessEnabled() == null || input.financeEnabled() == null
                || input.version() == null || input.version() < 0 || !StringUtils.hasText(input.workspaceId())) {
            throw new BusinessException("请提供经销区、两项监管授权及当前版本");
        }
        if (!before.workspaceId().equals(input.workspaceId())) throw denied();
        if (!before.version().equals(input.version())) throw stale();
        if (before.equals(input)) return before;
        if (grants.save(input) != 1) throw stale();

        DealerOversightGrants after = new DealerOversightGrants(before.workspaceId(),
            input.businessEnabled(), input.financeEnabled(), before.version() + 1);
        audit.record("DEALER_OVERSIGHT_UPDATED", "WORKSPACE", before.workspaceId(),
            "before=" + before + "; after=" + after);
        return after;
    }

    private DealerOversightGrants ownedGrants(boolean write) {
        if (!currentUser.authEnabled()) throw denied();
        OfficeUser actor = currentUser.currentUser();
        if (actor == null || Boolean.TRUE.equals(actor.getIsSystemAdmin()) || !"DEALER".equals(actor.getRole())
                || !"active".equals(actor.getStatus()) || !StringUtils.hasText(actor.getWorkspaceId())) {
            throw denied();
        }
        // 两个标签页首次保存时授权行可能尚不存在。先锁工作区，再读版本，与工作区类型切换互斥。
        if (write) workspaces.lockWorkspaceType(actor.getWorkspaceId());
        DealerOversightGrants result = grants.forOwner(actor.getWorkspaceId(), actor.getUserId(), write);
        if (result == null) throw denied();
        return result;
    }

    private AccessDeniedException denied() {
        return new AccessDeniedException("仅本区经销商主号可管理监管授权");
    }

    private BusinessException stale() {
        return new BusinessException(409, "监管授权已变更，请重新加载后再确认");
    }
}

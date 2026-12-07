package com.rsdp.officeproduct.importer.office.product;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import com.rsdp.officeproduct.importer.office.service.CurrentUserService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1/office/admin/local-products")
@RequiredArgsConstructor
public class AdminLocalProductController {
    private final CurrentUserService users;
    private final OfficeWorkspaceMapper workspaces;
    private final LocalProductService products;
    private final LocalProductImportHistory history;

    @GetMapping
    public Result<LocalProductModels.Page> list(@RequestParam String workspaceId,
                                               @RequestParam(defaultValue = "1") int page,
                                               @RequestParam(defaultValue = "") String search) {
        return Result.ok(products.listInWorkspace(requireWorkspace(workspaceId), page, search, false));
    }

    @GetMapping("/{productId}")
    public Result<LocalProductModels.Detail> detail(@RequestParam String workspaceId, @PathVariable String productId) {
        return Result.ok(products.detailInWorkspace(requireWorkspace(workspaceId), productId, false));
    }

    @GetMapping("/images/{imageId}")
    public ResponseEntity<byte[]> image(@RequestParam String workspaceId, @PathVariable String imageId) {
        return LocalProductController.imageResponse(products.imageInWorkspace(requireWorkspace(workspaceId), imageId));
    }

    @GetMapping("/imports")
    public Result<LocalProductImportHistory.Page> imports(@RequestParam String workspaceId,
                                                         @RequestParam(defaultValue = "1") int page,
                                                         @RequestParam(defaultValue = "") String search) {
        return Result.ok(history.listInWorkspace(requireWorkspace(workspaceId), page, search));
    }

    @GetMapping("/imports/{importId}")
    public Result<LocalProductImportHistory.AdminDetail> importDetail(@RequestParam String workspaceId,
                                                                    @PathVariable UUID importId) {
        return Result.ok(history.detailInWorkspace(requireWorkspace(workspaceId), importId));
    }

    private String requireWorkspace(String workspaceId) {
        var user = users.currentUser();
        if (user == null || !Boolean.TRUE.equals(user.getIsSystemAdmin())) {
            throw new AccessDeniedException("只有系统管理员可以跨工作区查看商品");
        }
        if (workspaces.selectById(workspaceId) == null) throw new BusinessException(404, "工作区不存在");
        return workspaceId;
    }
}

package com.rsdp.officeproduct.importer.office.product;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.dto.response.CategoryDictDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import com.rsdp.officeproduct.importer.office.service.CurrentUserService;
import com.rsdp.officeproduct.importer.service.DictService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class LocalOfficeProductCatalog {
    private final LocalCatalogReader reader;
    private final CurrentUserService users;
    private final DictService dict;
    private Map<String, CategoryDictDto> categories = Map.of();
    private long nextCategoryFetch;

    public List<OfficeProductDto> list() {
        return rows(null, null);
    }

    public OfficeProductDto variant(String productReference, String variantReference) {
        if (!LocalProductReference.isLocal(productReference) || variantReference == null) return null;
        String variantId = LocalProductReference.isLocal(variantReference)
            ? LocalProductReference.productId(variantReference) : variantReference;
        return rows(LocalProductReference.productId(productReference), Set.of(variantId)).stream().findFirst().orElse(null);
    }

    public Map<String, OfficeProductDto> byVariantReferences(Set<String> references) {
        return byVariantReferences(references, ids -> rows(null, ids));
    }

    /** 按指定工作区取本地规格；管理员巡查其他工作区项目时按项目归属核价。 */
    public Map<String, OfficeProductDto> byVariantReferences(String workspaceId, Set<String> references) {
        return byVariantReferences(references, ids -> rows(LocalCatalogReader.Scope.catalog(workspaceId), null, ids));
    }

    private Map<String, OfficeProductDto> byVariantReferences(Set<String> references,
                                                             Function<Set<String>, List<OfficeProductDto>> load) {
        Set<String> ids = localIds(references);
        if (ids.isEmpty()) return Map.of();
        return load.apply(ids).stream()
            .collect(Collectors.toMap(OfficeProductDto::getId, Function.identity()));
    }

    private List<OfficeProductDto> rows(String productId, Set<String> variants) {
        var user = users.currentUser();
        if (user == null || user.getWorkspaceId() == null || user.getWorkspaceId().isBlank()) return List.of();
        return rows(LocalCatalogReader.Scope.forUser(user), productId, variants);
    }

    /** 调用者须先校验项目访问权限并从项目取得工作区，只传入已选的规格引用。 */
    public List<OfficeProductDto> selectedForWorkspace(String workspaceId, Set<String> variantReferences) {
        var scope = LocalCatalogReader.Scope.catalog(workspaceId);
        var ids = localIds(variantReferences);
        if (!scope.canRead() || ids.isEmpty()) return List.of();
        return rows(scope, null, ids);
    }

    /** 专供项目定价使用，不通过普通商品目录返回成本。 */
    public Map<String, BigDecimal> factoryPrices(String workspaceId, Set<String> variantReferences) {
        var scope = LocalCatalogReader.Scope.catalog(workspaceId);
        var ids = localIds(variantReferences);
        if (!scope.canRead() || ids.isEmpty()) return Map.of();
        return reader.factoryPrices(scope, ids);
    }

    private Set<String> localIds(Set<String> references) {
        return references.stream().filter(LocalProductReference::isLocal)
            .map(LocalProductReference::productId).collect(Collectors.toSet());
    }

    private List<OfficeProductDto> rows(LocalCatalogReader.Scope scope, String productId, Set<String> variants) {
        if (scope == null || !scope.canRead()) return List.of();
        var rows = reader.activeVariants(scope, productId, variants);
        if (rows.isEmpty()) return List.of();
        var dictionary = categories();
        return rows.stream().map(row -> {
            var product = row.product();
            product.setCategoryPath(categoryPath(row.categoryCode(), dictionary));
            return product;
        }).toList();
    }

    private synchronized Map<String, CategoryDictDto> categories() {
        long now = System.currentTimeMillis();
        if (now >= nextCategoryFetch) {
            try {
                categories = dict.listByType("category").stream()
                    .filter(item -> item.getDictCode() != null && item.getDictName() != null && !item.getDictName().isBlank())
                    .collect(Collectors.toUnmodifiableMap(CategoryDictDto::getDictCode, Function.identity(), (a, b) -> a));
                nextCategoryFetch = now + TimeUnit.MINUTES.toMillis(5);
            } catch (BusinessException | AccessDeniedException unavailable) {
                nextCategoryFetch = now + TimeUnit.SECONDS.toMillis(30);
            }
        }
        return categories;
    }

    private List<String> categoryPath(String code, Map<String, CategoryDictDto> dictionary) {
        List<String> path = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        while (code != null && seen.add(code)) {
            var category = dictionary.get(code);
            if (category == null) break;
            path.add(category.getDictName());
            code = category.getParentCode();
        }
        Collections.reverse(path);
        return path.isEmpty() && code != null ? List.of(code) : path;
    }
}

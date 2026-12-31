package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.*;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProductBundleMapper;
import com.rsdp.officeproduct.importer.office.product.LocalProductReference;
import com.rsdp.officeproduct.importer.office.product.LocalProductService;
import com.rsdp.officeproduct.importer.office.product.LocalProductModels.Detail;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashSet;
import java.util.List;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class OfficeProductBundleService {
    private static final int BUNDLE_LIMIT = 10;
    private final OfficeProductBundleMapper bundles;
    private final CurrentUserService users;
    private final OfficeProjectAccessService projectAccess;
    private final OfficeFavoriteService favoriteFolders;
    private final OfficeFavoriteTagService favoriteTags;
    private final OfficeService office;
    private final LocalProductService localProducts;
    private final ObjectMapper json;

    public List<Bundle> list() {
        var catalog = new CatalogLookup();
        String userId = userId();
        var favorites = favorites(userId);
        return bundles.list(userId).stream().map(this::decode).map(bundle -> withFavorites(bundle, favorites)).map(bundle -> new Bundle(
            bundle.bundleId(), bundle.name(), bundle.revision(), bundle.items().stream().map(item ->
                resolveItem(new Item(item.rspuId(), item.variantId(), item.quantity()), item, catalog)).toList(),
            bundle.personalFavorite(), bundle.projectFavoriteIds())).toList();
    }

    @org.springframework.transaction.annotation.Transactional
    public FavoriteState setFavorite(String bundleId, FavoriteSave request) {
        validId(bundleId);
        if (request == null || request.scope() == null || request.selected() == null) {
            throw new BusinessException("组合收藏状态无效");
        }
        String userId = userId();
        favoriteTags.lock(OfficeFavoriteTagService.BUNDLE, bundleId);
        if (bundles.findById(bundleId, userId) == null) throw new BusinessException("商品组合不存在");
        String scope = request.scope().strip().toUpperCase(java.util.Locale.ROOT);
        String projectId = "";
        if ("PROJECT".equals(scope)) {
            projectId = request.projectId() == null ? "" : request.projectId().strip();
            validId(projectId);
            projectAccess.requireMember(projectId);
        } else if (!"PERSONAL".equals(scope)) {
            throw new BusinessException("组合收藏类型无效");
        }
        if (request.selected()) bundles.addFavorite(bundleId, userId, scope, projectId);
        else {
            bundles.removeFavorite(bundleId, userId, scope, projectId);
            if ("PERSONAL".equals(scope)) {
                bundles.deleteFavoriteFolders(bundleId, userId);
                favoriteTags.remove(OfficeFavoriteTagService.BUNDLE, bundleId);
            }
        }
        return new FavoriteState(bundleId, scope, projectId, request.selected());
    }

    public List<String> listFavoriteFolderIds(String bundleId) {
        validId(bundleId);
        String userId = userId();
        if (bundles.findById(bundleId, userId) == null) throw new BusinessException("商品组合不存在");
        return bundles.listFavoriteFolderIds(bundleId, userId);
    }

    @org.springframework.transaction.annotation.Transactional
    public List<String> saveFavoriteFolders(String bundleId, List<String> folderIds) {
        validId(bundleId);
        String userId = userId();
        favoriteTags.lock(OfficeFavoriteTagService.BUNDLE, bundleId);
        if (bundles.findById(bundleId, userId) == null) throw new BusinessException("商品组合不存在");
        List<String> selected = favoriteFolders.requireOwnedFolderIds(folderIds);
        bundles.deleteFavoriteFolders(bundleId, userId);
        if (selected.isEmpty()) {
            bundles.removeFavorite(bundleId, userId, "PERSONAL", "");
            favoriteTags.remove(OfficeFavoriteTagService.BUNDLE, bundleId);
        } else {
            bundles.addFavorite(bundleId, userId, "PERSONAL", "");
            for (String folderId : selected) bundles.addFavoriteFolder(bundleId, userId, folderId);
        }
        return selected;
    }

    private List<OfficeProductBundleMapper.FavoriteRow> favorites(String userId) {
        var rows = bundles.listFavorites(userId);
        return rows == null ? List.of() : rows;
    }

    private Bundle withFavorites(Bundle bundle, List<OfficeProductBundleMapper.FavoriteRow> rows) {
        var matches = rows.stream().filter(row -> row.bundleId().equals(bundle.bundleId())).toList();
        boolean personal = matches.stream().anyMatch(row -> "PERSONAL".equals(row.scope()));
        var projects = matches.stream().filter(row -> "PROJECT".equals(row.scope()))
            .map(OfficeProductBundleMapper.FavoriteRow::projectId).distinct().toList();
        return new Bundle(bundle.bundleId(), bundle.name(), bundle.revision(), bundle.items(), personal, projects);
    }

    /** 一次列表/保存只查询被引用的商品，相同规格在多个组合中复用结果。 */
    private final class CatalogLookup {
        private final java.util.Map<String, Detail> local = new java.util.HashMap<>();
        private final java.util.Map<List<String>, OfficeProductDto> shared = new java.util.HashMap<>();

        Detail local(String productId) {
            return local.computeIfAbsent(productId, localProducts::detail);
        }

        OfficeProductDto shared(Item item) {
            var key = List.of(item.rspuId(), item.variantId());
            if (!shared.containsKey(key)) shared.put(key, office.currentProductVariant(item.rspuId(), item.variantId()));
            return shared.get(key);
        }
    }

    public Bundle requireOwned(String bundleId) {
        validId(bundleId);
        var row = bundles.findById(bundleId, userId());
        if (row == null) throw new BusinessException("商品组合不存在");
        return decode(row);
    }

    public String currentUserId() {
        return userId();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Bundle save(String bundleId, Save request) {
        validId(bundleId);
        if (request == null || request.name() == null || request.name().strip().isEmpty()
            || request.name().strip().length() > 100 || request.revision() < 0) throw new BusinessException("请填写有效的组合名称");
        String userId = userId();
        String name = request.name().strip();
        validateItems(request.items(), true);
        boolean creating = request.revision() == 0;
        var previousRow = creating ? null : bundles.findById(bundleId, userId);
        if (request.revision() > 0 && (previousRow == null || previousRow.revision() != request.revision())) {
            throw new BusinessException("商品组合已变化，请重新读取后编辑");
        }
        var previousItems = previousRow == null ? java.util.Map.<String, SavedItem>of() : decode(previousRow).items().stream()
            .collect(Collectors.toMap(OfficeProductBundleService::itemKey, item -> item, (a, b) -> a));
        var catalog = new CatalogLookup();
        List<SavedItem> items = request.items().stream().map(item -> resolveItem(item, previousItems.get(itemKey(item)), catalog)).toList();
        var row = new OfficeProductBundleMapper.Row(bundleId, userId, name, request.revision(), encode(items));
        if (creating) {
            bundles.lockCreation(userId);
            if (bundles.countForUser(userId) >= BUNDLE_LIMIT) throw bundleLimit();
        }
        int writes = creating ? bundles.create(row) : bundles.update(row);
        if (writes != 1) throw new BusinessException("商品组合已变化，请重新读取后编辑");
        return withFavorites(new Bundle(bundleId, name, request.revision() + 1, items, false, List.of()), favorites(userId));
    }

    private static BusinessException bundleLimit() {
        return new BusinessException(409, "最多创建" + BUNDLE_LIMIT + "个组合");
    }

    @org.springframework.transaction.annotation.Transactional
    public void delete(String bundleId, int revision) {
        validId(bundleId);
        if (bundles.delete(bundleId, userId(), revision) != 1) throw new BusinessException("商品组合已变化或不存在");
        favoriteTags.remove(OfficeFavoriteTagService.BUNDLE, bundleId);
    }

    private static String itemKey(SavedItem item) {
        return item.rspuId() + "\n" + item.variantId();
    }

    private static String itemKey(Item item) {
        return item.rspuId() + "\n" + item.variantId();
    }

    private SavedItem resolveItem(Item item, SavedItem previous, CatalogLookup catalog) {
        if (LocalProductReference.isLocal(item.rspuId())) {
            Detail detail;
            try {
                // detail 按当前会话工作区查询；权限失败不能回退到其他工作区的旧展示信息。
                detail = catalog.local(LocalProductReference.productId(item.rspuId()));
            } catch (BusinessException | AccessDeniedException unavailable) {
                if (previous == null) throw unavailable;
                return new SavedItem(item.rspuId(), item.variantId(), item.quantity(), null, null, null, false, null);
            }
            var variant = detail.variants().stream().filter(row -> item.variantId().equals(row.id())).findFirst().orElse(null);
            if (variant == null && previous == null) throw unavailableItem();
            String image = detail.images().isEmpty() ? null : LocalProductReference.imagePath(detail.images().get(0).id());
            return new SavedItem(item.rspuId(), item.variantId(), item.quantity(), detail.product().name(),
                variant == null ? previous.variant() : variant.name(), image, variant != null,
                variant == null ? null : variant.referencePrice());
        }
        OfficeProductDto product;
        try {
            product = catalog.shared(item);
        } catch (BusinessException unavailable) {
            if (previous == null) throw unavailable;
            product = null;
        }
        if (product == null) {
            if (previous == null) throw unavailableItem();
            return new SavedItem(item.rspuId(), item.variantId(), item.quantity(), previous.name(), previous.variant(), previous.imageUrl(), false, null);
        }
        var price = product.getPrice();
        return new SavedItem(item.rspuId(), item.variantId(), item.quantity(), product.getName(), product.getVariant(), product.getImageUrl(),
            true, price != null && price.signum() > 0 ? price : null);
    }

    private BusinessException unavailableItem() {
        return new BusinessException("组合中有商品变体不可用，请移除或替换后再保存");
    }

    static void validateItems(List<Item> items, boolean allowEmpty) {
        if (items == null || (!allowEmpty && items.isEmpty()) || items.size() > 50) throw new BusinessException("商品组合明细数量无效");
        var keys = new HashSet<List<String>>();
        int total = 0;
        for (Item item : items) {
            if (item == null) throw new BusinessException("商品组合有无效商品");
            validId(LocalProductReference.isLocal(item.rspuId()) ? LocalProductReference.productId(item.rspuId()) : item.rspuId());
            validId(item.variantId());
            if (item.quantity() < 1 || item.quantity() > 200 || !keys.add(List.of(item.rspuId(), item.variantId()))) {
                throw new BusinessException("组合商品重复或数量无效");
            }
            total += item.quantity();
        }
        if (total > 200) throw new BusinessException("每次最多处理 200 件商品");
    }

    private static void validId(String value) {
        if (value == null || !value.matches("[A-Za-z0-9_-]{1,64}")) throw new BusinessException("商品或组合 ID 无效");
    }

    private String userId() {
        var user = users.currentUser();
        if (user != null) return user.getUserId();
        if (users.authEnabled()) throw new AccessDeniedException("请先登录");
        return users.ensureLocalFavoriteUser();
    }

    private Bundle decode(OfficeProductBundleMapper.Row row) {
        try {
            return new Bundle(row.bundleId(), row.name(), row.revision(),
                json.readValue(row.itemsJson(), new TypeReference<List<SavedItem>>() {}), false, List.of());
        } catch (JsonProcessingException error) {
            throw new BusinessException("无法读取商品组合");
        }
    }

    private String encode(List<SavedItem> items) {
        // 展示价随目录变化，每次读取时解析，不写入组合快照。
        var snapshots = items.stream().map(item -> new SavedItem(item.rspuId(), item.variantId(), item.quantity(),
            item.name(), item.variant(), item.imageUrl(), item.available(), null)).toList();
        try { return json.writeValueAsString(snapshots); }
        catch (JsonProcessingException error) { throw new BusinessException("无法保存商品组合"); }
    }
}

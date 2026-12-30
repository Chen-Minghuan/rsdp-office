package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.mapper.OfficeFavoriteItemMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeFavoriteTagMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProductBundleMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;

@Service
@RequiredArgsConstructor
public class OfficeFavoriteTagService {
    public static final String PRODUCT = "PRODUCT";
    public static final String BUNDLE = "BUNDLE";
    public record FavoriteTags(String itemType, String itemId, List<String> tags) {}

    private final CurrentUserService users;
    private final OfficeFavoriteTagMapper tags;
    private final OfficeFavoriteItemMapper favoriteItems;
    private final OfficeProductBundleMapper bundles;

    public List<FavoriteTags> list() {
        String userId = userId();
        var grouped = new LinkedHashMap<String, List<String>>();
        for (var row : tags.list(userId)) {
            grouped.computeIfAbsent(key(row.itemType(), row.itemId()), ignored -> new ArrayList<>()).add(row.tag());
        }
        return grouped.entrySet().stream().map(entry -> {
            int separator = entry.getKey().indexOf('\n');
            return new FavoriteTags(entry.getKey().substring(0, separator), entry.getKey().substring(separator + 1), entry.getValue());
        }).toList();
    }

    @Transactional
    public FavoriteTags save(String itemType, String itemId, List<String> requested) {
        String type = validType(itemType);
        String id = validId(itemId);
        String userId = userId();
        lock(type, id);
        requireFavorite(userId, type, id);
        List<String> normalized = normalize(requested);
        tags.delete(userId, type, id);
        for (String tag : normalized) tags.add(userId, type, id, tag);
        return new FavoriteTags(type, id, normalized);
    }

    @Transactional
    public void remove(String itemType, String itemId) {
        String type = validType(itemType);
        String id = validId(itemId);
        String userId = userId();
        lock(type, id);
        tags.delete(userId, type, id);
    }

    @Transactional
    public void lock(String itemType, String itemId) {
        String type = validType(itemType);
        String id = validId(itemId);
        if (PRODUCT.equals(type)) favoriteItems.lockProduct(userId(), id);
        else tags.lock(userId(), type, id);
    }

    @Transactional
    public void removeOrphanedProducts() {
        tags.deleteOrphanedProducts(userId());
    }

    private void requireFavorite(String userId, String type, String itemId) {
        boolean favorite = PRODUCT.equals(type)
            ? favoriteItems.findByUserId(userId).stream().anyMatch(item -> itemId.equals(item.getRspuId()))
            : bundles.listFavorites(userId).stream().anyMatch(row -> itemId.equals(row.bundleId()) && "PERSONAL".equals(row.scope()));
        if (!favorite) throw new BusinessException("请先加入个人收藏，再编辑标签");
    }

    private List<String> normalize(List<String> requested) {
        if (requested == null) throw new BusinessException("标签列表不能为空");
        var normalized = new LinkedHashSet<String>();
        for (String value : requested) {
            String tag = value == null ? "" : value.trim();
            if (tag.isEmpty()) continue;
            if (tag.length() > 30) throw new BusinessException("单个标签不能超过30个字符");
            normalized.add(tag);
        }
        if (normalized.size() > 20) throw new BusinessException("每个收藏最多设置20个标签");
        return List.copyOf(normalized);
    }

    private String validType(String itemType) {
        String type = itemType == null ? "" : itemType.trim().toUpperCase(Locale.ROOT);
        if (!PRODUCT.equals(type) && !BUNDLE.equals(type)) throw new BusinessException("收藏标签类型无效");
        return type;
    }

    private String validId(String itemId) {
        if (!StringUtils.hasText(itemId) || itemId.trim().length() > 128) throw new BusinessException("收藏条目无效");
        return itemId.trim();
    }

    private String userId() {
        if (!users.authEnabled()) return users.ensureLocalFavoriteUser();
        OfficeUser user = users.currentUser();
        if (user == null || !StringUtils.hasText(user.getUserId())) throw new AccessDeniedException("请先登录");
        return user.getUserId();
    }

    private String key(String type, String id) {
        return type + "\n" + id;
    }
}

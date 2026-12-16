package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.CartItemDto;
import org.springframework.util.StringUtils;

import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

final class OfficeCanvasCartPolicy {
    private OfficeCanvasCartPolicy() {}

    record Change(List<String> removed, Set<String> addedIds, List<CartItemDto> written, List<CartItemDto> cart) {}

    static Change plan(String floorId, List<CartItemDto> persisted, List<CartItemDto> previousCart,
                       List<CartItemDto> cart, JsonNode previousObjects, JsonNode objects) {
        var current = index(floorId, persisted);
        if (!current.equals(index(floorId, previousCart))) {
            throw new BusinessException(409, "选品清单已变化，请刷新后重试");
        }
        var next = index(floorId, cart);
        var removed = current.keySet().stream().filter(id -> !next.containsKey(id)).toList();
        var written = next.values().stream().filter(row -> !row.equals(current.get(row.getLineId()))).toList();
        var zones = zoneIds(objects);
        var deletedZones = zoneIds(previousObjects);
        deletedZones.removeAll(zones);
        if (next.values().stream().anyMatch(row -> deletedZones.contains(row.getZoneId()))) {
            throw new BusinessException("已删除空间仍有选品，请重新操作");
        }
        var changedIds = new HashSet<>(removed);
        for (CartItemDto row : written) {
            if (!StringUtils.hasText(row.getProductId()) || row.getProductId().length() > 64
                || row.getQty() == null || row.getQty() <= 0
                || row.getZoneName().length() > 255 || row.getZoneId() != null && !zones.contains(row.getZoneId())) {
                throw new BusinessException("选品数量、商品或空间归属无效");
            }
            changedIds.add(row.getLineId());
        }
        var previousBindings = new HashMap<String, String>();
        for (JsonNode item : previousObjects) {
            if ("furniture".equals(item.path("kind").asText())) {
                previousBindings.put(item.path("id").asText(), item.path("productSelection").path("cartLineId").asText());
            }
        }
        var used = new HashMap<String, Integer>();
        for (JsonNode item : objects) {
            if (deletedZones.contains(item.path("zoneId").asText())) {
                throw new BusinessException("已删除空间仍有关联对象，请重新操作");
            }
            if (!"furniture".equals(item.path("kind").asText())) continue;
            String lineId = item.path("productSelection").path("cartLineId").asText();
            String previousLineId = previousBindings.get(item.path("id").asText());
            if (!changedIds.contains(lineId) && Objects.equals(lineId, previousLineId)) continue;
            if (lineId.isEmpty() && (previousLineId == null || !changedIds.contains(previousLineId))) continue;
            CartItemDto row = next.get(lineId);
            if (row == null || !Objects.equals(row.getZoneId(), item.path("zoneId").asText())
                || !Objects.equals(row.getProductId(), item.path("productId").asText())
                || row.getQty() == null || used.merge(lineId, 1, Integer::sum) > row.getQty()) {
                throw new BusinessException("保留家具与选品清单不一致，请重新操作");
            }
        }
        var addedIds = new HashSet<>(next.keySet());
        addedIds.removeAll(current.keySet());
        return new Change(removed, addedIds, written, List.copyOf(next.values()));
    }

    private static Set<String> zoneIds(JsonNode objects) {
        var zones = new HashSet<String>();
        for (JsonNode item : objects) {
            if ("zone".equals(item.path("kind").asText())) zones.add(item.path("id").asText());
        }
        return zones;
    }

    private static Map<String, CartItemDto> index(String floorId, List<CartItemDto> rows) {
        if (rows == null) throw new BusinessException("缺少选品清单版本");
        var result = new LinkedHashMap<String, CartItemDto>();
        for (CartItemDto row : rows) {
            if (row == null || !StringUtils.hasText(row.getLineId()) || row.getLineId().length() > 64
                || row.getProjectId() != null && !floorId.equals(row.getProjectId())) {
                throw new BusinessException("选品行无效");
            }
            var normalized = new CartItemDto();
            normalized.setLineId(row.getLineId());
            normalized.setProjectId(floorId);
            normalized.setZoneId(StringUtils.hasText(row.getZoneId()) ? row.getZoneId() : null);
            normalized.setZoneName(Objects.toString(row.getZoneName(), ""));
            normalized.setProductId(row.getProductId());
            normalized.setQty(row.getQty());
            if (result.putIfAbsent(normalized.getLineId(), normalized) != null) throw new BusinessException("选品行重复");
        }
        return result;
    }
}

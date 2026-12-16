package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

/**
 * 空间清空的服务端规则：移除空间内的家具和附属对象，并清掉会继续参与排版的设施数据。
 * 空间几何与其他空间保持不变，空间复核凭据由复核流程处理，这里不替用户重新确认。
 */
public final class OfficeSpaceContentClearPolicy {
    private OfficeSpaceContentClearPolicy() {}

    /** 直接修改传入的可变画布数组；找不到目标空间时返回 false，且不改动画布。 */
    public static boolean clear(ArrayNode objects, String zoneId) {
        ObjectNode target = null;
        for (JsonNode node : objects) {
            if (node instanceof ObjectNode object && "zone".equals(node.path("kind").asText())
                && zoneId.equals(node.path("id").asText())) {
                target = object;
                break;
            }
        }
        if (target == null) return false;

        for (int i = objects.size() - 1; i >= 0; i--) {
            JsonNode node = objects.get(i);
            if (!"zone".equals(node.path("kind").asText()) && zoneId.equals(node.path("zoneId").asText())) {
                objects.remove(i);
            }
        }
        target.set("obstacles", objects.arrayNode());
        target.set("layoutRegions", objects.arrayNode());
        target.set("facilities", objects.arrayNode());
        if (target.path("layoutPreferences").isObject()
            && target.get("layoutPreferences") instanceof ObjectNode preferences) {
            preferences.set("channels", objects.arrayNode());
            if (preferences.has("exclusions")) preferences.set("exclusions", objects.arrayNode());
        }
        target.put("confirmed", false);
        target.remove("confirmedAt");
        return true;
    }
}

package com.rsdp.officeproduct.importer.service.spatial;

import com.fasterxml.jackson.databind.node.ObjectNode;

/** 将早期草稿和模板中的分类投影到当前展示字段。 */
public final class SpaceCategoryCompatibility {
    private SpaceCategoryCompatibility() {}

    public static void normalize(ObjectNode space) {
        if (!space.has("spaceCategory") && !space.has("spaceCategoryGeneration")) return;
        String name = space.path("spaceCategory").asText("").strip();
        if (space.path("displayCategory").asText("").isBlank() && !name.isEmpty()
            && name.codePointCount(0, name.length()) <= 40 && name.codePoints().noneMatch(Character::isISOControl)) {
            space.put("displayCategory", "CUSTOM:" + name);
            String generation = space.path("spaceCategoryGeneration").asText("");
            if (generation.isBlank()) space.remove("displayCategoryGeneration");
            else space.put("displayCategoryGeneration", generation);
        }
        space.remove("spaceCategory");
        space.remove("spaceCategoryGeneration");
    }
}

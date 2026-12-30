package com.rsdp.officeproduct.importer.service.prompt;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class PromptBundleTest {
    private final PromptBundle prompts = new PromptBundle("prompts/render/render-text.properties");

    @Test void loadsUtf8ParametersAndEscapedNewlinesFromClasspath() {
        assertEquals("生成照片级写实的3D室内效果图，不重新规划布局。", prompts.get("task.suffix"));
        assertEquals("图2为商品参考板，只提供对应P商品的外观，不决定数量、位置、机位或摆放朝向。",
            prompts.get("image.productBoards", "图2"));
        assertEquals("每个F对应一件独立家具，原位生成一次。\n", prompts.get("furniture.instances"));
    }

    @Test void rejectsMissingPromptKeys() {
        var failure = assertThrows(IllegalStateException.class, () -> prompts.get("missing.key"));
        assertTrue(failure.getMessage().contains("missing.key"));
    }
}

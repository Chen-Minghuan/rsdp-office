package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.service.RenderGenerationImages.ImageRole;
import com.rsdp.officeproduct.importer.office.service.RenderProductReferences.ProductBoard;
import com.rsdp.officeproduct.importer.service.DashScopeImageModel;
import com.rsdp.officeproduct.importer.service.render.OpenAiImageModel;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.PromptProtocol;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import static com.rsdp.officeproduct.importer.office.service.RenderGenerationImages.ImageRole.*;
import static com.rsdp.officeproduct.importer.office.service.RenderPromptMode.*;
import static org.junit.jupiter.api.Assertions.*;

class RenderPromptCompilerTest {
    private static final JsonNodeFactory JSON = JsonNodeFactory.instance;
    private final ObjectNode scene = RenderSpatialControlTest.meetingScene(new ObjectMapper());

    static RenderImagePrompt technicalImages() {
        var images = images(CLEAN_GUIDE, CLEAN_PLAN);
        images.addBoard(0, "board", new byte[]{3});
        return new RenderImagePrompt(images.references());
    }

    private static RenderGenerationImages images(ImageRole... roles) {
        var images = new RenderGenerationImages();
        for (var role : roles) images.add(role, role.name(), new byte[]{(byte) role.ordinal()});
        return images;
    }

    private static List<ProductBoard> boards(ObjectNode scene) {
        var groups = new ArrayList<JsonNode>();
        RenderFurnitureBindings.from(scene).selectedProducts().forEach((ref, items) -> groups.add(JSON.objectNode()
            .put("referenceId", ref).put("productId", items.getFirst().productId()).put("name", "会议家具")
            .put("variant", "橡木").put("usedImageCount", 2)));
        return groups.isEmpty() ? List.of() : List.of(new ProductBoard(new byte[]{8}, groups));
    }

    private static RenderPromptContext context(ObjectNode scene, RenderPromptMode mode, String view, String instructions,
            RenderGenerationImages images, List<ProductBoard> boards, PromptProtocol protocol) {
        return context(scene, mode, view, instructions, images, boards, protocol, false);
    }

    private static RenderPromptContext context(ObjectNode scene, RenderPromptMode mode, String view, String instructions,
            RenderGenerationImages images, List<ProductBoard> boards, PromptProtocol protocol, boolean orientation) {
        var bindings = RenderFurnitureBindings.from(scene);
        return new RenderPromptContext(mode, view, "现代简约", instructions, scene, bindings,
            new RenderLayoutContext.Prepared(JSON.objectNode().put("openingsKnown", true)),
            new RenderProductReferences.Prepared(boards, JSON.objectNode()), RenderSpatialControl.prepare(scene, bindings),
            images.references(), protocol, orientation, null);
    }

    static String compileScene(ObjectNode scene, RenderPromptMode mode, String view, String instructions) {
        var images = mode == FIXED_SCENE ? images(THREE_SCENE, SEMANTIC_PLAN) : images(CLEAN_GUIDE, CLEAN_PLAN);
        var products = boards(scene);
        if (!products.isEmpty()) images.addBoard(0, "board", products.getFirst().bytes());
        return RenderPromptCompiler.compile(context(scene, mode, view, instructions, images, products, PromptProtocol.NATIVE)).prompt();
    }

    @Test void reorderedTechnicalImagesKeepBoardGroupsCoordinatesAndUserTextAligned() {
        var groups = boards(scene).getFirst().groups();
        var products = List.of(new ProductBoard(new byte[]{9}, groups.subList(0, 1)), new ProductBoard(new byte[]{8}, groups.subList(1, 3)));
        var images = images(CLEAN_PLAN);
        images.addBoard(1, "second", products.get(1).bytes());
        images.add(CLEAN_GUIDE, "guide", new byte[]{7});
        images.addBoard(0, "first", products.getFirst().bytes());
        var compiled = RenderPromptCompiler.compile(context(scene, TECHNICAL, "ISOMETRIC", "图1偏暖，图3偏冷",
            images, products, new DashScopeImageModel.Factory(null).promptProtocol()));
        String prompt = compiled.prompt();
        assertTrue(prompt.contains("图3为无文字的45度") && prompt.contains("图1为同一空间的无文字平面控制图"));
        assertTrue(prompt.contains("图1平面图和图3白模") && prompt.contains("图3已按人工标注"));
        assertTrue(prompt.contains("图1偏暖，图3偏冷"));
        assertTrue(prompt.contains("图4第1个商品组包含 2 个同款商品视角（不代表多件家具），该商品外观使用数量为6件。该商品组 → F1→P1"));
        assertTrue(prompt.contains("图2第1个商品组包含 2 个同款商品视角（不代表多件家具），该商品外观使用数量为1件。该商品组 → F2→P2"));
        assertTrue(prompt.contains("图2第2个商品组"));
        assertFalse(prompt.contains("后续商品参考板"));
        assertEquals(List.of("CLEAN_PLAN", "PRODUCT_BOARD", "CLEAN_GUIDE", "PRODUCT_BOARD"), images.manifest().findValuesAsText("role"));
        assertArrayEquals(products.getFirst().bytes(), images.bytes().getLast());
        assertTrue(compiled.negativePrompt().contains("规格表") && compiled.negativePrompt().contains("多视图拼贴"));
        assertFalse(prompt.contains("输出画面比例"));
    }

    @Test void conciseWithoutPlanNumbersTheBoardAndOmitsMissingVisualProfiles() {
        var images = images(CLEAN_GUIDE);
        images.addBoard(0, "products", new byte[]{8});
        var prompt = RenderPromptCompiler.compile(context(scene, CONCISE, "AUTO", "", images, boards(scene), PromptProtocol.NATIVE)).prompt();
        assertTrue(prompt.contains("图2为商品参考板"));
        assertFalse(prompt.contains("图3") || prompt.contains("商品视觉档案") || prompt.contains("P1商品外观："));
        assertTrue(prompt.contains("自行选择最能展示"));
    }

    @Test void preserveAndDecoratedPromptsUseActualCameraAndBindingNumbers() {
        var preserve = images(INSTANCE_LAYOUT_GUIDE, THREE_SCENE);
        preserve.addBoard(0, "products", new byte[]{8});
        var prompt = RenderPromptCompiler.compile(context(scene, PRESERVE_LAYOUT, "AUTO", "", preserve, boards(scene), PromptProtocol.NATIVE)).prompt();
        assertEquals(1, prompt.split("# 固定排版约束", -1).length - 1);
        assertTrue(prompt.contains("以图2为固定机位") && prompt.contains("图1左侧是图2") && prompt.contains("逐个把图3的指定款式覆盖到图2"));
        var decor = images(DECORATED_THREE_SCENE);
        decor.addBoard(0, "products", new byte[]{8});
        decor.add(FURNITURE_BINDING_GUIDE, "binding", new byte[]{6});
        var decorated = RenderPromptCompiler.compile(context(scene, DECOR_PRODUCTS, "AUTO", "", decor, boards(scene), PromptProtocol.NATIVE)).prompt();
        assertTrue(decorated.contains("图3与图1使用相同机位") && decorated.contains("图2为商品参考板"));
        assertTrue(decorated.contains("会议家具（橡木）") && decorated.contains("按图3的实例编号"));
        assertThrows(BusinessException.class, () -> RenderPromptCompiler.compile(
            context(scene, DECOR_PRODUCTS, "AUTO", "", decor, boards(scene), PromptProtocol.NATIVE, true)));
        var reordered = images(DECORATED_THREE_SCENE, SEMANTIC_PLAN, FURNITURE_BINDING_GUIDE);
        reordered.addBoard(0, "products", new byte[]{8});
        var oriented = RenderPromptCompiler.compile(context(scene, DECOR_PRODUCTS, "AUTO", "", reordered, boards(scene), PromptProtocol.NATIVE, true)).prompt();
        assertTrue(oriented.contains("图2是当前空间的俯视平面核对图") && oriented.contains("图4中的商品拍摄角度"));
    }

    @Test void aspectIsAddedExactlyOnceBeforeCheckingFinalUnicodeLength() {
        var protocol = new OpenAiImageModel.Factory(null).promptProtocol();
        var refs = images(DECORATED_THREE_SCENE).references();
        String prompt = RenderPromptCompiler.compile(RenderPromptContext.decoration(scene, "柔和自然光", refs, protocol)).prompt();
        assertTrue(prompt.contains("保持图中 9 件家具"));
        assertEquals(1, prompt.split("柔和自然光", -1).length - 1);
        assertEquals(1, prompt.split("输出画面比例：横向 3:2。", -1).length - 1);
        String exact = "柔和自然光" + "🌿".repeat(32_000 - prompt.codePointCount(0, prompt.length()));
        var result = RenderPromptCompiler.compile(RenderPromptContext.decoration(scene, exact, refs, protocol));
        assertNull(result.negativePrompt());
        assertThrows(BusinessException.class, () -> RenderPromptCompiler.compile(RenderPromptContext.decoration(scene, exact + "多", refs, protocol)));
    }

    @Test void rejectsMissingOrConflictingRolesAndIncompleteBoardMapping() {
        for (var images : List.of(images(CLEAN_GUIDE), images(CLEAN_PLAN, CLEAN_PLAN), images(THREE_SCENE, SEMANTIC_PLAN))) {
            images.addBoard(0, "products", new byte[]{8});
            assertThrows(BusinessException.class, () -> RenderPromptCompiler.compile(context(scene, TECHNICAL, "AUTO", "", images, boards(scene), PromptProtocol.NATIVE)));
        }
        var missing = images(CLEAN_GUIDE, CLEAN_PLAN);
        assertThrows(BusinessException.class, () -> RenderPromptCompiler.compile(context(scene, TECHNICAL, "AUTO", "", missing, boards(scene), PromptProtocol.NATIVE)));
        missing.addBoard(0, "products", new byte[]{8});
        var partial = List.of(new ProductBoard(new byte[]{8}, boards(scene).getFirst().groups().subList(0, 1)));
        assertThrows(BusinessException.class, () -> RenderPromptCompiler.compile(context(scene, TECHNICAL, "AUTO", "", missing, partial, PromptProtocol.NATIVE)));
        assertThrows(BusinessException.class, () -> RenderPromptCompiler.compile(RenderPromptContext.decoration(scene, "", missing.references(), PromptProtocol.NATIVE)));
    }
}

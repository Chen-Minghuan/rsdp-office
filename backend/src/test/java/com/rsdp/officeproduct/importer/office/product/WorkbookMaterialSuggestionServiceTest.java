package com.rsdp.officeproduct.importer.office.product;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.service.QwenVisionClient;
import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class WorkbookMaterialSuggestionServiceTest {
    final LocalProductService products = mock(LocalProductService.class);
    final WorkbookPreviewCache cache = mock(WorkbookPreviewCache.class);
    final QwenVisionClient qwen = mock(QwenVisionClient.class);
    final ObjectMapper json = new ObjectMapper();
    final WorkbookMaterialSuggestionService service = new WorkbookMaterialSuggestionService(products, cache, qwen, json);
    final UUID previewId = UUID.randomUUID();

    WorkbookMaterialSuggestionService.Request request(String description, String image) {
        return new WorkbookMaterialSuggestionService.Request(previewId, "延伸位职员台", "12FWS202", description, image);
    }

    String term(String material, String evidence, String source) {
        return "{\"term\":\"" + material + "\",\"evidence\":\"" + evidence
            + "\",\"source\":\"" + source + "\",\"scope\":\"CURRENT_VARIANT\",\"confidence\":\"HIGH\"}";
    }

    void image() throws Exception {
        var actor = new OfficeUser(); actor.setWorkspaceId("W"); actor.setUserId("U");
        when(products.requireWriter()).thenReturn(actor);
        var output = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(16, 16, BufferedImage.TYPE_INT_RGB), "png", output);
        when(cache.read(previewId, "IMG", actor)).thenReturn(new LocalProductModels.ImageInput("IMG", "image/png", output.toByteArray()));
    }

    @Test void visualEvidenceNeverBecomesVerifiedFullComposition() throws Exception {
        image();
        when(qwen.understandProduct(anyString(), anyString(), anyList())).thenReturn(json.readTree(
            "{\"terms\":[" + term("板材", "平整木纹桌面", "VISUAL") + "," + term("金属", "外露金属管支架", "VISUAL")
                + "," + term("高密度中纤板", "桌面", "VISUAL") + "],\"complete\":true}"));
        var result = service.suggest(request("", "IMG"));
        assertEquals("金属", result.material());
        assertEquals("IMAGE_ESTIMATE", result.basis());
        assertTrue(result.requiresReview());
        verify(cache).read(eq(previewId), eq("IMG"), any());
        verify(qwen, never()).suggestProductImport(anyString(), any());
    }

    @Test void textIsExtractedAndNormalizedBeforeAnyImageUse() throws Exception {
        when(qwen.suggestProductImport(anyString(), any())).thenReturn(json.readTree(
            "{\"terms\":[" + term("钢板", "钢脚采用钢板", "SOURCE_TEXT") + "," + term("MDF", "桌屏采用MDF", "SOURCE_TEXT")
                + "],\"complete\":true}"));
        var result = service.suggest(request("钢脚采用钢板，桌屏采用MDF。", "IMG"));
        assertEquals("钢板、中密度纤维板", result.material());
        assertEquals("SOURCE_TEXT", result.basis());
        assertFalse(result.requiresReview());
        verifyNoInteractions(cache);
        verify(qwen, never()).understandProduct(anyString(), anyString(), anyList());
    }

    @Test void absentMaterialAndPlaceholderEnterImageAiAndAcceptCompleteSupportedClasses() throws Exception {
        image();
        when(qwen.suggestProductImport(anyString(), any())).thenReturn(json.readTree("{\"terms\":[],\"complete\":false}"));
        when(qwen.understandProduct(anyString(), anyString(), anyList())).thenReturn(json.readTree(
            "{\"terms\":[" + term("板材", "台面断面可见层压结构，边缘有独立封边", "VISUAL") + ","
                + term("金属", "外露金属管支架及焊接节点", "VISUAL") + "],\"complete\":true}"));
        var result = service.suggest(new WorkbookMaterialSuggestionService.Request(previewId, "办公桌", "M",
            "雾山核桃+液态银，吸塑工艺", "IMG", "OF", "标准", "1400x700x750", "雾山核桃", "未标注"));
        assertEquals("板材、金属", result.material());
        assertEquals("IMAGE_ESTIMATE", result.basis());
        assertFalse(result.requiresReview(), "有依据的完整高置信度图片结果不再一律待核对");
        var ordered = inOrder(qwen);
        ordered.verify(qwen).suggestProductImport(anyString(), any());
        ordered.verify(qwen).understandProduct(anyString(), contains("1400x700x750"), anyList());
    }

    @Test void textFailureFallsBackToImageAndPartialImageStillRequiresReview() throws Exception {
        image();
        when(qwen.suggestProductImport(anyString(), any())).thenThrow(new BusinessException("文字识别暂不可用"));
        when(qwen.understandProduct(anyString(), anyString(), anyList())).thenReturn(json.readTree(
            "{\"terms\":[" + term("金属", "外露金属管支架", "VISUAL") + "],\"complete\":false}"));
        var result = service.suggest(request("木纹色，吸塑工艺", "IMG"));
        assertEquals("金属", result.material());
        assertTrue(result.requiresReview());
        assertThrows(BusinessException.class, () -> service.suggest(request("木纹色，吸塑工艺", null)));
    }

    @Test void lowConfidenceImageRemainsUnknown() throws Exception {
        image();
        when(qwen.understandProduct(anyString(), anyString(), anyList())).thenReturn(json.readTree(
            "{\"terms\":[" + term("金属", "外露支架", "VISUAL").replace("HIGH", "LOW") + "],\"complete\":true}"));
        assertEquals("UNKNOWN", service.suggest(request("", "IMG")).basis());
    }

    @Test void explicitColumnWinsWithoutModelAndKeepsWoodDistinctions() {
        var request = new WorkbookMaterialSuggestionService.Request(previewId, "桌", "M", "桌面为岩板", "IMG", "OF", "标准", "1200x600", "胡桃色", "木皮、颗粒板、MDF");
        var result = service.suggest(request);
        assertEquals("木皮、刨花板、中密度纤维板", result.material());
        assertFalse(result.requiresReview());
        verifyNoInteractions(cache, qwen);
    }

    @Test void rejectsOtherVariantsAndUnquotedOrNegatedMaterials() throws Exception {
        when(qwen.suggestProductImport(anyString(), any())).thenReturn(json.readTree(
            "{\"terms\":[" + term("真皮", "皮款：真皮", "SOURCE_TEXT") + "," + term("网布", "网布款：网布", "SOURCE_TEXT")
            + "," + term("实木", "实木", "SOURCE_TEXT") + "],\"complete\":true}"));
        var result = service.suggest(new WorkbookMaterialSuggestionService.Request(previewId, "办公椅", "M",
            "网布款：网布，皮款：真皮；不是实木", null, "CH", "网布款", "600x600", "黑色", null));
        assertEquals("网布", result.material());
        assertTrue(result.requiresReview(), "有跨规格或否定材质被拒绝时不能标为齐全");
        verify(qwen).suggestProductImport(anyString(), argThat(node -> !node.path("description").asText().contains("皮款")));
    }

    @Test void partialTextAndLowConfidenceStayInReview() throws Exception {
        when(qwen.suggestProductImport(anyString(), any())).thenReturn(json.readTree(
            "{\"terms\":[" + term("钢板", "支架采用钢板", "SOURCE_TEXT") + "],\"complete\":false}"));
        assertTrue(service.suggest(request("支架采用钢板，台面未注明。", null)).requiresReview());
        when(qwen.suggestProductImport(anyString(), any())).thenReturn(json.readTree(
            "{\"terms\":[" + term("钢板", "支架采用钢板", "SOURCE_TEXT").replace("HIGH", "LOW") + "],\"complete\":true}"));
        assertEquals("UNKNOWN", service.suggest(request("支架采用钢板", null)).basis());
    }

    @Test void clearImageTextCanFillMaterialWithoutGuessingSubstrate() throws Exception {
        image();
        when(qwen.understandProduct(anyString(), anyString(), anyList())).thenReturn(json.readTree(
            "{\"terms\":[" + term("颗粒板", "台面采用颗粒板", "IMAGE_TEXT") + "],\"complete\":true}"));
        var result = service.suggest(request("", "IMG"));
        assertEquals("刨花板", result.material());
        assertEquals("IMAGE_TEXT", result.basis());
        assertFalse(result.requiresReview());
    }

    @Test void noEvidenceLeavesMaterialUnknownWithoutCallingModel() {
        var result = service.suggest(request("", null));
        assertEquals("UNKNOWN", result.basis());
        assertTrue(result.material().isEmpty());
        verifyNoInteractions(cache, qwen);
    }

    @Test void permissionAndExpiredOrForeignPreviewAreCheckedBeforeModelCall() {
        when(products.requireWriter()).thenThrow(new AccessDeniedException("无录入权限"));
        assertThrows(AccessDeniedException.class, () -> service.suggest(request("", "IMG")));
        verifyNoInteractions(cache, qwen);
        reset(products);
        when(cache.read(eq(previewId), eq("IMG"), any())).thenThrow(new BusinessException(404, "预览不存在"));
        assertThrows(BusinessException.class, () -> service.suggest(request("", "IMG")));
        verifyNoInteractions(qwen);
    }

    @Test void malformedInputAndModelResponseAreRejected() throws Exception {
        assertThrows(BusinessException.class, () -> service.suggest(null));
        assertThrows(BusinessException.class, () -> service.suggest(new WorkbookMaterialSuggestionService.Request(null, "商品", "M", "", "IMG")));
        when(qwen.suggestProductImport(anyString(), any())).thenReturn(json.readTree("{\"terms\":\"钢板\"}"));
        assertThrows(BusinessException.class, () -> service.suggest(request("钢板", null)));
    }
}

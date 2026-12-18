package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RequirementsSummaryProperties;
import com.rsdp.officeproduct.importer.office.dto.OfficeDecisionAnswerDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeCanvas;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.entity.OfficeRequirementAttachment;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeRequirementAttachmentMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class OfficeDecisionCardServiceTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private OfficeDesignProjectMapper projects;
    private OfficeRequirementAttachmentMapper attachments;
    private OfficeDesignFloorMapper floors;
    private OfficeCanvasMapper canvases;
    private OfficeProjectAccessService access;
    private RequirementsDecisionCardClient client;
    private OfficeDecisionCardService service;
    private OfficeDesignProject project;

    @BeforeEach
    void setup() {
        projects = mock(OfficeDesignProjectMapper.class);
        attachments = mock(OfficeRequirementAttachmentMapper.class);
        floors = mock(OfficeDesignFloorMapper.class);
        canvases = mock(OfficeCanvasMapper.class);
        access = mock(OfficeProjectAccessService.class);
        client = mock(RequirementsDecisionCardClient.class);
        RequirementsSummaryProperties properties = new RequirementsSummaryProperties();
        properties.setModel("qwen-vl-test");
        service = new OfficeDecisionCardService(projects, attachments, floors, canvases, access, client, properties, mapper);
        when(attachments.selectList(any())).thenReturn(List.of());
        when(floors.selectList(any())).thenReturn(List.of());
        when(canvases.selectLatestByFloorIds(any())).thenReturn(List.of());
        project = new OfficeDesignProject();
        project.setProjectId("OPRJ-1");
        project.setName("深圳 HOS 办公项目");
        project.setCustomerRequirements("交期30天，预算80万，现代极简风。");
        project.setRequirementsRevision(1);
        when(projects.selectById("OPRJ-1")).thenReturn(project);
    }

    @Test
    void extractsProfileOncePerRevisionAndCachesResult() throws Exception {
        Map<String, OfficeDecisionAnswerDto> extracted = new LinkedHashMap<>();
        extracted.put("delivery", answer(Map.of("tier", "30_45"), "ai"));
        extracted.put("style", answer(Map.of("tone", "MODERN_MINIMAL"), "ai"));
        when(client.extract(anyString())).thenReturn(extracted);

        var first = service.extractAnswers("OPRJ-1", 1);
        var second = service.extractAnswers("OPRJ-1", 1);

        assertFalse(first.isCacheHit());
        assertTrue(second.isCacheHit());
        assertEquals("30_45", first.getAnswers().get("delivery").getValue().get("tier"));
        verify(client, times(1)).extract(anyString());
        verify(access, times(2)).requireMember("OPRJ-1");
    }

    @Test
    void confirmedAnswersTakePriorityOverPrefillFromCurrentRequirements() throws Exception {
        project.setDecisionAnswers(mapper.writeValueAsString(Map.of(
            "delivery", answer(Map.of("tier", "GT_45"), "confirmed"),
            "quality", answer(Map.of("mode", "ALL_B"), "default")
        )));
        Map<String, OfficeDecisionAnswerDto> extracted = new LinkedHashMap<>();
        extracted.put("delivery", answer(Map.of("tier", "30_45"), "ai"));
        extracted.put("quality", answer(Map.of("mode", "SPLIT"), "ai"));
        extracted.put("layout", answer(Map.of("pattern", "COMFORT_140"), "ai"));
        when(client.extract(anyString())).thenReturn(extracted);

        var result = service.extractAnswers("OPRJ-1", 1);

        assertEquals("GT_45", result.getAnswers().get("delivery").getValue().get("tier"));
        assertEquals("confirmed", result.getAnswers().get("delivery").getSource());
        assertEquals("SPLIT", result.getAnswers().get("quality").getValue().get("mode"));
        assertEquals("COMFORT_140", result.getAnswers().get("layout").getValue().get("pattern"));
    }

    @Test
    void confirmedAnswersRemainWhenAiReturnsNothing() throws Exception {
        project.setDecisionAnswers(mapper.writeValueAsString(Map.of(
            "delivery", answer(Map.of("tier", "GT_45"), "confirmed"),
            "style", answer(Map.of("tone", "MODERN_MINIMAL"), "confirmed")
        )));
        when(client.extract(anyString())).thenReturn(Map.of());

        var result = service.extractAnswers("OPRJ-1", 1);

        assertEquals("GT_45", result.getAnswers().get("delivery").getValue().get("tier"));
        assertEquals("MODERN_MINIMAL", result.getAnswers().get("style").getValue().get("tone"));
        assertEquals("confirmed", result.getAnswers().get("delivery").getSource());
    }

    @Test
    void rejectsStaleRevisionWithoutCallingModel() throws Exception {
        project.setRequirementsRevision(2);

        BusinessException error = assertThrows(BusinessException.class, () -> service.extractAnswers("OPRJ-1", 1));

        assertTrue(error.getMessage().contains("已修改"));
        verifyNoInteractions(client);
    }

    @Test
    void blankRequirementsReturnNoAiAnswersAndStillComputeStats() throws Exception {
        project.setCustomerRequirements(" ");
        OfficeDesignFloor floor = new OfficeDesignFloor();
        floor.setFloorId("OFLR-1");
        floor.setProjectId("OPRJ-1");
        when(floors.selectList(any())).thenReturn(List.of(floor));
        OfficeCanvas canvas = new OfficeCanvas();
        canvas.setProjectId("OFLR-1");
        canvas.setObjectsJson("""
            [{"kind":"zone","id":"Z1","reviewUnit":"mm","polygon":[[0,0],[10000,0],[10000,10000],[0,10000]]},
             {"kind":"zone","id":"Z2","reviewUnit":"mm","polygon":[[0,0],[5000,0],[5000,5000],[0,5000]]}]
            """);
        when(canvases.selectLatestByFloorIds(any())).thenReturn(List.of(canvas));

        var result = service.extractAnswers("OPRJ-1", 1);

        assertTrue(result.getAnswers().isEmpty());
        assertTrue(result.isRequirementsEmpty());
        assertEquals(1, result.getStats().getFloorCount());
        assertEquals(2, result.getStats().getSpaceCount());
        assertEquals(125.0, result.getStats().getAreaSqm());
        verifyNoInteractions(client);
    }

    @Test
    void readsReadyAttachmentsAndSkipsFailedOnes() throws Exception {
        project.setCustomerRequirements(" ");
        OfficeRequirementAttachment failed = new OfficeRequirementAttachment();
        failed.setAttachmentId("OPRA-1");
        failed.setOriginalFilename("扫描件.pdf");
        failed.setParseStatus("FAILED");
        OfficeRequirementAttachment ready = new OfficeRequirementAttachment();
        ready.setAttachmentId("OPRA-2");
        ready.setOriginalFilename("需求.docx");
        ready.setParseStatus("READY");
        ready.setExtractedText("交期45天以上。");
        when(attachments.selectList(any())).thenReturn(List.of(failed, ready));
        when(client.extract(anyString())).thenReturn(Map.of("delivery", answer(Map.of("tier", "GT_45"), "ai")));

        var result = service.extractAnswers("OPRJ-1", 1);

        assertEquals("GT_45", result.getAnswers().get("delivery").getValue().get("tier"));
        verify(client).extract(argThat(source -> source.contains("需求.docx") && !source.contains("扫描件")));
    }

    @Test
    void budgetConflictDefaultsToCapBudgetWhenAiExtractsBoth() throws Exception {
        Map<String, OfficeDecisionAnswerDto> extracted = new LinkedHashMap<>();
        extracted.put("quality", answer(Map.of("mode", "ALL_HIGH"), "ai"));
        extracted.put("budget", answer(Map.of("tier", "LE_500"), "ai"));
        when(client.extract(anyString())).thenReturn(extracted);

        var result = service.extractAnswers("OPRJ-1", 1);

        assertEquals("CAP_BUDGET", result.getAnswers().get("budget").getValue().get("conflictResolution"));
    }

    @Test
    void invalidAiCategoryIsTreatedAsUnansweredInsteadOfFailing() throws Exception {
        Map<String, OfficeDecisionAnswerDto> extracted = new LinkedHashMap<>();
        extracted.put("redlines", answer(Map.of(), "ai"));
        extracted.put("style", answer(Map.of("tone", "MODERN_MINIMAL"), "ai"));
        when(client.extract(anyString())).thenReturn(extracted);

        var result = service.extractAnswers("OPRJ-1", 1);

        assertFalse(result.getAnswers().containsKey("redlines"));
        assertEquals("MODERN_MINIMAL", result.getAnswers().get("style").getValue().get("tone"));
    }

    @Test
    void aiUnknownAnswersAreTreatedAsUnmatchedSoQuestionsStayBlank() throws Exception {
        Map<String, OfficeDecisionAnswerDto> extracted = new LinkedHashMap<>();
        extracted.put("delivery", answer(Map.of("tier", "UNKNOWN"), "ai"));
        extracted.put("quality", answer(Map.of("mode", "UNKNOWN"), "ai"));
        extracted.put("budget", answer(Map.of("tier", "UNKNOWN"), "ai"));
        extracted.put("layout", answer(Map.of("pattern", "UNKNOWN"), "ai"));
        extracted.put("style", answer(Map.of("tone", "UNKNOWN"), "ai"));
        when(client.extract(anyString())).thenReturn(extracted);

        var result = service.extractAnswers("OPRJ-1", 1);

        assertTrue(result.getAnswers().isEmpty(), "UNKNOWN 不能作为预填答案");
    }

    @Test
    void aiNoneExplicitIsDroppedWhenRequirementsNeverMentionRestrictions() throws Exception {
        project.setCustomerRequirements("全部区域统一按务实耐用的 B 级品质配置，900 至 1500 元每平米，20 天内交付。");
        Map<String, OfficeDecisionAnswerDto> extracted = new LinkedHashMap<>();
        extracted.put("quality", answer(Map.of("mode", "ALL_B"), "ai"));
        extracted.put("redlines", answer(Map.of("noneExplicit", true), "ai"));
        when(client.extract(anyString())).thenReturn(extracted);

        var result = service.extractAnswers("OPRJ-1", 1);

        assertFalse(result.getAnswers().containsKey("redlines"));
        assertEquals("ALL_B", result.getAnswers().get("quality").getValue().get("mode"));
    }

    @Test
    void aiNoneExplicitStaysWhenRequirementsExplicitlySayNoRestrictions() throws Exception {
        project.setCustomerRequirements("整体简洁明亮，暂无其他特殊限制。");
        Map<String, OfficeDecisionAnswerDto> extracted = new LinkedHashMap<>();
        extracted.put("redlines", answer(Map.of("noneExplicit", true), "ai"));
        when(client.extract(anyString())).thenReturn(extracted);

        var result = service.extractAnswers("OPRJ-1", 1);

        assertEquals(true, result.getAnswers().get("redlines").getValue().get("noneExplicit"));
    }

    @Test
    void saveAnswersLocksProjectAndUpdatesProjectRequirementsText() throws Exception {
        project.setCustomerRequirements("家具采购预算为900~1500元/㎡");
        project.setDecisionAnswers(mapper.writeValueAsString(Map.of(
            "delivery", answer(Map.of("tier", "GT_45"), "ai"))));
        when(projects.selectByIdForUpdate("OPRJ-1")).thenReturn(project);
        when(projects.saveDecisionAnswers(anyString(), anyInt(), anyString(), anyString(), any())).thenReturn(1);

        Map<String, OfficeDecisionAnswerDto> incoming = new LinkedHashMap<>();
        incoming.put("delivery", answer(Map.of("tier", "30_45"), "confirmed"));
        incoming.put("style", answer(Map.of("tone", "MODERN_MINIMAL"), "confirmed"));
        var result = service.saveAnswers("OPRJ-1", 1, incoming);

        assertEquals("30_45", result.getAnswers().get("delivery").getValue().get("tier"));
        assertEquals("MODERN_MINIMAL", result.getAnswers().get("style").getValue().get("tone"));
        assertTrue(result.getCustomerRequirements().contains("项目交付周期为30~45天"));
        assertTrue(result.getCustomerRequirements().contains("项目整体风格为现代极简/科技互联网风"));
        assertEquals(2, result.getRequirementsRevision());
        verify(projects).saveDecisionAnswers(eq("OPRJ-1"), eq(1),
            argThat(json -> json.contains("30_45") && json.contains("MODERN_MINIMAL") && !json.contains("GT_45")),
            argThat(text -> text.contains("30~45天") && text.contains("900~1500元/㎡")), any());
        verify(access).requirePermission("OPRJ-1", OfficeProjectPermission.EDIT);
    }

    @Test
    void saveAnswersCombinesExistingRequirementsAndReplacesOnlyOverlappingSentence() throws Exception {
        String existing = "项目位置在苏州。\n交付工期小于10天且必须夜间进场，要求一个月内完成安装。\n1.2m净宽保留。预算300,000元。";
        project.setCustomerRequirements(existing);
        when(projects.selectByIdForUpdate("OPRJ-1")).thenReturn(project);
        when(projects.saveDecisionAnswers(anyString(), anyInt(), anyString(), anyString(), any())).thenReturn(1);

        var result = service.saveAnswers("OPRJ-1", 1, Map.of(
            "delivery", answer(Map.of("tier", "30_45"), "confirmed"),
            "quality", answer(Map.of("mode", "ALL_B"), "confirmed")
        ));

        assertEquals(existing.replace("交付工期小于10天", "项目交付周期为30~45天")
            + "\n1. 家具品质要求为全空间B级", result.getCustomerRequirements());
    }

    @Test
    void replacesTheWholePreviouslyGeneratedPointAndKeepsOtherClauses() {
        var previous = Map.of("redlines", answer(Map.of("noLacquer", true), "confirmed"));
        var next = Map.of("redlines", answer(Map.of("catalogLimit", true, "catalogScope", "PRIVATE_ONLY"), "confirmed"));
        String original = "门洞净宽1.2m，客户自备茶水间冰箱。";
        String first = DecisionRequirementTextComposer.merge(original, Map.of(), previous);

        assertEquals(first, DecisionRequirementTextComposer.merge(first, previous, previous));
        assertEquals(original + "\n1. 项目合规与限制要求：仅限本企业私有库货源",
            DecisionRequirementTextComposer.merge(first, previous, next));
    }

    @Test
    void appendsAfterChineseNumberedRequirements() {
        var next = new LinkedHashMap<String, OfficeDecisionAnswerDto>();
        next.put("delivery", answer(Map.of("tier", "30_45"), "confirmed"));
        next.put("quality", answer(Map.of("mode", "ALL_B"), "confirmed"));
        next.put("layout", answer(Map.of("pattern", "COMPACT_120"), "confirmed"));
        next.put("redlines", answer(Map.of("elevatorLimit", true), "confirmed"));
        String existing = "1、项目位置在苏州。\n2、保留三间独立会议室。\n3、接待区简洁明亮。\n4、员工区注重耐用。\n5、预算按经济型控制。\n6、现场须结合图纸核对通道净距。\n7、项目分批到货。";

        String merged = DecisionRequirementTextComposer.merge(existing, Map.of(), next);

        assertEquals("""
            1. 项目位置在苏州。
            2. 保留三间独立会议室。
            3. 接待区简洁明亮。
            4. 员工区注重耐用。
            5. 预算按经济型控制。
            6. 现场须结合图纸核对通道净距。
            7. 项目分批到货。
            8. 项目交付周期为30~45天
            9. 家具品质要求为全空间B级
            10. 开放办公区采用1.2m紧凑型对坐排布
            11. 项目合规与限制要求：货梯/门洞尺寸受限，优先可拆装家具""", merged);
    }

    @Test
    void saveBlankSkipSavesNothingAndKeepsRequirementsUnchanged() {
        project.setCustomerRequirements("");
        when(projects.selectByIdForUpdate("OPRJ-1")).thenReturn(project);

        var result = service.saveAnswers("OPRJ-1", 1, Map.of());

        assertTrue(result.getAnswers().isEmpty());
        assertEquals("", result.getCustomerRequirements());
        assertEquals(1, result.getRequirementsRevision());
        verify(projects, never()).saveDecisionAnswers(anyString(), anyInt(), anyString(), anyString(), any());
    }

    @Test
    void saveRefusesReadOnlyMembersBeforeReadingOrWritingAnswers() {
        doThrow(new AccessDeniedException("只读")).when(access).requirePermission("OPRJ-1", OfficeProjectPermission.EDIT);
        assertThrows(AccessDeniedException.class, () -> service.saveAnswers("OPRJ-1", 1, Map.of()));
        verify(projects, never()).selectByIdForUpdate(anyString());
        verify(projects, never()).saveDecisionAnswers(anyString(), anyInt(), anyString(), anyString(), any());
    }

    @Test
    void rejectsStaleSaveAfterAnotherEditorChangedTheRevision() {
        project.setRequirementsRevision(2);
        when(projects.selectByIdForUpdate("OPRJ-1")).thenReturn(project);
        assertThrows(BusinessException.class, () -> service.saveAnswers("OPRJ-1", 1,
            Map.of("delivery", answer(Map.of("tier", "GT_45"), "confirmed"))));
        verify(projects, never()).saveDecisionAnswers(anyString(), anyInt(), anyString(), anyString(), any());
    }

    @Test
    void savesInferredAnswersWithoutRewritingTextOrOverwritingConfirmedAnswers() throws Exception {
        var delivery = answer(Map.of("tier", "30_45"), "confirmed");
        project.setDecisionAnswers(mapper.writeValueAsString(Map.of("delivery", delivery)));
        when(projects.selectByIdForUpdate("OPRJ-1")).thenReturn(project);
        when(projects.saveDecisionAnswers(anyString(), anyInt(), anyString(), anyString(), any())).thenReturn(1);

        var result = service.saveAnswers("OPRJ-1", 1, Map.of(
            "delivery", answer(Map.of("tier", "GT_45"), "ai"),
            "style", answer(Map.of("tone", "MODERN_MINIMAL"), "ai")));

        assertEquals(delivery, result.getAnswers().get("delivery"));
        assertEquals("ai", result.getAnswers().get("style").getSource());
        assertEquals(project.getCustomerRequirements(), result.getCustomerRequirements());
        assertEquals(2, result.getRequirementsRevision());
    }

    @Test
    void saveAnswersRejectsUnknownCategoryOrSource() {
        assertThrows(BusinessException.class,
            () -> service.saveAnswers("OPRJ-1", 1, Map.of("style", answer(Map.of("tone", "MODERN_MINIMAL"), "manual"))));
        assertThrows(BusinessException.class,
            () -> service.saveAnswers("OPRJ-1", 1, Map.of("unknown", answer(Map.of("foo", "bar"), "confirmed"))));
        verify(projects, never()).saveDecisionAnswers(anyString(), anyInt(), anyString(), anyString(), any());
    }

    private OfficeDecisionAnswerDto answer(Map<String, Object> value, String source) {
        OfficeDecisionAnswerDto dto = new OfficeDecisionAnswerDto();
        dto.setValue(value);
        dto.setSource(source);
        return dto;
    }
}

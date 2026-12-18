package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.OfficeRequirementAnalysisDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.entity.OfficeRequirementAttachment;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeRequirementAttachmentMapper;
import com.rsdp.officeproduct.importer.service.RequirementsSummaryClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.*;

class OfficeRequirementPreviewServiceTest {
    private static final String PROJECT_ID = "OPRJ-1";

    private OfficeProjectAccessService access;
    private OfficeDesignProjectMapper projects;
    private OfficeRequirementAttachmentMapper attachments;
    private OfficeRequirementAttachmentService attachmentService;
    private RequirementsSummaryClient summaryClient;
    private OfficeRequirementPreviewService service;
    private OfficeDesignProject project;

    @BeforeEach
    void setup() {
        access = mock(OfficeProjectAccessService.class);
        projects = mock(OfficeDesignProjectMapper.class);
        attachments = mock(OfficeRequirementAttachmentMapper.class);
        attachmentService = mock(OfficeRequirementAttachmentService.class);
        summaryClient = mock(RequirementsSummaryClient.class);
        project = new OfficeDesignProject();
        project.setProjectId(PROJECT_ID);
        when(projects.selectById(PROJECT_ID)).thenReturn(project);
        service = new OfficeRequirementPreviewService(access, projects, attachments, attachmentService, summaryClient, new ObjectMapper());
    }

    @Test
    void analyzesExistingAndNewFilesWithoutSaving() {
        OfficeRequirementAttachment existing = new OfficeRequirementAttachment();
        existing.setAttachmentId("OPRA-1");
        existing.setProjectId(PROJECT_ID);
        existing.setOriginalFilename("已有.pdf");
        existing.setParseStatus("READY");
        existing.setExtractedText("开放办公区需要 60 个工位");
        when(attachments.selectById("OPRA-1")).thenReturn(existing);
        MockMultipartFile file = new MockMultipartFile("files", "新增.docx", "application/octet-stream", "PK-new".getBytes(StandardCharsets.UTF_8));
        when(attachmentService.extractForPreview(file)).thenReturn("会议室需要长桌");
        when(summaryClient.summarize(argThat(text ->
            text != null && text.contains("开放办公区需要 60 个工位") && text.contains("会议室需要长桌"))))
            .thenReturn(List.of("开放办公区 60 工位", "会议室配长桌"));

        OfficeRequirementAnalysisDto result = service.analyze(PROJECT_ID, List.of(file), List.of("OPRA-1"));

        verify(access).requirePermission(PROJECT_ID, OfficeProjectPermission.EDIT);
        assertEquals("1. 开放办公区 60 工位\n2. 会议室配长桌", result.getConclusion());
        verify(summaryClient, times(1)).summarize(anyString());
        verify(attachmentService, never()).upload(anyString(), any());
        verify(attachmentService, never()).delete(anyString(), anyString());
        verify(projects, never()).updateById(any(OfficeDesignProject.class));
    }

    @Test
    void analyzeCombinesDecisionCardPriorityWithAiExtrasAndIsIdempotent() {
        project.setCustomerRequirements("1、交付周期为10天。\n2、项目整体风格为现代极简/科技互联网风");
        project.setDecisionAnswers("""
            {
              "delivery": {"value":{"tier":"30_45"},"source":"confirmed"},
              "layout": {"value":{"pattern":"COMPACT_120","targetSeats":"120","compactPref":"EXACT_SEATS"},"source":"confirmed"},
              "style": {"value":{"tone":"MODERN_MINIMAL"},"source":"confirmed"}
            }
            """);
        MockMultipartFile file = new MockMultipartFile("files", "需求.docx", "application/octet-stream", "PK-new".getBytes(StandardCharsets.UTF_8));
        when(attachmentService.extractForPreview(file)).thenReturn("需求附件");
        List<String> keyPoints = List.of(
            "交期需要在10天以内",
            "项目整体风格为稳重商务",
            "开放办公区需要120个工位",
            "预算控制在80万元以内",
            "会议室配长桌");
        when(summaryClient.summarize("需求附件")).thenReturn(keyPoints);

        String first = service.analyze(PROJECT_ID, List.of(file), List.of()).getConclusion();

        assertEquals("""
            1. 项目交付周期为30~45天。
            2. 项目整体风格为现代极简/科技互联网风
            3. 开放办公区采用1.2m紧凑型对坐排布，目标至少120个工位
            4. 预算控制在80万元以内
            5. 会议室配长桌""", first);
        project.setCustomerRequirements(first);
        String second = service.analyze(PROJECT_ID, List.of(file), List.of()).getConclusion();
        assertEquals(first, second, "重复 AI 解析不能重复追加");
    }

    @Test
    void rejectsEmptySourceAndFailedAttachments() {
        BusinessException empty = assertThrows(BusinessException.class,
            () -> service.analyze(PROJECT_ID, List.of(), List.of()));
        assertTrue(empty.getMessage().contains("请先上传文件"));

        OfficeRequirementAttachment failed = new OfficeRequirementAttachment();
        failed.setAttachmentId("OPRA-2");
        failed.setProjectId(PROJECT_ID);
        failed.setOriginalFilename("扫描件.pdf");
        failed.setParseStatus("FAILED");
        when(attachments.selectById("OPRA-2")).thenReturn(failed);
        BusinessException bad = assertThrows(BusinessException.class,
            () -> service.analyze(PROJECT_ID, List.of(), List.of("OPRA-2")));
        assertTrue(bad.getMessage().contains("扫描件.pdf"));
        verifyNoInteractions(summaryClient);
    }

    @Test
    void rejectsAttachmentFromAnotherProject() {
        OfficeRequirementAttachment foreign = new OfficeRequirementAttachment();
        foreign.setAttachmentId("OPRA-3");
        foreign.setProjectId("OPRJ-OTHER");
        foreign.setParseStatus("READY");
        foreign.setExtractedText("其他项目");
        when(attachments.selectById("OPRA-3")).thenReturn(foreign);

        BusinessException error = assertThrows(BusinessException.class,
            () -> service.analyze(PROJECT_ID, List.of(), List.of("OPRA-3")));

        assertTrue(error.getMessage().contains("附件"));
        verifyNoInteractions(summaryClient);
    }
}

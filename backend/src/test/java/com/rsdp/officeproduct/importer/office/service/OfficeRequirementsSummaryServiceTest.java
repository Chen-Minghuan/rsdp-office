package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RequirementsSummaryProperties;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.entity.OfficeRequirementAttachment;
import com.rsdp.officeproduct.importer.office.entity.OfficeWorkspace;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectMemberMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeRequirementAttachmentMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import com.rsdp.officeproduct.importer.service.RequirementsSummaryClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class OfficeRequirementsSummaryServiceTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private OfficeDesignProjectMapper projects;
    private OfficeRequirementAttachmentMapper attachments;
    private OfficeProjectAccessService access;
    private RequirementsSummaryClient client;
    private OfficeRequirementsSummaryService service;
    private OfficeDesignProject project;

    @BeforeEach
    void setup() {
        projects = mock(OfficeDesignProjectMapper.class);
        attachments = mock(OfficeRequirementAttachmentMapper.class);
        access = mock(OfficeProjectAccessService.class);
        client = mock(RequirementsSummaryClient.class);
        RequirementsSummaryProperties properties = new RequirementsSummaryProperties();
        properties.setModel("qwen-turbo");
        service = new OfficeRequirementsSummaryService(projects, attachments, access, client, properties, mapper);
        when(attachments.selectList(any())).thenReturn(List.of());
        project = new OfficeDesignProject();
        project.setProjectId("OPRJ-1");
        project.setCustomerRequirements("开放办公区60人，不要开放式会议室。");
        project.setRequirementsRevision(1);
        when(projects.selectById("OPRJ-1")).thenReturn(project);
    }

    @Test
    void returnsPersistedSummaryForSameRevisionWithoutCallingModel() {
        project.setRequirementsSummary("{\"keyPoints\":[\"开放办公区计划容纳60人。\"]}");
        project.setRequirementsSummaryRevision(1);
        project.setRequirementsSummaryModel("qwen-turbo");
        project.setRequirementsSummaryPromptVersion("requirements-facts-v2-multisource");

        var result = service.ensureSummary("OPRJ-1", 1);

        assertTrue(result.isCacheHit());
        assertEquals(List.of("开放办公区计划容纳60人。"), result.getKeyPoints());
        verifyNoInteractions(client);
        verify(access).requireMember("OPRJ-1");
    }

    @Test
    void updatesSingleSummaryPointForCurrentRevisionWithoutRegenerating() {
        project.setRequirementsSummary("{\"keyPoints\":[\"开放办公区60人。\",\"保留会议室。\"]}");
        project.setRequirementsSummaryRevision(1);
        project.setRequirementsSummaryModel("qwen-turbo");
        project.setRequirementsSummaryPromptVersion("requirements-facts-v2-multisource");
        when(projects.selectByIdForUpdate("OPRJ-1")).thenReturn(project);
        when(projects.saveRequirementsSummary(anyString(), anyInt(), anyString(), anyString(), anyString(), any())).thenReturn(1);

        var result = service.updatePoint("OPRJ-1", 1, 1, "  取消开放会议室。  ");

        assertEquals(List.of("开放办公区60人。", "取消开放会议室。"), result.getKeyPoints());
        assertEquals(1, result.getSourceRevision());
        assertTrue(result.isCacheHit());
        verify(projects).saveRequirementsSummary(eq("OPRJ-1"), eq(1),
            eq("{\"keyPoints\":[\"开放办公区60人。\",\"取消开放会议室。\"]}"),
            eq("qwen-turbo"), eq("requirements-facts-v2-multisource"), any());
        verifyNoInteractions(client);
    }

    @Test
    void rejectsInvalidSummaryPointEdits() {
        when(projects.selectByIdForUpdate("OPRJ-1")).thenReturn(project);
        BusinessException missing = assertThrows(BusinessException.class,
            () -> service.updatePoint("OPRJ-1", 1, 0, "新内容"));
        assertTrue(missing.getMessage().contains("请先生成"));
        project.setRequirementsSummary("{\"keyPoints\":[\"开放办公区60人。\"]}");
        project.setRequirementsSummaryRevision(1);
        project.setRequirementsSummaryModel("qwen-turbo");
        project.setRequirementsSummaryPromptVersion("requirements-facts-v2-multisource");

        BusinessException stale = assertThrows(BusinessException.class,
            () -> service.updatePoint("OPRJ-1", 0, 0, "新内容"));
        assertTrue(stale.getMessage().contains("已变化"));
        BusinessException range = assertThrows(BusinessException.class,
            () -> service.updatePoint("OPRJ-1", 1, 3, "新内容"));
        assertTrue(range.getMessage().contains("不存在"));
        BusinessException blank = assertThrows(BusinessException.class,
            () -> service.updatePoint("OPRJ-1", 1, 0, "   "));
        assertTrue(blank.getMessage().contains("不能为空"));
        verify(projects, never()).saveRequirementsSummary(anyString(), anyInt(), anyString(), anyString(), anyString(), any());
    }

    @Test
    void readOnlyUserCannotTriggerModelOrWriteSharedSummary() {
        doThrow(new AccessDeniedException("无权执行该项目操作"))
            .when(access).requirePermission("OPRJ-1", OfficeProjectPermission.EDIT);
        assertThrows(AccessDeniedException.class,
            () -> service.ensureSummary("OPRJ-1", 1));
        verifyNoInteractions(client);
    }

    @Test
    void generatesAndPersistsStructuredSummary() {
        when(client.summarize(project.getCustomerRequirements())).thenReturn(List.of("开放办公区计划容纳60人。"));
        when(projects.saveRequirementsSummary(anyString(), anyInt(), anyString(), anyString(), anyString(), any())).thenReturn(1);

        var result = service.ensureSummary("OPRJ-1", 1);

        assertFalse(result.isCacheHit());
        assertEquals(1, result.getSourceRevision());
        assertEquals(List.of("开放办公区计划容纳60人。"), result.getKeyPoints());
        verify(projects).saveRequirementsSummary(anyString(), anyInt(), anyString(), anyString(), anyString(), any());
    }

    @Test
    void rejectsStaleRevisionBeforeCallingModel() {
        project.setRequirementsRevision(2);

        BusinessException error = assertThrows(BusinessException.class, () -> service.ensureSummary("OPRJ-1", 1));

        assertTrue(error.getMessage().contains("已修改"));
        verifyNoInteractions(client);
    }

    @Test
    void rejectsModelResultWhenRevisionChangesBeforeSave() {
        when(client.summarize(anyString())).thenAnswer(call -> {
            project.setRequirementsRevision(2);
            return List.of("旧版本总结。");
        });
        when(projects.saveRequirementsSummary(anyString(), anyInt(), anyString(), anyString(), anyString(), any())).thenReturn(0);

        assertThrows(BusinessException.class, () -> service.ensureSummary("OPRJ-1", 1));
    }

    @Test
    void rejectsBlankSourceWithoutCallingModel() {
        project.setCustomerRequirements("  ");

        assertThrows(BusinessException.class, () -> service.ensureSummary("OPRJ-1", 1));
        verifyNoInteractions(client);
    }

    @Test
    void rejectsOverlongSourceWithoutCallingModel() {
        project.setCustomerRequirements("需".repeat(4001));

        BusinessException error = assertThrows(BusinessException.class, () -> service.ensureSummary("OPRJ-1", 1));

        assertTrue(error.getMessage().contains("4000"));
        verifyNoInteractions(client);
    }

    @Test
    void summarizesManualTextAndEveryReadyAttachment() {
        OfficeRequirementAttachment attachment = new OfficeRequirementAttachment();
        attachment.setAttachmentId("OPRA-1");
        attachment.setOriginalFilename("需求清单.docx");
        attachment.setParseStatus("READY");
        attachment.setExtractedText("会议室容纳12人，预算不超过8万元。");
        when(attachments.selectList(any())).thenReturn(List.of(attachment));
        when(client.summarize(anyString())).thenReturn(List.of("会议室容纳12人。"));
        when(projects.saveRequirementsSummary(anyString(), anyInt(), anyString(), anyString(), anyString(), any())).thenReturn(1);

        var result = service.ensureSummary("OPRJ-1", 1);

        assertEquals(List.of("会议室容纳12人。"), result.getKeyPoints());
        verify(client).summarize(argThat(source -> source.contains("【用户手工补充】")
            && source.contains("【附件 1：需求清单.docx】")
            && source.contains("会议室容纳12人，预算不超过8万元。")));
    }

    @Test
    void allowsAttachmentOnlySummary() {
        project.setCustomerRequirements(" ");
        OfficeRequirementAttachment attachment = new OfficeRequirementAttachment();
        attachment.setAttachmentId("OPRA-1");
        attachment.setOriginalFilename("需求.pdf");
        attachment.setParseStatus("READY");
        attachment.setExtractedText("需要30个工位。");
        when(attachments.selectList(any())).thenReturn(List.of(attachment));
        when(client.summarize(anyString())).thenReturn(List.of("需要30个工位。"));
        when(projects.saveRequirementsSummary(anyString(), anyInt(), anyString(), anyString(), anyString(), any())).thenReturn(1);

        var result = service.ensureSummary("OPRJ-1", 1);

        assertEquals(List.of("需要30个工位。"), result.getKeyPoints());
    }

    @Test
    void rejectsFailedAttachmentInsteadOfSilentlySkippingIt() {
        OfficeRequirementAttachment attachment = new OfficeRequirementAttachment();
        attachment.setAttachmentId("OPRA-1");
        attachment.setOriginalFilename("扫描件.pdf");
        attachment.setParseStatus("FAILED");
        attachment.setParseError("未读取到可总结的文字");
        when(attachments.selectList(any())).thenReturn(List.of(attachment));

        BusinessException error = assertThrows(BusinessException.class, () -> service.ensureSummary("OPRJ-1", 1));

        assertTrue(error.getMessage().contains("扫描件.pdf"));
        verifyNoInteractions(client);
    }

    @Test
    void coalescesConcurrentRequestsForSameRevision() throws Exception {
        CountDownLatch modelStarted = new CountDownLatch(1);
        CountDownLatch releaseModel = new CountDownLatch(1);
        when(client.summarize(anyString())).thenAnswer(call -> {
            modelStarted.countDown();
            assertTrue(releaseModel.await(5, TimeUnit.SECONDS));
            return List.of("开放办公区计划容纳60人。");
        });
        when(projects.saveRequirementsSummary(anyString(), anyInt(), anyString(), anyString(), anyString(), any())).thenAnswer(call -> {
            project.setRequirementsSummary("{\"keyPoints\":[\"开放办公区计划容纳60人。\"]}");
            project.setRequirementsSummaryRevision(1);
            project.setRequirementsSummaryModel("qwen-turbo");
            project.setRequirementsSummaryPromptVersion("requirements-facts-v2-multisource");
            return 1;
        });
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            var first = pool.submit(() -> service.ensureSummary("OPRJ-1", 1));
            assertTrue(modelStarted.await(5, TimeUnit.SECONDS));
            var second = pool.submit(() -> service.ensureSummary("OPRJ-1", 1));
            releaseModel.countDown();
            assertEquals(List.of("开放办公区计划容纳60人。"), first.get(5, TimeUnit.SECONDS).getKeyPoints());
            assertEquals(List.of("开放办公区计划容纳60人。"), second.get(5, TimeUnit.SECONDS).getKeyPoints());
        } finally {
            pool.shutdownNow();
        }
        verify(client, times(1)).summarize(anyString());
    }

    @Test
    void systemAdminAuditCannotGenerateSummaryWithoutMembership() {
        CurrentUserService currentUserService = mock(CurrentUserService.class);
        OfficeUser admin = new OfficeUser();
        admin.setUserId("USR-ADMIN");
        admin.setIsSystemAdmin(true);
        when(currentUserService.authEnabled()).thenReturn(true);
        when(currentUserService.currentUser()).thenReturn(admin);

        project.setWorkspaceId("W2");
        OfficeWorkspace workspace = new OfficeWorkspace();
        workspace.setWorkspaceId("W2");
        workspace.setOwnerUserId("USR-D2");
        var memberMapper = mock(OfficeProjectMemberMapper.class);
        var floorMapper = mock(OfficeDesignFloorMapper.class);
        var workspaceMapper = mock(OfficeWorkspaceMapper.class);
        when(workspaceMapper.selectById("W2")).thenReturn(workspace);
        when(memberMapper.selectList(any())).thenReturn(List.of());

        OfficeProjectAccessService realAccess = new OfficeProjectAccessService(
            currentUserService, memberMapper, floorMapper, projects, workspaceMapper);
        RequirementsSummaryProperties properties = new RequirementsSummaryProperties();
        properties.setModel("qwen-turbo");
        var attachmentMapper = mock(OfficeRequirementAttachmentMapper.class);
        when(attachmentMapper.selectList(any())).thenReturn(List.of());
        OfficeRequirementsSummaryService realAccessService = new OfficeRequirementsSummaryService(
            projects, attachmentMapper, realAccess, client, properties, mapper);

        assertThrows(AccessDeniedException.class, () -> realAccessService.ensureSummary("OPRJ-1", 1));
        verifyNoInteractions(client);
        verify(projects, never()).saveRequirementsSummary(anyString(), anyInt(), anyString(), anyString(), anyString(), any());
    }
}

package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RequirementsAttachmentProperties;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.dto.OfficeRequirementAttachmentChangeDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeRequirementAttachmentDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.entity.OfficeRequirementAttachment;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeRequirementAttachmentMapper;
import com.rsdp.officeproduct.importer.office.service.RequirementDocumentParser.ParsedRequirementDocument;
import com.rsdp.officeproduct.importer.util.ContentHashes;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class OfficeRequirementAttachmentServiceTest {
    private static final String PROJECT_ID = "OPRJ-1";
    private static final String ATTACHMENT_ID = "ATTACHMENT-1";
    private static final byte[] PDF_BYTES = "%PDF-1.4\nrequirements".getBytes(StandardCharsets.UTF_8);

    private OfficeRequirementAttachmentMapper attachments;
    private OfficeDesignProjectMapper projects;
    private OfficeProjectAccessService access;
    private CurrentUserService currentUser;
    private PdfRequirementDocumentParser pdfParser;
    private WordRequirementDocumentParser wordParser;
    private RequirementAttachmentStorage storage;
    private RequirementsAttachmentProperties properties;
    private OfficeRequirementAttachmentService service;
    private OfficeDesignProject project;

    @BeforeEach
    void setup() {
        attachments = mock(OfficeRequirementAttachmentMapper.class);
        projects = mock(OfficeDesignProjectMapper.class, invocation -> {
            if ("selectByIdForUpdate".equals(invocation.getMethod().getName())) return project;
            return org.mockito.Answers.RETURNS_DEFAULTS.answer(invocation);
        });
        access = mock(OfficeProjectAccessService.class);
        currentUser = mock(CurrentUserService.class);
        pdfParser = mock(PdfRequirementDocumentParser.class);
        wordParser = mock(WordRequirementDocumentParser.class);
        storage = mock(RequirementAttachmentStorage.class);
        properties = new RequirementsAttachmentProperties();
        properties.setMaxFilesPerProject(2);
        properties.setMaxFileBytes(64);
        properties.setMaxExtractedTextChars(1000);
        service = new OfficeRequirementAttachmentService(
            attachments, projects, access, currentUser, pdfParser, wordParser, storage, properties);

        project = new OfficeDesignProject();
        project.setProjectId(PROJECT_ID);
        project.setRequirementsRevision(3);
        project.setCustomerRequirements("手工补充的需求");
        when(projects.selectById(PROJECT_ID)).thenReturn(project);
        when(projects.incrementRequirementsRevision(eq(PROJECT_ID), any())).thenAnswer(call -> {
            project.setRequirementsRevision(project.getRequirementsRevision() + 1);
            return 1;
        });
        when(attachments.selectCount(any())).thenReturn(0L);
        when(attachments.insert(any(OfficeRequirementAttachment.class))).thenReturn(1);
        when(storage.save(anyString(), anyString(), anyString(), any())).thenAnswer(call ->
            call.getArgument(0) + "/" + call.getArgument(1) + "." + call.getArgument(2));
        when(pdfParser.parse(anyString(), any())).thenReturn(new ParsedRequirementDocument("开放办公区60人", "pdfbox-text-v1"));
    }

    @Test
    void listUsesProjectReadPolicyAndReturnsReadyAndFailedAttachmentMetadata() {
        OfficeRequirementAttachment ready = attachment(ATTACHMENT_ID, PROJECT_ID);
        OfficeRequirementAttachment failed = attachment("ATTACHMENT-2", PROJECT_ID);
        failed.setParseStatus("FAILED");
        failed.setParseError("未读取到可总结的文字");
        failed.setExtractedText(null);
        failed.setTextLength(0);
        when(attachments.selectList(any())).thenReturn(List.of(ready, failed));

        var snapshot = service.list(PROJECT_ID);
        List<OfficeRequirementAttachmentDto> result = snapshot.attachments();

        assertEquals(3, snapshot.requirementsRevision());
        assertEquals("手工补充的需求", snapshot.customerRequirements());
        assertEquals(2, result.size());
        assertEquals(ATTACHMENT_ID, result.get(0).getAttachmentId());
        assertEquals("requirements.pdf", result.get(0).getFileName());
        assertEquals("pdf", result.get(0).getFileType());
        assertEquals((Long) (long) PDF_BYTES.length, result.get(0).getFileSize());
        assertEquals("READY", result.get(0).getParseStatus());
        assertEquals("FAILED", result.get(1).getParseStatus());
        assertEquals("未读取到可总结的文字", result.get(1).getParseError());
        verify(access).requireProjectRead(PROJECT_ID);
    }

    @Test
    void uploadRequiresEditAndPersistsReadyMetadataHashTextAndCurrentUser() {
        OfficeUser user = new OfficeUser();
        user.setUserId("USR-9");
        when(currentUser.currentUser()).thenReturn(user);

        OfficeRequirementAttachmentChangeDto result = service.upload(PROJECT_ID, pdfFile());

        verify(access).requirePermission(PROJECT_ID, OfficeProjectPermission.EDIT);
        ArgumentCaptor<OfficeRequirementAttachment> saved = ArgumentCaptor.forClass(OfficeRequirementAttachment.class);
        verify(attachments).insert(saved.capture());
        OfficeRequirementAttachment row = saved.getValue();
        assertEquals(PROJECT_ID, row.getProjectId());
        assertEquals("requirements.pdf", row.getOriginalFilename());
        assertEquals("pdf", row.getFileExtension());
        assertEquals("application/pdf", row.getMediaType());
        assertEquals((Long) (long) PDF_BYTES.length, row.getSizeBytes());
        assertEquals(ContentHashes.sha256Hex(PDF_BYTES), row.getSha256());
        assertEquals("READY", row.getParseStatus());
        assertEquals("开放办公区60人", row.getExtractedText());
        assertEquals(8, row.getTextLength());
        assertEquals("pdfbox-text-v1", row.getParserVersion());
        assertEquals("USR-9", row.getUploadedBy());
        assertNotNull(row.getCreatedAt());
        assertNotNull(row.getUpdatedAt());
        assertEquals(row.getStorageKey(), PROJECT_ID + "/" + row.getAttachmentId() + ".pdf");
        assertEquals("READY", result.getAttachment().getParseStatus());
        assertEquals(4, result.getRequirementsRevision());
    }

    @Test
    void uploadLocksProjectBeforeCheckingQuotaAndInserting() {
        AtomicBoolean projectRowLocked = new AtomicBoolean();
        when(attachments.selectCount(any())).thenAnswer(call -> {
            projectRowLocked.set(mockingDetails(projects).getInvocations().stream()
                .anyMatch(invocation -> "selectByIdForUpdate".equals(invocation.getMethod().getName())));
            assertTrue(projectRowLocked.get(), "项目行锁必须先于附件数量检查获取");
            return 0L;
        });
        when(attachments.insert(any(OfficeRequirementAttachment.class))).thenAnswer(call -> {
            assertTrue(projectRowLocked.get(), "附件插入必须由已获取的项目行锁保护");
            return 1;
        });

        service.upload(PROJECT_ID, pdfFile());

        assertTrue(projectRowLocked.get());
    }

    @Test
    void parserFailureIsPersistedAsFailedAndStillIncrementsRevision() {
        when(pdfParser.parse("pdf", PDF_BYTES)).thenThrow(new BusinessException("未读取到可总结的文字，扫描件请先转换为文字型文档"));

        OfficeRequirementAttachmentChangeDto result = service.upload(PROJECT_ID, pdfFile());

        ArgumentCaptor<OfficeRequirementAttachment> saved = ArgumentCaptor.forClass(OfficeRequirementAttachment.class);
        verify(attachments).insert(saved.capture());
        assertEquals("FAILED", saved.getValue().getParseStatus());
        assertEquals("未读取到可总结的文字，扫描件请先转换为文字型文档", saved.getValue().getParseError());
        assertNull(saved.getValue().getExtractedText());
        assertEquals(0, saved.getValue().getTextLength());
        assertNull(saved.getValue().getParserVersion());
        assertNull(saved.getValue().getUploadedBy());
        assertEquals("FAILED", result.getAttachment().getParseStatus());
        assertEquals(4, result.getRequirementsRevision());
        verify(projects).incrementRequirementsRevision(eq(PROJECT_ID), any());
        verify(storage).save(eq(PROJECT_ID), anyString(), eq("pdf"), eq(PDF_BYTES));
    }

    @ParameterizedTest
    @ValueSource(strings = {"requirements.txt", "requirements.exe", "requirements"})
    void rejectsUnsupportedFormatsBeforeParsingOrStorage(String fileName) {
        MockMultipartFile file = new MockMultipartFile("file", fileName, "application/octet-stream", PDF_BYTES);

        BusinessException error = assertThrows(BusinessException.class, () -> service.upload(PROJECT_ID, file));

        assertTrue(error.getMessage().contains("仅支持 PDF、DOC、DOCX"));
        verifyNoInteractions(pdfParser, wordParser, storage);
        verify(projects, never()).incrementRequirementsRevision(anyString(), any());
    }

    @Test
    void rejectsContentWhoseSignatureDoesNotMatchTheExtension() {
        MockMultipartFile disguised = new MockMultipartFile(
            "file", "requirements.pdf", "application/pdf", "not a PDF".getBytes(StandardCharsets.UTF_8));

        BusinessException error = assertThrows(BusinessException.class, () -> service.upload(PROJECT_ID, disguised));

        assertTrue(error.getMessage().contains("扩展名与内容不一致"));
        verifyNoInteractions(pdfParser, wordParser, storage);
        verify(projects, never()).incrementRequirementsRevision(anyString(), any());
    }

    @Test
    void rejectsFilesAboveTheConfiguredByteLimit() {
        byte[] oversized = new byte[65];
        System.arraycopy(PDF_BYTES, 0, oversized, 0, PDF_BYTES.length);
        MockMultipartFile file = new MockMultipartFile("file", "requirements.pdf", "application/pdf", oversized);

        BusinessException error = assertThrows(BusinessException.class, () -> service.upload(PROJECT_ID, file));

        assertTrue(error.getMessage().contains("64"));
        verifyNoInteractions(pdfParser, wordParser, storage);
        verify(projects, never()).incrementRequirementsRevision(anyString(), any());
    }

    @Test
    void rejectsUploadWhenTheProjectAttachmentLimitHasBeenReached() {
        when(attachments.selectCount(any())).thenReturn(2L);

        BusinessException error = assertThrows(BusinessException.class, () -> service.upload(PROJECT_ID, pdfFile()));

        assertTrue(error.getMessage().contains("2"));
        verifyNoInteractions(pdfParser, wordParser, storage);
        verify(projects, never()).incrementRequirementsRevision(anyString(), any());
    }

    @Test
    void deletesNewFileWhenDatabaseInsertFails() {
        when(attachments.insert(any(OfficeRequirementAttachment.class))).thenThrow(new IllegalStateException("database unavailable"));

        assertThrows(IllegalStateException.class, () -> service.upload(PROJECT_ID, pdfFile()));

        ArgumentCaptor<String> key = ArgumentCaptor.forClass(String.class);
        verify(storage).delete(key.capture());
        assertTrue(key.getValue().startsWith(PROJECT_ID + "/"));
        verify(projects, never()).incrementRequirementsRevision(anyString(), any());
    }

    @Test
    void uploadRollbackCompletionDeletesTheNewFile() {
        TransactionSynchronizationManager.initSynchronization();
        try {
            service.upload(PROJECT_ID, pdfFile());
            ArgumentCaptor<OfficeRequirementAttachment> saved = ArgumentCaptor.forClass(OfficeRequirementAttachment.class);
            verify(attachments).insert(saved.capture());
            verify(storage, never()).delete(anyString());
            List<TransactionSynchronization> synchronizations = TransactionSynchronizationManager.getSynchronizations();
            assertEquals(1, synchronizations.size());

            synchronizations.forEach(synchronization ->
                synchronization.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK));

            verify(storage).delete(saved.getValue().getStorageKey());
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void deleteRejectsAnAttachmentOwnedByAnotherProject() {
        when(attachments.selectById(ATTACHMENT_ID)).thenReturn(attachment(ATTACHMENT_ID, "OPRJ-2"));

        BusinessException error = assertThrows(BusinessException.class,
            () -> service.delete(PROJECT_ID, ATTACHMENT_ID));

        assertTrue(error.getMessage().contains("附件不存在"));
        verify(access).requirePermission(PROJECT_ID, OfficeProjectPermission.EDIT);
        verify(attachments, never()).deleteById(anyString());
        verify(projects, never()).incrementRequirementsRevision(anyString(), any());
        verifyNoInteractions(storage);
    }

    @Test
    void deleteIncrementsRevisionAndOnlyThenDeletesThePrivateFile() {
        when(attachments.selectById(ATTACHMENT_ID)).thenReturn(attachment(ATTACHMENT_ID, PROJECT_ID));
        when(attachments.deleteById(ATTACHMENT_ID)).thenReturn(1);

        OfficeRequirementAttachmentChangeDto result = service.delete(PROJECT_ID, ATTACHMENT_ID);

        assertEquals(ATTACHMENT_ID, result.getAttachment().getAttachmentId());
        assertEquals(4, result.getRequirementsRevision());
        InOrder order = inOrder(attachments, projects, storage);
        order.verify(attachments).deleteById(ATTACHMENT_ID);
        order.verify(projects).incrementRequirementsRevision(eq(PROJECT_ID), any());
        order.verify(storage).delete("OPRJ-1/ATTACHMENT-1.pdf");
    }

    @Test
    void deleteWaitsForTransactionCommitBeforeRemovingTheFile() {
        when(attachments.selectById(ATTACHMENT_ID)).thenReturn(attachment(ATTACHMENT_ID, PROJECT_ID));
        when(attachments.deleteById(ATTACHMENT_ID)).thenReturn(1);
        TransactionSynchronizationManager.initSynchronization();
        try {
            OfficeRequirementAttachmentChangeDto result = service.delete(PROJECT_ID, ATTACHMENT_ID);

            assertEquals(4, result.getRequirementsRevision());
            verifyNoInteractions(storage);
            List<TransactionSynchronization> synchronizations = TransactionSynchronizationManager.getSynchronizations();
            assertEquals(1, synchronizations.size());
            synchronizations.forEach(TransactionSynchronization::afterCommit);
            verify(storage).delete("OPRJ-1/ATTACHMENT-1.pdf");
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void physicalDeleteFailureDoesNotUndoTheConfirmedRevision() {
        when(attachments.selectById(ATTACHMENT_ID)).thenReturn(attachment(ATTACHMENT_ID, PROJECT_ID));
        when(attachments.deleteById(ATTACHMENT_ID)).thenReturn(1);
        doThrow(new BusinessException("需求附件删除失败，请稍后重试")).when(storage).delete(anyString());

        OfficeRequirementAttachmentChangeDto result = assertDoesNotThrow(
            () -> service.delete(PROJECT_ID, ATTACHMENT_ID));

        assertEquals(4, result.getRequirementsRevision());
        verify(projects).incrementRequirementsRevision(eq(PROJECT_ID), any());
    }

    private MockMultipartFile pdfFile() {
        return new MockMultipartFile("file", "requirements.pdf", "application/pdf", PDF_BYTES);
    }

    private static OfficeRequirementAttachment attachment(String attachmentId, String projectId) {
        OfficeRequirementAttachment attachment = new OfficeRequirementAttachment();
        attachment.setAttachmentId(attachmentId);
        attachment.setProjectId(projectId);
        attachment.setOriginalFilename("requirements.pdf");
        attachment.setFileExtension("pdf");
        attachment.setMediaType("application/pdf");
        attachment.setSizeBytes((long) PDF_BYTES.length);
        attachment.setSha256(ContentHashes.sha256Hex(PDF_BYTES));
        attachment.setStorageKey(projectId + "/" + attachmentId + ".pdf");
        attachment.setParseStatus("READY");
        attachment.setExtractedText("private extracted text");
        attachment.setTextLength(22);
        attachment.setParserVersion("pdfbox-text-v1");
        attachment.setUploadedBy("USR-1");
        return attachment;
    }
}

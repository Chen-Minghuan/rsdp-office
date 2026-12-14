package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.controller.OfficeRequirementAttachmentController;
import com.rsdp.officeproduct.importer.office.dto.OfficeRequirementAttachmentChangeDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeRequirementAttachmentDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeRequirementAttachmentSnapshotDto;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class OfficeRequirementAttachmentControllerTest {

    @Test
    void listsAttachmentsWithoutExtractedTextOrStorageKeys() throws Exception {
        OfficeRequirementAttachmentService service = mock(OfficeRequirementAttachmentService.class);
        when(service.list("OPRJ-1")).thenReturn(new OfficeRequirementAttachmentSnapshotDto(
            List.of(attachment("ATTACHMENT-1")), 3, "手工补充的需求"));
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new OfficeRequirementAttachmentController(service)).build();

        mvc.perform(get("/api/v1/office/projects/OPRJ-1/requirements/attachments"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.code").value(200))
            .andExpect(jsonPath("$.data.requirementsRevision").value(3))
            .andExpect(jsonPath("$.data.customerRequirements").value("手工补充的需求"))
            .andExpect(jsonPath("$.data.attachments[0].attachmentId").value("ATTACHMENT-1"))
            .andExpect(jsonPath("$.data.attachments[0].fileName").value("requirements.pdf"))
            .andExpect(jsonPath("$.data.attachments[0].fileType").value("pdf"))
            .andExpect(jsonPath("$.data.attachments[0].fileSize").value(25))
            .andExpect(jsonPath("$.data.attachments[0].parseStatus").value("READY"))
            .andExpect(jsonPath("$.data.attachments[0].extractedText").doesNotExist())
            .andExpect(jsonPath("$.data.attachments[0].storageKey").doesNotExist());

        verify(service).list("OPRJ-1");
    }

    @Test
    void acceptsOneMultipartFileAndReturnsAttachmentWithTheNewRevision() throws Exception {
        OfficeRequirementAttachmentService service = mock(OfficeRequirementAttachmentService.class);
        when(service.upload(eq("OPRJ-1"), any(MultipartFile.class))).thenReturn(change("ATTACHMENT-1", 4));
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new OfficeRequirementAttachmentController(service)).build();
        MockMultipartFile file = new MockMultipartFile(
            "file", "requirements.pdf", "application/pdf", "%PDF-1.4".getBytes(StandardCharsets.UTF_8));

        mvc.perform(multipart("/api/v1/office/projects/OPRJ-1/requirements/attachments").file(file))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.attachment.attachmentId").value("ATTACHMENT-1"))
            .andExpect(jsonPath("$.data.attachment.fileName").value("requirements.pdf"))
            .andExpect(jsonPath("$.data.attachment.parseStatus").value("READY"))
            .andExpect(jsonPath("$.data.attachment.extractedText").doesNotExist())
            .andExpect(jsonPath("$.data.attachment.storageKey").doesNotExist())
            .andExpect(jsonPath("$.data.requirementsRevision").value(4));

        verify(service).upload(eq("OPRJ-1"), any(MultipartFile.class));
    }

    @Test
    void deleteReturnsDeletedAttachmentMetadataAndTheNewRevision() throws Exception {
        OfficeRequirementAttachmentService service = mock(OfficeRequirementAttachmentService.class);
        when(service.delete("OPRJ-1", "ATTACHMENT-1")).thenReturn(change("ATTACHMENT-1", 5));
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new OfficeRequirementAttachmentController(service)).build();

        mvc.perform(delete("/api/v1/office/projects/OPRJ-1/requirements/attachments/ATTACHMENT-1"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.attachment.attachmentId").value("ATTACHMENT-1"))
            .andExpect(jsonPath("$.data.attachment.fileName").value("requirements.pdf"))
            .andExpect(jsonPath("$.data.attachment.extractedText").doesNotExist())
            .andExpect(jsonPath("$.data.attachment.storageKey").doesNotExist())
            .andExpect(jsonPath("$.data.requirementsRevision").value(5));

        verify(service).delete("OPRJ-1", "ATTACHMENT-1");
    }

    private static OfficeRequirementAttachmentChangeDto change(String attachmentId, int revision) {
        OfficeRequirementAttachmentChangeDto change = new OfficeRequirementAttachmentChangeDto();
        change.setAttachment(attachment(attachmentId));
        change.setRequirementsRevision(revision);
        return change;
    }

    private static OfficeRequirementAttachmentDto attachment(String attachmentId) {
        OfficeRequirementAttachmentDto attachment = new OfficeRequirementAttachmentDto();
        attachment.setAttachmentId(attachmentId);
        attachment.setFileName("requirements.pdf");
        attachment.setFileType("pdf");
        attachment.setFileSize(25L);
        attachment.setParseStatus("READY");
        return attachment;
    }
}

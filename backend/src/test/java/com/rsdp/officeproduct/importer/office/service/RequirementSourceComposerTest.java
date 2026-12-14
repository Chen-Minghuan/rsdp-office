package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.entity.OfficeRequirementAttachment;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class RequirementSourceComposerTest {

    @Test
    void keepsManualOnlySourceBackwardCompatible() {
        assertEquals("开放办公区60人。", RequirementSourceComposer.compose("开放办公区60人。", List.of()));
    }

    @Test
    void composesManualAndReadyAttachmentsInStableOrder() {
        OfficeRequirementAttachment later = attachment("OPRA-2", "READY", "会议室容纳12人。", "B.pdf", 2);
        OfficeRequirementAttachment earlier = attachment("OPRA-1", "READY", "预算不超过8万元。", "A.docx", 1);

        String source = RequirementSourceComposer.compose("整体现代简约。", List.of(later, earlier));

        assertTrue(source.startsWith("【用户手工补充】\n整体现代简约。"));
        assertTrue(source.indexOf("【附件 1：A.docx】") < source.indexOf("【附件 2：B.pdf】"));
        assertTrue(source.contains("预算不超过8万元。"));
        assertTrue(source.contains("会议室容纳12人。"));
    }

    @Test
    void allowsAttachmentsWithoutManualText() {
        OfficeRequirementAttachment attachment = attachment("OPRA-1", "READY", "需要30个工位。", "需求.pdf", 1);

        String source = RequirementSourceComposer.compose(" ", List.of(attachment));

        assertTrue(source.startsWith("【附件 1：需求.pdf】"));
        assertFalse(source.contains("【用户手工补充】"));
    }

    private static OfficeRequirementAttachment attachment(String id, String status, String text, String name, int day) {
        OfficeRequirementAttachment attachment = new OfficeRequirementAttachment();
        attachment.setAttachmentId(id);
        attachment.setParseStatus(status);
        attachment.setExtractedText(text);
        attachment.setOriginalFilename(name);
        attachment.setCreatedAt(LocalDateTime.of(2026, 12, day, 10, 0));
        return attachment;
    }
}

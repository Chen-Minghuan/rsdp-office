package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.entity.OfficeRequirementAttachment;
import org.springframework.util.StringUtils;

import java.util.Comparator;
import java.util.List;

final class RequirementSourceComposer {

    private RequirementSourceComposer() {
    }

    static String compose(String manualText, List<OfficeRequirementAttachment> attachments) {
        List<OfficeRequirementAttachment> ready = (attachments == null ? List.<OfficeRequirementAttachment>of() : attachments)
            .stream()
            .filter(attachment -> "READY".equals(attachment.getParseStatus()) && StringUtils.hasText(attachment.getExtractedText()))
            .sorted(Comparator.comparing(OfficeRequirementAttachment::getCreatedAt,
                Comparator.nullsFirst(Comparator.naturalOrder())).thenComparing(OfficeRequirementAttachment::getAttachmentId))
            .toList();
        if (ready.isEmpty()) return manualText == null ? "" : manualText;

        StringBuilder source = new StringBuilder();
        if (StringUtils.hasText(manualText)) {
            source.append("【用户手工补充】\n").append(manualText.trim());
        }
        for (int index = 0; index < ready.size(); index++) {
            OfficeRequirementAttachment attachment = ready.get(index);
            if (!source.isEmpty()) source.append("\n\n");
            String fileName = attachment.getOriginalFilename() == null ? "未命名附件"
                : attachment.getOriginalFilename().replaceAll("\\s+", " ").trim();
            source.append("【附件 ").append(index + 1).append("：").append(fileName).append("】\n")
                .append(attachment.getExtractedText().trim());
        }
        return source.toString();
    }
}

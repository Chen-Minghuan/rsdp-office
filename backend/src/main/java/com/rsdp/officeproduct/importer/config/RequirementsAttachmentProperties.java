package com.rsdp.officeproduct.importer.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Data
@Component
@ConfigurationProperties(prefix = "rsdp.requirements-attachments")
public class RequirementsAttachmentProperties {
    private String storageDirectory = "private/requirement-attachments";
    private int maxFilesPerProject = 10;
    private long maxFileBytes = 20L * 1024 * 1024;
    private int maxExtractedTextChars = 100_000;
}

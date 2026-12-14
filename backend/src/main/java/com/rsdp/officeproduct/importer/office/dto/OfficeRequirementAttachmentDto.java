package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

import java.time.LocalDateTime;

@Data
public class OfficeRequirementAttachmentDto {
    private String attachmentId;
    private String fileName;
    private String fileType;
    private Long fileSize;
    private String parseStatus;
    private String parseError;
    private LocalDateTime uploadedAt;
}

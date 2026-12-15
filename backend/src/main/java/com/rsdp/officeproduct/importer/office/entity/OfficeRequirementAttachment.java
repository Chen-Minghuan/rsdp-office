package com.rsdp.officeproduct.importer.office.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("office_project_requirement_attachment")
public class OfficeRequirementAttachment {

    @TableId
    private String attachmentId;
    private String projectId;
    private String originalFilename;
    private String fileExtension;
    private String mediaType;
    private Long sizeBytes;
    private String sha256;
    private String storageKey;
    private String parseStatus;
    private String extractedText;
    private Integer textLength;
    private String parserVersion;
    private String parseError;
    private String uploadedBy;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}

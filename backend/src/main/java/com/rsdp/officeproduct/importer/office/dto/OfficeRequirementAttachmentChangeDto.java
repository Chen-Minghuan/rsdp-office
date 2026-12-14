package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

@Data
public class OfficeRequirementAttachmentChangeDto {
    private OfficeRequirementAttachmentDto attachment;
    private Integer requirementsRevision;
}

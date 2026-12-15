package com.rsdp.officeproduct.importer.office.dto;

import java.util.List;

public record OfficeRequirementAttachmentSnapshotDto(
    List<OfficeRequirementAttachmentDto> attachments,
    int requirementsRevision,
    String customerRequirements
) {}

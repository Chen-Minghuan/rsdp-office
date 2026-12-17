package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

@Data
public class UpdateOfficeRequirementsSummaryRequest {
    private Integer requirementsRevision;
    private Integer index;
    private String text;
}

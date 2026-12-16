package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

import java.util.LinkedHashMap;
import java.util.Map;

@Data
public class OfficeDecisionCardSaveDto {
    private Map<String, OfficeDecisionAnswerDto> answers = new LinkedHashMap<>();
    private String customerRequirements;
    private int requirementsRevision;
}

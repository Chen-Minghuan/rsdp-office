package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

import java.util.Map;

@Data
public class SaveOfficeDecisionCardAnswersRequest {
    private Integer requirementsRevision;
    private Map<String, OfficeDecisionAnswerDto> answers;
}

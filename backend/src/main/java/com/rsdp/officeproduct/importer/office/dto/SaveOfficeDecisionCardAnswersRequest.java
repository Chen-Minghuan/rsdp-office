package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

import java.util.Map;

@Data
public class SaveOfficeDecisionCardAnswersRequest {
    private Map<String, OfficeDecisionAnswerDto> answers;
}

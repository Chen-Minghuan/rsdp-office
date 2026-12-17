package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

import java.util.Map;

@Data
public class OfficeDecisionAnswerDto {
    private Map<String, Object> value;
    private String source;
}

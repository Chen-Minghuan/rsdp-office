package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

import java.util.LinkedHashMap;
import java.util.Map;

@Data
public class OfficeDecisionCardExtractDto {
    private int sourceRevision;
    private boolean cacheHit;
    private boolean requirementsEmpty;
    private Map<String, OfficeDecisionAnswerDto> answers = new LinkedHashMap<>();
    private OfficeDecisionProjectStatsDto stats = new OfficeDecisionProjectStatsDto();
}

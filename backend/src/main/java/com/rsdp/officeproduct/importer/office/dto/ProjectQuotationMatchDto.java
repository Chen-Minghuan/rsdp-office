package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

import java.time.LocalDateTime;

/** 当前报价草稿与最近一次已确认报价的比对结果，以及方案是否需要重新核对。 */
@Data
public class ProjectQuotationMatchDto {

    private boolean matched;
    private String quotationId;
    private Integer revision;
    private LocalDateTime createdAt;
    private String proposalError;
}

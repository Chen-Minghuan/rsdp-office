package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

import java.time.LocalDateTime;

/** 当前报价草稿与最近一次已确认报价的比对结果；未匹配时仅 matched=false。 */
@Data
public class ProjectQuotationMatchDto {

    private boolean matched;
    private String quotationId;
    private Integer revision;
    private LocalDateTime createdAt;
}

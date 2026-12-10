package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

@Data
public class SpaceReviewConfirmRequest {
    /** 必须等于数据库当前画布修订，否则拒绝并提示刷新。 */
    private Integer baseCanvasRevision;
    /** 复核来源：MANUAL（人工确认，默认）或 SYSTEM_AUTO（系统自动核验）。 */
    private String confirmSource;
}

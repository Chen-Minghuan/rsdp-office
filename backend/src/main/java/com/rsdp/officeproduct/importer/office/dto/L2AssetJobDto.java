package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

import java.time.OffsetDateTime;

/** L2 商品示意模型按需生成任务状态。 */
@Data
public class L2AssetJobDto {
    private String productId;
    private String status;
    private String message;
    private OffsetDateTime updatedAt;
}

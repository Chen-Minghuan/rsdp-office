package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

import java.util.List;

@Data
public class SaveCanvasRequest {

    private String projectId;
    private Integer revision;
    private String schemeToken;
    private String mode;
    private String designZoneId;
    private List<Object> objects;
    private List<Object> files;
    private Boolean blank;
    /** 清空/替换图纸底稿时一并清除该楼层的选品清单。 */
    private Boolean clearCart;
    /** 图纸底稿切换前的画布版本。普通保存仍兼容不传该字段。 */
    private Integer expectedCanvasRevision;
}

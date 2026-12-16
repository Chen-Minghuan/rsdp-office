package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

@Data
public class SpaceContentClearResult {
    private String spaceId;
    private Integer canvasRevision;
    /** 清空后的服务端画布；客户端以它为准，不在本地预先删除。 */
    private CanvasDto canvas;
    /** 本次事务实际删除的购物车行。 */
    private List<String> removedCartLineIds = new ArrayList<>();
}

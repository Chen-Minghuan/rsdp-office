package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

/** 清空一个空间内的家具、设施与购物车商品；由服务端基于权威画布一次完成。 */
@Data
public class SpaceContentClearRequest {
    /** 必须等于服务端当前画布修订，否则拒绝并让客户端刷新。 */
    private Integer baseCanvasRevision;
    /** 必须等于当前房间方案令牌。 */
    private String schemeToken;
}

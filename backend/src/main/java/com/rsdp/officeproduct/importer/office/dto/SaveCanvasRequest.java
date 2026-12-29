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
    /** 识别覆盖事务中整体替换本楼层结构空间行；普通画布保存不得使用。 */
    private Boolean replaceStructureSpaces;
    /** 图纸底稿切换或画布与选品联合提交前的服务端画布版本。普通保存可省略。 */
    private Integer expectedCanvasRevision;
    /** 精确画布快照版本，覆盖识别用它检查同修订写入，空画布用 0。 */
    private String expectedCanvasVersion;
}

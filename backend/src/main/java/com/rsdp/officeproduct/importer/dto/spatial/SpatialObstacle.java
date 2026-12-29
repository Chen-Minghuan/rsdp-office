package com.rsdp.officeproduct.importer.dto.spatial;

import lombok.Data;

@Data
public class SpatialObstacle {

    public static final String KIND_COLUMN = "COLUMN";
    public static final String KIND_SHAFT = "SHAFT";
    public static final String KIND_NO_PLACEMENT = "NO_PLACEMENT";
    public static final String KIND_DOOR_CLEARANCE = "DOOR_CLEARANCE";
    /** 双开门：两个四分之一圆扇形（默认等宽，支持子母门）。 */
    public static final String KIND_DOUBLE_DOOR = "DOUBLE_DOOR";
    /** 推拉门：沿墙开口及门前净空禁放矩形。 */
    public static final String KIND_SLIDING_DOOR = "SLIDING_DOOR";
    /** 门洞：墙上开口线，不形成门扇净空避障面积。 */
    public static final String KIND_DOOR_OPENING = "DOOR_OPENING";
    /** 窗：标注型约束（GEOM-015），不扣面积、不参与排布避让校验。 */
    public static final String KIND_WINDOW = "WINDOW";
    public static final String KIND_OTHER = "OTHER";

    private String obstacleId;
    private String kind;
    private String spaceId;
    private SpatialGeometry geometry;
    private Boolean excludesFloorArea;
    private String source;
}

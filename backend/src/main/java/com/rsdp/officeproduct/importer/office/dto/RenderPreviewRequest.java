package com.rsdp.officeproduct.importer.office.dto;

import com.fasterxml.jackson.databind.JsonNode;
import lombok.Data;
import java.util.List;

@Data
public class RenderPreviewRequest {
    private String clientChangeId;
    private String zoneId;
    private Integer canvasRevision;
    private String confirmationId;
    /** Optional model selected in the render dialog. Older callers use the configured default. */
    private String model;
    /** Compared with saved server geometry, never trusted as the source of the render. */
    private JsonNode expectedSnapshot;
    private String style;
    private String view;
    /** Use the captured camera and individual furniture geometry for Qwen rendering. */
    private boolean preserveLayout;
    private String instructions;
    /** Legacy viewport screenshot field, accepted only when replaying a historical request. */
    private String viewImage;
    /** Fixed-camera Three.js reference tied to the expected saved snapshot. */
    private SceneReference sceneReference;
    public record SceneReference(String png, Frame frame, List<LabelPoint> labelPoints, List<InstanceProjection> instanceProjections) {
        public SceneReference(String png, Frame frame) { this(png, frame, null); }
        public SceneReference(String png, Frame frame, List<LabelPoint> labelPoints) { this(png, frame, labelPoints, null); }
        public record InstanceProjection(String furnitureId, String visibility, JsonNode bbox1000) {}
        /** 图1 中家具顶面中心的像素锚点；F 编号仍由后端按 furnitureId 映射。 */
        public record LabelPoint(String furnitureId, double x, double y) {}
    }
    public record Frame(double originX,double originY,double scale) {}
    /** Present when the fixed-camera reference includes decor. GUIDE_PRODUCT also sends selected product references. */
    private Decoration decoration;
    @com.fasterxml.jackson.annotation.JsonSetter(nulls = com.fasterxml.jackson.annotation.Nulls.SKIP)
    private JsonNode expectedDecorationRegions;
    public record Decoration(String theme, boolean plant, boolean wallAccent, boolean linearLights) {}
    /** Optional controlled render experiment; null values preserve the current v10 baseline. */
    private String promptMode;
    private String referenceMode;
    private Boolean promptExtend;
    private Long seed;
    private Integer sampleIndex;
}

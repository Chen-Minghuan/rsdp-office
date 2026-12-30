package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.RenderPreviewRequest.Decoration;
import com.rsdp.officeproduct.importer.office.service.RenderGenerationImages.ImageRole;
import static com.rsdp.officeproduct.importer.office.service.RenderGenerationImages.ImageRole.*;
import static com.rsdp.officeproduct.importer.office.service.RenderPromptMode.*;

record RenderPromptPolicy(CameraPolicy camera, FrontWallPolicy frontWall, FinishPolicy finish,
                          SoftDecorPolicy softDecor, Decoration decoration, ImageRole guideRole, ImageRole planRole) {
    enum CameraPolicy { AUTO_CAMERA, LOCK_REFERENCE_CAMERA }
    enum FrontWallPolicy { SOLID_FRONT_WALL, CUTAWAY_FRONT_WALL }
    enum FinishPolicy { AUTO_DESIGN, KEEP_FINISHES, APPLY_THEME }
    enum SoftDecorPolicy { NONE, KEEP_EXISTING, ALLOW_SELECTED }

    static RenderPromptPolicy resolve(RenderPromptMode mode, String view, boolean captured, boolean includePlan,
                                      Decoration decoration, boolean orientation) {
        boolean automatic = RenderPreviewScene.AUTOMATIC_VIEW.equals(view);
        boolean decorated = mode == DECOR_SINGLE || mode == DECOR_PRODUCTS;
        if ((!automatic && !"ISOMETRIC".equals(view)) || decorated != (decoration != null)
            || captured && (!automatic || !mode.fixedScene())
            || !captured && (decorated || mode == PRESERVE_LAYOUT)
            || orientation && mode != DECOR_PRODUCTS || mode == DECOR_PRODUCTS && includePlan
            || !includePlan && (mode == TECHNICAL || mode == PRESERVE_LAYOUT)) {
            throw new BusinessException("生图模式与机位、装修参数或参考图不一致");
        }
        if (decorated && !"slate".equals(decoration.theme()) && !"oak".equals(decoration.theme())) {
            throw new BusinessException("请选择有效的装修风格");
        }
        boolean locked = mode.fixedScene() || !automatic;
        ImageRole plan = switch (mode) {
            case TECHNICAL, CONCISE -> includePlan ? CLEAN_PLAN : null;
            case FIXED_SCENE -> includePlan ? SEMANTIC_PLAN : null;
            case PRESERVE_LAYOUT -> INSTANCE_LAYOUT_GUIDE;
            case DECOR_SINGLE -> null;
            case DECOR_PRODUCTS -> orientation ? SEMANTIC_PLAN : null;
        };
        return new RenderPromptPolicy(locked ? CameraPolicy.LOCK_REFERENCE_CAMERA : CameraPolicy.AUTO_CAMERA,
            locked ? FrontWallPolicy.CUTAWAY_FRONT_WALL : FrontWallPolicy.SOLID_FRONT_WALL,
            !decorated ? FinishPolicy.AUTO_DESIGN : orientation ? FinishPolicy.APPLY_THEME : FinishPolicy.KEEP_FINISHES,
            !decorated ? SoftDecorPolicy.NONE : orientation ? SoftDecorPolicy.ALLOW_SELECTED : SoftDecorPolicy.KEEP_EXISTING,
            decoration, decorated ? DECORATED_THREE_SCENE : captured ? THREE_SCENE : CLEAN_GUIDE, plan);
    }

    boolean decorOrientationPlan() { return guideRole == DECORATED_THREE_SCENE && planRole == SEMANTIC_PLAN; }
}

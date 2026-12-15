# 楼层空间模式与文档手画绑定设计

日期：2026-12-15
状态：已确认（用户已批准方案）

## 背景

当前实现把「文档 AI 解析生成的空间」和「图纸识别生成的空间」按同楼层同名绑定，无法表达用户要求的两种独立来源和状态。此次改为按楼层选择空间生成模式，并复用现有手动画区能力。

## 已确认规则

### 楼层模式

- 新楼层初始为 `UNDECIDED`，可以选择文档解析或上传图纸。
- 文档 AI 解析并保存出空间结构后，该楼层进入 `DOCUMENT_MANUAL`。
- 图纸识别成功后，该楼层进入 `DRAWING_RECOGNITION`。
- `DOCUMENT_MANUAL` 楼层不能再上传图纸；想换模式必须先清空该楼层数据后重新选择。
- 项目可以继续新建楼层，各楼层独立选择模式。

### 文档手画空间

- AI 解析并保存后，文档空间默认是「未手画」。
- 未手画：空间名称灰色，右侧保留所属功能分区颜色；无功能分区则色块灰色。
- 用户点击工作树中的空间，进入手画流程，在画布上画出轮廓并确定大小。
- 手画几何以明确的空间 ID 绑定，不再按同楼层同名猜测绑定。
- 已手画：空间名称黑色，右侧仍保留所属功能分区颜色。
- 删除画布上的手画空间后，树上恢复灰色；重新画完恢复黑色。
- 后续再次解析或编辑结构时，已有空间保留几何和状态，新增空间从灰色开始。

### 图纸识别空间

- 识别成功后直接生成空间，按现有 `spaceCategoryColor(zoneType)` 用途色板显示。
- 不参与灰色到黑色的手画状态。
- 继续沿用现有校准、编辑和重新识别流程。

## 技术设计

### 数据模型

- `office_design_floor` 新增 `space_mode`：`UNDECIDED | DOCUMENT_MANUAL | DRAWING_RECOGNITION`，默认 `UNDECIDED`。
- `office_project_space.canvas_zone_id` 继续作为明确几何绑定；文档空间初始为空。
- 画布 `ZoneObject` 新增可选 `structureSpaceId`，手画保存时携带，后端同步时按 ID 绑定。
- 既有数据迁移：有识别来源的画布空间楼层回填 `DRAWING_RECOGNITION`；只有文档结构空间的楼层回填 `DOCUMENT_MANUAL`；其余保持 `UNDECIDED`。

### 后端边界

- `SpaceFloorModeService` 负责读取/标记模式及上传拦截。
- `SpaceStructureService.save` 在楼层确实有文档结构节点时标记 `DOCUMENT_MANUAL`。
- `FloorPlanController.analyze` 在同步和后台识别前拒绝 `DOCUMENT_MANUAL` 楼层。
- `SpaceStructureCanvasSynchronizer`：
  - 有 `structureSpaceId` 的画布空间按 ID 绑定。
  - `DOCUMENT_MANUAL` 楼层不按同名绑定，也不自动补入未规划的画布空间。
  - 其他楼层沿用识别空间自动补入；识别来源空间标记 `DRAWING_RECOGNITION`。
  - 删除画布空间后清除绑定，驱动文档空间恢复未画状态。

### 前端边界

- `ProjectDrawingRecognition` 在文档手画楼层默认进入手动画图页签，并禁用上传图纸入口。
- `SpatialStructureSection` 点击未画空间时进入 `/canvas?floorId=…&drawSpaceId=…`，不再进入上传图纸页。
- `SpaceReview` 识别 `drawSpaceId` 后自动启用手画；保存时把 `structureSpaceId` 写入画布 zone。
- `sidebarSpacesForFloor` 返回 `pendingManual`：文档手画且未绑定时为 true；名称灰色，绑定后恢复黑色。右侧色块规则保持不变：自定义功能分区色优先，识别空间用用途色板，未分区手画空间灰色。

## 验证范围

- 后端：模式标记幂等、上传拦截、文档保存标记、识别标记、按 ID 绑定、手画楼层不按同名绑定、删除后解绑。
- 前端纯函数：未画/已画名称状态、功能分区颜色保留、识别用途色板。
- 浏览器模拟：文档楼层禁传图纸、点击未画空间进入手画、拖出矩形后绑定并变黑、识别空间仍按用途色板、既有项目楼层/权限/主工作流回归。
- 真实 AI、真实后端与人工业务验收单独记录，不用模拟结果冒充。

# LAYOUT-051 参考原图面板接管侧栏与线稿图例

状态：已由 LAYOUT-055 取代；以下内容为历史实现与验证记录

> 2026-12-11：独立参考面板、类型/图例选择与手工补录仍保持删除。当前紫色按钮无需选择即可直调 recognize，全部有效结果进入可编辑参考草稿；low 逐项确认或删除，处理冲突后由用户显式应用。方案一/二分区与参数区入口保留，本文的独立面板接管流程没有恢复。

日期：2026-12-07
基线/交付版本：功能提交 `08e12ae`（`zwx/feat-design-sidebar`）；本轮测试与文档补全在工作区，未提交
关联：LAYOUT-043 参考原图与混排布局；LAYOUT-049 参考原图一键清空并识别；LAYOUT-050 识别进行中的排版写入门禁

## 目标与验收

参考原图摆位打开后仍与自动布局页签、方案一品类入口共用侧栏，用户容易在识别前误选品类；标注功能与图例默认选中第一项，可能把上一个功能的默认产品带进放置流程。目标：

- 参考面板打开时接管侧栏，隐藏页签、方案一入口与分隔线，关闭后恢复。
- 自动布局与组合布局分别显示「方案一：根据固定模板布局」「方案二：根据参考图布局」。
- 标注功能与图例默认未选择；图例改为线稿卡片网格，展示名称与毫米尺寸。
- 未选择布局类型或图例时禁止发起识别，并给出对应提示；切换布局类型清空图例选择。
- 「参考原图摆位」入口移至参数设置区底部，与净距/评分设置同组。

## 实现

- `DesignWorkflowSidebar.vue`：新增 `referencePanelVisible`（自动布局页、非单模块、有参考编辑状态、有空间与底图），据此隐藏页签容器、方案一品类区与分隔线；关闭参考面板后恢复。方案标题改为方案一/方案二并统一主题色。
- `LayoutReferencePanel.vue`：`category` 与 `template` 默认空；图例由下拉改为三列按钮网格，含 `OfficeCanvasFurniturePreview` 线稿、名称与 `宽 × 深 mm`。新增 `missingSelection()` 在识别和「清空并继续识别」前校验布局类型与图例；提示文案随选择即时收起，不影响「请清除当前画布上的家具」等其他拦截状态。
- `MixedAutoLayoutPanel.vue`：参考原图按钮移入间距/评分设置区底部并以分隔线隔开，方案二标题对齐方案一。
- 测试可移植性：`e2e-layout-planning.mjs`、`e2e-layout-references.mjs`、`e2e-reference-layouts.mjs` 的截图路径由固定 `C:/Users/cmh/...` 改为 `os.tmpdir()` / `OUT_DIR`，避免非该用户机器直接失败。

## 验证记录

| 日期 | 环境 | 命令 | 结果 |
| --- | --- | --- | --- |
| 2026-12-07 | 本机构建 | `cd frontend && pnpm build` | 通过（Nuxt/Nitro 构建完成，12.7 s） |
| 2026-12-07 | 模拟 API | `cd frontend && pnpm e2e:preview-drag` | 通过。新增断言：参考面板隐藏/恢复页签、方案一入口、分隔线；布局类型与图例默认空；未选类型/图例时不发起识别；卡片网格线稿、名称与尺寸；切换类型清空图例；参考按钮位于评分设置之后。既有清空识别、跨页面任务恢复、写入门禁与取消流程继续通过 |
| 2026-12-07 | 模拟 API | `cd frontend && BASE_URL=http://127.0.0.1:3011 pnpm e2e:workflows` | 通过 |
| 2026-12-07 | 模拟 API | `cd frontend && BASE_URL=http://127.0.0.1:3011 MOCK_API=1 pnpm e2e:smoke` | 通过 |
| 2026-12-07 | 模拟 API | `cd frontend && pnpm e2e:module-recommendations` | 通过 |
| 2026-12-07 | 模拟 API | `cd frontend && pnpm e2e:single-space` | 通过 |
| 2026-12-07 | 算法/状态 | `cd frontend && pnpm test:mixed-layout`、`pnpm test:layout-reference-task`、`pnpm test:layout-references` | 通过 |
| 2026-12-07 | 模拟 API | `cd frontend && pnpm e2e:layout-planning` | 未通过：停在既有「undo restores associated selections」，文档 `status.md` 2026-12-03 已记录该撤销选品断言为既有失败；本轮未修改购物车/撤销逻辑。截图路径已在本次改为本机临时目录 |
| 2026-12-07 | 模拟 API | `cd frontend && pnpm e2e:layout-references`、`pnpm e2e:reference-layouts` | 未通过：等待「选择空间 测试会议室」超时，脚本未 mock 当前项目/楼层入口，复核面板未出现；仅修改了截图的临时目录默认值，未改动业务断言。本轮未定位该历史脚本与当前工作区入口的差异 |

未执行：真实后端联调、真实百炼模型识别与真实用户图纸业务验收；无 Java/CAD 改动，未运行 `mvn test` 与 `dotnet test`。

## 测试适配说明

- `e2e-preview-drag.mjs` 登录后经「进入家具排版」进入产品选型模式（`view=products`），页签只有自动布局/手动布局。原脚本等待 `tab-style-recommendation` 与选择器「匹配单位模块」的断言已与当前路由不一致，改为断言选品来源「款式推荐」的 `aria-pressed`，再切回手动布局继续尺寸弹窗场景。尺寸越界提示现包含操作建议后缀，断言改为匹配「此位置超出空间边界」前缀。
- 面板打开时页签被隐藏，识别进行中需按 `Escape` 收起面板（不放弃任务）再切页；原「切页后识别继续」语义保持不变。

## 交付与下一步

变更文件：`frontend/app/components/OfficeCanvas/DesignWorkflowSidebar.vue`、`LayoutReferencePanel.vue`、`MixedAutoLayoutPanel.vue`；测试 `frontend/scripts/e2e-preview-drag.mjs`、`e2e-layout-planning.mjs`、`e2e-layout-references.mjs`、`e2e-reference-layouts.mjs`。

剩余限制：布局类型/图例选择不跨面板重开保留，每次重新打开参考面板需重新选择；如需保留，应放入参考编辑快照并在任务恢复时回填。识别仍使用模拟接口，真实模型输出与业务验收待执行。

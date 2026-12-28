# SE-R11 家具阵列与帮助菜单

日期：2026-12-22。
状态：阵列与帮助已实现并通过前端纯函数、构建与模拟 API UI 回归；已提交 [PR #136](https://github.com/Chen-Minghuan/rsdp-office/pull/136)（合并 `upstream/main` `7270b2a0`，mergeable clean）；真实后端/数据库联调与人工验收未执行。

## 需求与范围

来源：桌面《空间编辑 SE-R07 至 R11 需求解读 / SE-R11-通用图元、对齐阵列与操作帮助》。

按用户最终确认的范围：

- 保留家具行列阵列（`frontend/app/utils/furnitureArray.ts`）：选中一件或多件家具后，设置列数（1–20）、行数（1–20）、横向/纵向间距，按所选整体包围框从左上角开始复制。
- 撤销通用独立图元（矩形 / 圆形 / L 形折线）及工具栏「通用图元」入口、类型字段、Store、纯函数、测试和相关帮助文案。
- 撤销家具六向对齐及「对齐/阵列」入口中的对齐部分，仅保留「阵列」入口。
- 保留帮助菜单「快捷键 / 帮助中心 / 新手教程 / 提交反馈」真实内容；帮助中心工具表反映现存工具与阵列入口，不再列出已撤销的通用图元和对齐。

## 实现

- 纯函数 `frontend/app/utils/furnitureArray.ts`：
  - `furnitureArrayOptionsProblem`：列数/行数 1–20 整数、间距非负、最多 100 组副本。
  - `planFurnitureArrayPreview` / `planFurnitureArrayCopies`：以所选家具实际占地图元（含旋转）的整体包围框为阵列单元；预览与提交共用同一偏移公式；副本清空商品引用与排版确认。
  - 主续规则（方案二）：对职员桌系列生效（独立摆放的职员桌也可，已有手动分组则沿用原组）；椅子、沙发、柜子、会议桌、主管/高管桌等其他家具不增加主续。阵列每排独立成组，每排首件为主桌（`manualDeskRole='main'`）、同排其余为续桌（`continuation`，`manualParentId` 指向同排上一件、`manualParentAnchorId='row-right'`）；第一排续在原主桌组上。模板识别兼容无椅单桌 ID（如 `desk-straight-desk-only`），覆盖可连续扩展的职员桌：直线桌、L 桌、弧形 L 桌、Y 桌、四人桌、直线对桌、L 型对桌；椅子、沙发、柜子、会议桌、主管/高管桌等其他家具不参与主续分组。
- Store `frontend/app/stores/office.ts`：
  - `arrayFurnitureGroup(ids, zoneId, options)`：只读/房间锁、参数、选中集与逐批落位校验（家具碰撞、通道占用）；通过 `objectUpdate` 写入历史可撤销，不使空间复核确认失效。
- UI `frontend/app/components/OfficeCanvas/CanvasBoard.vue`：
  - 选中家具操作条新增「阵列」按钮与面板；默认横向间距 0 mm、纵向间距 800 mm（自动布局紧凑档排间距）；打开面板即实时显示虚线预览，修改列数/行数/间距即时刷新；面板只保留「应用阵列」，不再显示副本说明文字与「预览阵列 / 清除预览」按钮；提交后选中新副本。
  - 只读隐藏编辑入口，房间锁定时入口置灰；关闭面板、切换房间/模式或更换选择时自动关闭面板并清除预览。
- 帮助 `frontend/app/components/OfficeCanvas/CanvasHelpMenu.vue`：
  - 四项菜单分别打开真实弹窗：快捷键表、工具适用对象/顺序/置灰条件表（含阵列）、空间编辑基础教程（含阵列步骤）、反馈记录模板。
  - 弹窗打开时拦截画布快捷键，Esc/关闭按钮/遮罩可关闭。
- 未改动后端、数据库、CAD；阵列数据沿用现有家具对象与画布保存链路，无新增字段。

## 验证（2026-12-22 本机）

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| `pnpm test:furniture-array` | 通过 | 阵列参数校验、预览/提交偏移公式一致、旋转家具占地图元、1×1 不生成副本 |
| `pnpm build` | 通过 | Nuxt 生产构建成功 |
| `pnpm e2e:canvas-help` | 通过 | Chrome + 独立 `.output` 预览 + 模拟 API：四项帮助内容真实打开，通用图元与对齐入口不存在，阵列入口保留 |
| `pnpm e2e:furniture-array` | 通过 | 选中家具→阵列面板：默认横向 0/纵向 800 并立即显示虚线预览、关闭面板预览消失、移除预览/清除按钮与说明行→修改 2×2 间距 200/300 实时刷新 3 个副本→应用后位置与预览一致、每排独立成组且首件主桌其余续桌、画布显示主桌/续桌→Ctrl+Z 撤销恢复原数量及原主续状态 |
| `git diff --check` | 通过 | 空白检查 |

未执行：真实 Office 后端/PostgreSQL 保存回读联调、Java/CAD 测试（本轮无后端/CAD 文件改动）、人工业务验收、独立 lint/typecheck 与统一 CI。

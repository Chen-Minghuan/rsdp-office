# BUG-002 排版/选品模式内修改建筑约束后保存被反复拦截

日期：2026-12-12

## 现象

空间复核确认后进入家具排版/产品选型，在空间内放门洞净空（或移动/删除建筑约束）后，继续摆放家具或选品时 console 反复报「还有 1 个空间未完成复核确认，请逐个确认或使用「一键复核」后再进入家具排版」，之后所有编辑不再落库，只能回空间总览重新复核才能恢复。复现路径：复核 → 进入排版 → 放门 → 继续放家具。

## 根因

三层问题叠加：

1. **建筑约束被错误纳入空间复核（本次修复）**：`obstacles` 整个数组属于复核快照比对字段（`OfficeSpaceReviewSupport.SNAPSHOT_FIELDS`），放/改/删柱、门、窗、禁放区都会把凭据置 STALE。设施标注不触发，说明设计标注与空间轮廓/比例复核的边界不一致。
2. **门禁误判（本次修复）**：`OfficeService.toCanvasDto` 在读取路径会把复核失效的 design 画布降级为 `overview` 返回；`saveCanvas` 用这个**已降级的** mode 判断 `enteringDesign`（`"design".equals(request.getMode()) && !"design".equals(latest.getMode())`），导致排版模式内的继续保存被误判为「总览 → 排版」进入转换，触发 `requireSpacesReviewConfirmed` 门禁拦截。数据库取证显示 STALE 落库后 8 分钟内所有 design 保存全部失败、零记录。
3. **交互边界缺失（保留现状，另行决策）**：产品选型视图（`view=products`）只切换了右侧面板，画布仍是完整 design 模式，建筑约束可点选/拖动/Delete。曾按「选品页禁用空间编辑」实现后又应要求回退——上游已将「进入家具排版」入口统一落到 view=products 工作区（排版/选品同视图分步骤），整视图禁用会误伤排版步骤，如需收敛应按步骤（schemeStep）禁用。

## 修复

- 后端 `OfficeService`：`toCanvasDto` 拆出 `projectForRead` 参数，重叠投影与 design 降级只在对外读取时生效；`saveCanvas` 改用库内原始 mode 判断 `enteringDesign`。排版/选品中的继续保存不再被进入门禁误拦。
- 后端复核快照移除 `obstacles`：建筑标注与设施标注一致，不再使空间复核失效；轮廓、比例和用途变化仍按原规则失效。旧凭据比对前剥离快照中的 `obstacles`，避免升级后误置 STALE。
- 前端门洞强制贴墙：铰链投影到最近墙段，门扇沿墙生成任意角度扇形，支持斜墙与内开/外开。半径同时受所在墙段剩余长度、其他凹/凸墙边和已有窗约束；创建预览、拖动、数值改半径和换向共用限制。移动已有门洞走 `moveDoorOnWall`：先读取旧墙上的内开/外开状态，再投影到目标墙，跨垂直墙或连续换墙均不翻转；显式「换向」仍可改变开启方向。`zoneLayoutProblem` 对门洞改为“面积重叠或贴附墙线”均合法，其他实体障碍仍要求面积重叠。
- 总览将「剔除区域」与「剔除柱子」合并为一个「剔除区域」入口，模式内切换「画柱子剔除 / 空间相减」。画柱子复用沿墙重描的逐点连线交互：单击加顶点，点击起点或 Enter 完成当前柱形，再连续绘制下一个；采点坐标不按 100mm 取整，预览范围与提交范围一致。沿墙重描与柱形共同复用 `hxy/canvas-selection-clearances` 的 `snapAxisPoint`，下一点按屏幕 8px 容差吸附水平/垂直轴，`SpatialCanvas` 显示实时连线和水平/垂直投影；预览与最终落点共用同一吸轴函数，柱形闭合仍优先识别起点。支持当前柱形逐点、已完成柱形逐个撤销/恢复，也可跨多个房间绘制。柱形按各房间当前剩余轮廓判断，有面积交集才执行差集，无交集一律忽略；整批无交集时静默结束、不修改数据且不产生历史记录。`planColumnCutouts` 先为所有命中房间计算结果，任一有效相交项会形成孔洞或分裂则整批拒绝，未命中房间不变。`cutColumnsFromZones` 将全部新轮廓放入一次 `objectUpdate`，因此一次 Ctrl+Z 恢复所有房间、Ctrl+Y 重新应用整批；原空间 A 减空间 B 能力保留。内部柱形成孔洞时提示改用建筑标注。

## 验证

- 新增回归测试 `designContinuationSaveAfterStalePersistedIsNotGated`、`obstacleChangeDoesNotInvalidateReviewConfirmation` 与 `legacyCredentialWithObstacleSnapshotStaysConfirmed`。
- `mvn -f backend/pom.xml test -Dtest=OfficeSpaceReviewServiceTest`：24/24 通过。
- `frontend/scripts/test-layout-planning.mjs`：覆盖内开/外开贴墙校验、斜墙、短墙、凹墙、同窗避让、改半径、换向、跨墙及连续移动保持内外开、水平/垂直吸轴、斜向不吸轴、单房间与多房间原子剔除、无交集逐项跳过、整批无交集空修改、未命中房间不变、整批孔洞拒绝和分裂限制保留，全部通过；`test-obstacle-window.mjs` 通过。
- `pnpm build` 通过；`node scripts/e2e-space-obstacles.mjs` 通过，实际将外开门从右墙拖到顶墙并验证仍向外开，同时保留半径、换向、移动和窗约束回归。
- `node scripts/e2e-space-review.mjs` 通过（模拟 API）：逐次点击生成四个连线顶点，沿墙重描与柱形均实际验证水平/垂直吸轴、斜向双投影辅助线和最终落点，逐点 Ctrl+Z/Y 与 Enter 完成柱形正常；`137.25mm` 非整百偏移原样进入最终轮廓，不再在完成时改变范围。同一柱形可剔除两个相邻房间，一次撤销恢复双方、一次恢复重新应用双方；整批无交集时静默退出、不修改轮廓且保留此前的恢复记录；原空间相减流程仍通过。真实业务接口联调与人工验收未执行；未提交、未部署。


## 2026-12-16 合并与评审修复

[PR #102](https://github.com/Chen-Minghuan/rsdp-office/pull/102) 评审版本为 `bdb5522d`。合并沿用主线的单房间入场、重叠提示、统一工具栏和价格裁剪。画布保存使用库内原始模式。建筑标注继续参与方案几何快照和排版校验，增删标注只使当前房间的排版确认失效。旧空间复核凭据在比较时兼容原有的建筑标注字段。

- 批量剔除柱形只清除实际改变轮廓的房间的排版确认。跨房间边界关系由现有重叠提示计算。
- 斜墙外开门以端点到同一有限墙段的毫米距离判断贴墙。0.001 mm 吸收浮点误差，墙角单点接触无法通过纯外开校验。
- 门洞换向先求解贴墙位置，失败时提示移动铰链或调整方向，并保留几何、排版状态和画布修订。

前端生产构建、`test:layout-planning`、`test:obstacle-window`、`test:space-boolean` 通过。模拟 API 的 `e2e:space-cutouts-and-doors` 覆盖相邻房间原有 20 mm 重叠、5,300 × 1,370 mm 斜墙上外开门写入，以及 800 mm 墙角门洞换向失败。PR #106 的 `e2e:room-editing` 同样通过。既有 `e2e:space-review` 与 `e2e:space-obstacles` 停在旧「进入家具排版」按钮。

Java 全量共 931 项，0 失败、0 错误、122 跳过。真实数据库联调与业务验收未执行。

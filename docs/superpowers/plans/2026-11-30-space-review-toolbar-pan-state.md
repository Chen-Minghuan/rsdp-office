# 空间核对工具栏交互修正 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 统一中键与空格左拖的临时平移高亮，并将撤销恢复移动到缩放滑动栏左侧。

**Architecture:** 复用 `SpatialCanvas` 已有 `panChange` 事件，把中键平移纳入临时平移状态；在 `SpaceReview` 中只重排历史按钮，不改 store。UI 回归直接断言拖动期间的可见状态和工具栏 DOM 顺序。

**Tech Stack:** Vue 3、Nuxt 4、Playwright、CSS

**Spec:** `docs/superpowers/specs/2026-11-30-space-review-toolbar-pan-state-design.md`

## Global Constraints

- 不永久切换中键手势对应的 `tool`。
- 不修改撤销恢复状态管理、画布几何或相机算法。
- 保留现有未跟踪文件，不纳入提交。

## Review Focus

- 中键按下到松开的状态边界必须与实际平移生命周期一致。
- 指针取消或丢失捕获时不能残留“拖动画布”高亮。
- 空格左拖的既有高亮不能回归。
- 历史按钮移动后禁用状态和点击行为必须保持。
- 小屏换行时历史组与缩放组必须仍可达。

---

### Task 1: 临时平移状态与工具栏分组

**Files:**
- Modify: `frontend/scripts/e2e-smoke.mjs`
- Modify: `frontend/app/components/OfficeCanvas/SpatialCanvas.vue`
- Modify: `frontend/app/components/OfficeCanvas/SpaceReview.vue`
- Modify: `frontend/app/assets/css/space-review.css`

**Interfaces:**
- Consumes: `SpatialCanvas` 的 `panChange(active: boolean)` 和 office store 的 `undo()` / `redo()`。
- Produces: 中键与空格左拖一致的临时高亮；`.review-history` 历史操作组。

- [x] **Step 1: 写失败的 UI 回归断言**

在 `e2e-smoke.mjs` 中断言中键按下期间 pan 按钮 active、select 按钮非 active，松开后反转；断言 `.review-history` 位于 `.review-zoom-slider` 之前，并保留按钮禁用行为。

- [x] **Step 2: 运行回归并确认因当前缺陷失败**

Run: `MOCK_API=1 pnpm e2e:smoke`

Expected: FAIL，失败点为中键期间拖动画布按钮未 active 或历史组不存在。

- [x] **Step 3: 实现最小修正**

让中键开始/结束/取消时通过 `panChange` 上报临时平移；将撤销恢复移入 `.review-history`，置于 `.review-zoom-slider` 左侧，并补充响应式样式。

- [x] **Step 4: 验证相关回归和构建**

Run: `MOCK_API=1 pnpm e2e:smoke`

Expected: PASS

Run: `pnpm build`

Expected: exit 0

- [x] **Step 5: 提交实现**

提交测试、组件、样式、设计和计划文档。

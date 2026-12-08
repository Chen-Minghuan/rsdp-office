# Canvas Zone Type Label Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在单空间设计画布左上角同步展示空间名称和自动布局房间类型。

**Architecture:** 复用现有 `ZONE_TYPES` 作为唯一展示映射，在 `CanvasBoard.vue` 中基于 `designZone.name` 与 `designZone.zoneType` 派生标签。通过现有端到端场景验证首次展示及下拉切换后的响应式同步。

**Tech Stack:** Nuxt 4、Vue 3、TypeScript、Playwright

**Spec:** `docs/superpowers/specs/2026-11-30-canvas-zone-type-label-design.md`

## Global Constraints

- 不新增依赖。
- 不改变 `zoneType` 数据结构、保存和确认失效逻辑。
- 保留空间名称，并使用“名称｜中文类型”格式。

## Review Focus

- 初始类型标签必须来自当前空间而非固定文案。
- 下拉切换类型后标签必须立即更新。
- 未知映射不能导致整个画布标签为空。

---

### Task 1: 同步画布标签与房间类型

**Files:**
- Modify: `frontend/scripts/e2e-module-recommendations.mjs`
- Modify: `frontend/app/components/OfficeCanvas/CanvasBoard.vue`

**Interfaces:**
- Consumes: `ZoneObject.name`、`ZoneObject.zoneType`、`ZONE_TYPES`
- Produces: 画布上可观察的“空间名称｜房间类型”标签

- [x] **Step 1: Write the failing test**

在现有模块推荐端到端场景中，断言初始显示“推荐测试空间｜开放办公区”，切换下拉后显示“推荐测试空间｜会议室”。

- [x] **Step 2: Run test to verify it fails**

Run: `pnpm e2e:module-recommendations`
Expected: FAIL，因为当前标签只显示“推荐测试空间”。

- [x] **Step 3: Implement the minimal label derivation**

在 `CanvasBoard.vue` 导入 `ZONE_TYPES`，增加基于当前 `designZone` 的展示文本，并替换现有只输出名称的标签内容。

- [x] **Step 4: Run focused and build verification**

Run: `pnpm e2e:module-recommendations`
Expected: PASS

Run: `pnpm build`
Expected: exit 0

- [x] **Step 5: Inspect the diff**

Run: `git diff --check` and `git diff -- frontend/app/components/OfficeCanvas/CanvasBoard.vue frontend/scripts/e2e-module-recommendations.mjs`
Expected: 无空白错误，改动仅覆盖计划范围。

## 执行备注

- 验证时发现该端到端用例在 main 上即存在既有竞态：撤销后应用会把恢复的购物车行重新 POST 到服务器，mock 未处理 `POST /cart` 而返回 `[]`，导致行 id 被回写为 undefined，断言偶发失败（基线 3 次跑 2 次失败，与本次改动无关）。
- 已在 mock 中补充 `POST /cart` 按请求回显 `lineId` 的分支（与真实服务端行为一致），修复后功能版本连跑 3 次全部通过。该修复仅限测试 mock，不改变应用行为。

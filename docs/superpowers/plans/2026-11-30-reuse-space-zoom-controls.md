# Reuse Space Zoom Controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the product-scheme canvas the same slider-based zoom control and fit-relative percentage semantics as space review.

**Architecture:** Extract the visual control into a stateless Vue component. Space review keeps its local camera adapter; CanvasBoard exposes fit-relative zoom state and commands through the existing office store/page wiring.

**Tech Stack:** Nuxt 4, Vue 3 Composition API, TypeScript, Playwright script tests.

**Spec:** `docs/superpowers/specs/2026-11-30-reuse-space-zoom-controls-design.md`

## Global Constraints

- Do not change geometry, persistence contracts, backend APIs, or dependencies.
- Preserve unrelated working-tree changes and untracked files.
- Use test-first development and verify the production build.

## Review Focus

- Fit after viewport resize must reset the displayed percentage to 100%.
- Slider values at 10% and 500% must remain finite and centered.
- Product-scheme plus/minus must update the shared canvas, not only the label.
- Space-review behavior and its ALT+wheel hint must remain unchanged.
- Rotation-aware fit must continue to use `fitCanvasZone`.

---

### Task 1: Shared zoom control and camera adapter

**Files:**
- Create: `frontend/app/components/OfficeCanvas/CanvasZoomControl.vue`
- Modify: `frontend/app/components/OfficeCanvas/SpaceReview.vue`
- Modify: `frontend/app/assets/css/space-review.css`
- Modify: `frontend/app/components/OfficeCanvas/CanvasToolbar.vue`
- Modify: `frontend/app/components/OfficeCanvas/CanvasBoard.vue`
- Modify: `frontend/app/pages/canvas.vue`
- Test: `frontend/scripts/e2e-product-scheme.mjs`

**Interfaces:**
- Produces: `CanvasZoomControl` props `percent`, `min`, `max`, `step`; events `zoomOut`, `zoomIn`, `update:percent`, `fit`.
- Produces: `CanvasBoard` exposed methods `fitBoard()`, `setZoomPercent(percent)` and getter-style exposed state `zoomPercent`.

- [ ] Add a product-scheme UI assertion that requires the range slider, 100% after fit, and a changed value after slider input; run it and observe failure because the shared control is absent.
- [ ] Add `CanvasZoomControl.vue` and replace the embedded space-review markup while preserving its adapter and hint.
- [ ] Track the fitted zoom in `CanvasBoard`, implement center-preserving percentage changes, and expose the percentage adapter.
- [ ] Replace the toolbar's fixed buttons with the shared control and wire events through `canvas.vue`.
- [ ] Run the targeted product-scheme and space-review UI tests until green.
- [ ] Run `pnpm build`, inspect `git diff --check`, and review the scoped diff.

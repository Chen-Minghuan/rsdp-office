# Hide Review Obstacles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep building annotations in single-space design while hiding them from the upper-level space review canvas.

**Architecture:** `zone.obstacles` remains the source of truth for layout, area, white-model, and render calculations. `SpaceReview` supplies a view-only scene with no obstacles and removes its obsolete obstacle interaction state, legend, and count; `CanvasBoard` remains unchanged.

**Tech Stack:** Nuxt 4, Vue 3, Pinia, Playwright scripts.

**Spec:** User-approved design in this chat; existing domain background in `docs/tasks/GEOM-011-space-obstacles.md`.

## Global Constraints

- Do not delete or mutate `zone.obstacles` when navigating to review.
- Do not change design-canvas building annotation behavior or layout calculations.
- Do not show building-constraint graphics, legend, or count in `SpaceReview`.

## Review Focus

- Existing obstacles must survive review navigation and re-entry into design.
- Review must hide all obstacle kinds, including windows and door clearances.
- Review geometry metrics may still use obstacles for net-area calculations.
- Space rotation and merge behavior must continue carrying obstacle data.
- Review canvas interactions must not retain dead obstacle-selection state.

---

### Task 1: Isolate building annotations from space review

**Files:**
- Modify: `frontend/app/components/OfficeCanvas/SpaceReview.vue`
- Test: `frontend/scripts/e2e-space-obstacles.mjs`

**Interfaces:**
- Consumes: persisted `ZoneObject.obstacles` managed by the office store.
- Produces: a review-only `SpatialSceneSnapshot` with `obstacles: []`; design mode continues consuming the persisted objects unchanged.

- [x] Add a failing UI regression that creates building annotations, returns to review, asserts graphics/legend/count are absent, then re-enters design and asserts annotations still exist.
- [x] Run `node scripts/e2e-space-obstacles.mjs` and confirm failure on review visibility.
- [x] Remove obstacle rendering and obsolete obstacle interaction state from `SpaceReview.vue` without changing store data.
- [x] Rebuild and rerun the regression to green.
- [x] Run build, space-review, obstacle, and smoke regressions; run `git diff --check` (smoke reached only its pre-existing upload-heading locator and timed out before the changed flow).
- [x] Commit the focused change.

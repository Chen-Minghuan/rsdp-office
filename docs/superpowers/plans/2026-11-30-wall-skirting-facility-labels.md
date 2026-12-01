# Wall Skirting and Facility Labels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace new skirting sketches with wall-snapped drag lines, show window/outlet labels, and constrain editable outlet marker dimensions.

**Architecture:** Extract a reusable wall-line projection from the existing window geometry, while keeping windows as obstacles and skirting as facilities. Centralize point marker limits in the facilities utility so rendering, validation, sanitization, and UI share one contract.

**Tech Stack:** Nuxt 4, Vue 3, TypeScript, SVG canvas, Node assertion scripts, Playwright-style e2e scripts.

**Spec:** `docs/superpowers/specs/2026-11-30-wall-skirting-facility-labels-design.md`

## Global Constraints

- Preserve `SKIRTING` storage in `zone.facilities`, color `#8b5a2b`, normal width 5, selected width 8.
- Point marker default is 150×150 mm; each axis accepts 50–600 mm.
- Facilities remain advisory only and do not deduct area or hard-block layouts.
- Do not modify the user's existing `frontend/scripts/e2e-smoke.mjs` change.

## Review Focus

- Zero-length or tiny wall drags must not create a facility.
- Sloped and finite walls must retain exact projection and endpoint clipping.
- Historical multi-point skirting must remain readable and editable.
- Missing or out-of-range persisted point sizes must render safely at the default.
- Labels must remain screen-readable across zoom and must not intercept pointer input.

---

### Task 1: Shared wall-line geometry

**Files:**
- Modify: `frontend/app/utils/spatial/obstacles.ts`
- Test: `frontend/scripts/test-obstacle-window.mjs`

**Interfaces:**
- Produces: `lineOnZoneWall(zone, start, end): [[number, number], [number, number]] | null`
- Consumed by: `windowOnWall` and the canvas skirting creation path.

- [ ] Add failing assertions for shared finite/sloped wall projection.
- [ ] Run `pnpm test:obstacle-window` and confirm the missing export failure.
- [ ] Extract the projection while preserving existing window behavior.
- [ ] Re-run `pnpm test:obstacle-window` and confirm it passes.

### Task 2: Point marker dimension contract

**Files:**
- Modify: `frontend/app/utils/spatial/facilities.ts`
- Test: `frontend/scripts/test-layout-facilities.mjs`

**Interfaces:**
- Produces: `FACILITY_POINT_MARKER_MIN_MM`, `FACILITY_POINT_MARKER_MAX_MM`, and `pointFacilitySizeProblem`.
- Consumed by: facility validation, sanitizer, and editor UI.

- [ ] Add failing tests for 50/600 mm boundaries and invalid persisted sizes.
- [ ] Run `pnpm test:layout-facilities` and confirm failure.
- [ ] Implement centralized limits, validation, and safe sanitization.
- [ ] Re-run the test and confirm it passes.

### Task 3: Canvas interactions and labels

**Files:**
- Modify: `frontend/app/components/OfficeCanvas/CanvasBoard.vue`
- Modify: `frontend/app/components/OfficeCanvas/CanvasToolbar.vue`
- Modify: `frontend/scripts/e2e-layout-regions.mjs`
- Modify: `frontend/scripts/e2e-space-obstacles.mjs`

**Interfaces:**
- Consumes: `lineOnZoneWall` and point marker constants.
- Produces: drag-to-wall skirting, visible window labels, and bounded point dimension inputs.

- [ ] Add failing UI assertions for skirting drag, window text, outlet text, and bounded size editing.
- [ ] Run targeted e2e checks and confirm expected failures.
- [ ] Implement the minimal canvas and toolbar changes.
- [ ] Re-run targeted e2e checks.

### Task 4: Documentation and verification

**Files:**
- Modify: `docs/tasks/GEOM-015-window-openings.md`
- Modify: `docs/tasks/GEOM-018-spatial-facilities.md`

- [ ] Record implemented behavior and honest verification evidence.
- [ ] Run `pnpm test:obstacle-window` and `pnpm test:layout-facilities`.
- [ ] Run applicable targeted e2e tests.
- [ ] Run `pnpm build`.
- [ ] Run `git diff --check` and review the scoped diff without the user's unrelated file.

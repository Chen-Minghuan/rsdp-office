# 楼层空间模式与文档手画绑定 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 按楼层区分文档手画和图纸识别空间，文档空间手画前灰色、手画后黑色且保留功能分区色块。

**Architecture:** 楼层增加显式 `space_mode`，文档手画几何以 `structureSpaceId` 明确绑定；后端保存/同步负责模式与绑定，前端复用现有手动画区和空间树展示。

**Tech Stack:** Java 21 + Spring Boot + MyBatis-Plus + PostgreSQL；Nuxt 4 + Vue 3 + Pinia + TypeScript；Playwright。

**Spec:** `docs/superpowers/specs/2026-12-15-floor-space-modes-design.md`

## Global Constraints

- 保留现有未提交改动，不重写无关模块，不自动提交或推送。
- 文档手画楼层禁止上传图纸，前后端都必须拦截；其他楼层保持原识别流程。
- 不使用同名匹配绑定文档空间；只允许 `structureSpaceId` 或已有 `canvas_zone_id` 绑定。
- 名称：文档未画灰、已画黑；色块：自定义分区色优先，识别空间沿用用途色板，未分区手画空间灰色。
- 验证：`mvn -f backend/pom.xml test`、`frontend/pnpm build`、相关 Playwright 模拟回归；真实 AI/真实后端联调不得用 mock 代替记录。

---

### Task 1: 楼层模式持久化与接口契约

**Files:**
- Create: `backend/src/main/resources/db/migrations/20261215_floor_space_mode.sql`
- Modify: `backend/src/main/resources/db/schema.sql`、`backend/src/main/java/com/rsdp/officeproduct/importer/config/SchemaInitializer.java`
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/office/entity/OfficeDesignFloor.java`
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/office/dto/OfficeFloorDto.java`
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/office/dto/SpaceStructureDto.java`
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/office/service/OfficeProjectService.java`
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/office/service/SpaceStructureService.java`
- Test: `backend/src/test/java/com/rsdp/officeproduct/importer/office/service/SpaceStructureServiceTest.java`

**Interfaces:**
- Produces: `spaceMode` values `UNDECIDED | DOCUMENT_MANUAL | DRAWING_RECOGNITION` on `OfficeDesignFloor`, `OfficeFloorDto`, `SpaceStructureDto.Floor`.

- [x] **Step 1: Write failing tests**

Add assertions to `SpaceStructureServiceTest`:
```java
seedFloor(F1, "1F", 0);
var floor = new SpaceStructureDto.Floor(F1, "1F", 0,
    List.of(new SpaceStructureDto.Zone(null, "会议区", "#FACC15", 0,
        List.of(new SpaceStructureDto.Space(null, "会议室", 0, null)))), List.of());
service.save(PROJECT_ID, new SpaceStructureDto(PROJECT_ID, List.of(floor)));
assertEquals("DOCUMENT_MANUAL", floors.getFirst().getSpaceMode());
assertEquals("DOCUMENT_MANUAL", service.get(PROJECT_ID).floors().getFirst().spaceMode());
```
Add recognition assertion to canvas sync test:
```java
seedCanvas(F1, "[]", "[{\"id\":\"CZ-1\",\"kind\":\"zone\",\"name\":\"会议室\",\"sourceAnalysisId\":\"FPA-1\"}]");
synchronizer.syncFloorFromCanvas(F1);
assertEquals("DRAWING_RECOGNITION", floors.getFirst().getSpaceMode());
```

- [x] **Step 2: Run tests and confirm they fail**

Run: `mvn -f backend/pom.xml -Dtest=SpaceStructureServiceTest test`
Expected: `getSpaceMode()` / `spaceMode()` missing or current value is null.

- [x] **Step 3: Implement schema, entity and DTO changes**

- Add `space_mode varchar(32) not null default 'UNDECIDED'` to `office_design_floor` in `schema.sql` and migration; register migration in `SchemaInitializer`.
- Backfill `DRAWING_RECOGNITION` for floors with `sourceAnalysisId`, `source=recognition`, or `geometrySource=ai_vision/cad_geometry`; backfill `DOCUMENT_MANUAL` for remaining floors with `office_project_space` rows.
- Add `spaceMode` to entity and DTOs; map it in `OfficeProjectService.toFloorDto` and `SpaceStructureService.assemble`.
- In `SpaceStructureService.save`, mark `DOCUMENT_MANUAL` only for floors with at least one zone or ungrouped space. Do not change `DRAWING_RECOGNITION` back to `UNDECIDED`.

- [x] **Step 4: Run tests and confirm they pass**

Run: `mvn -f backend/pom.xml -Dtest=SpaceStructureServiceTest test`
Expected: all assertions pass, including existing save/sync cases.

- [x] **Step 5: Validate DDL safely**

Run the migration inside `begin; … rollback;` on local PostgreSQL.
Expected: ALTER/UPDATE succeed and transaction rolls back.

---

### Task 2: 图纸上传模式拦截

**Files:**
- Create: `backend/src/main/java/com/rsdp/officeproduct/importer/office/service/SpaceFloorModeService.java`
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/controller/FloorPlanController.java`
- Test: `backend/src/test/java/com/rsdp/officeproduct/importer/office/service/SpaceFloorModeServiceTest.java`
- Test: `backend/src/test/java/com/rsdp/officeproduct/importer/controller/FloorPlanControllerTest.java`

**Interfaces:**
- Consumes: `OfficeDesignFloor.spaceMode`.
- Produces: `modeOf(floorId)`, `markDocumentManual(floorId)`, `markDrawingRecognition(floorId)`, `requireDrawingAllowed(floorId)`.

- [x] **Step 1: Write failing tests**

`SpaceFloorModeServiceTest`:
```java
when(floor.getSpaceMode()).thenReturn("DOCUMENT_MANUAL");
BusinessException error = assertThrows(BusinessException.class,
    () -> service.requireDrawingAllowed("OFLR-1"));
assertTrue(error.getMessage().contains("不能再上传图纸"));
verify(floorMapper, never()).updateById(any());
```
`FloorPlanControllerTest` standalone MockMvc:
```java
doThrow(new BusinessException("当前楼层已选择文档手画空间，不能再上传图纸"))
    .when(modeService).requireDrawingAllowed("OFLR-1");
mvc.perform(multipart("/api/v1/floor-plan/analyze")
    .file(new MockMultipartFile("image", "a.png", "image/png", new byte[100]))
    .param("projectId", "OFLR-1"))
    .andExpect(status().isBadRequest());
verify(floorPlanService, never()).analyze(any(), any(), any(), any(), any(), any(), anyInt());
```

- [x] **Step 2: Run tests and confirm they fail**

Run: `mvn -f backend/pom.xml -Dtest=SpaceFloorModeServiceTest,FloorPlanControllerTest test`
Expected: guard missing; analyze proceeds.

- [x] **Step 3: Implement mode service and controller guard**

`SpaceFloorModeService` reads floor, defaults blank mode to `UNDECIDED`, marks modes only from `UNDECIDED`, and throws `BusinessException("当前楼层已选择文档手画空间，不能再上传图纸；如需识别，请清空楼层数据后重选")` for `DOCUMENT_MANUAL`.
`FloorPlanController.analyze` calls `requireDrawingAllowed(projectId)` before background or synchronous analyze.

- [x] **Step 4: Run tests and confirm they pass**

Run the same command. Expected: PASS.

---

### Task 3: 画布同步改为按 ID 绑定与识别标记

**Files:**
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/office/service/SpaceStructureCanvasSynchronizer.java`
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/office/service/SpaceStructureService.java`
- Test: `backend/src/test/java/com/rsdp/officeproduct/importer/office/service/SpaceStructureServiceTest.java`

**Interfaces:**
- Consumes: `SpaceFloorModeService` and zone JSON fields `structureSpaceId`, `sourceAnalysisId`, `source`, `geometrySource`.
- Produces: explicit binding for manual zones; no same-name binding/auto-add for `DOCUMENT_MANUAL`.

- [x] **Step 1: Write failing tests**

Add test:
```java
seedFloor(F1, "1F", 0);
floors.getFirst().setSpaceMode("DOCUMENT_MANUAL");
seedSpace(S1, PROJECT_ID, F1, null, "会议室", 0, null);
seedCanvas(F1, "[]", "[{\"id\":\"CZ-1\",\"kind\":\"zone\",\"name\":\"会议室\"},"
    + "{\"id\":\"CZ-2\",\"kind\":\"zone\",\"name\":\"会议室\",\"structureSpaceId\":\"" + S1 + "\"}]");
synchronizer.syncFloorFromCanvas(F1);
assertEquals("CZ-2", space(S1).getCanvasZoneId());
assertEquals(1, spaces.size(), "文档手画楼层不按同名绑定或补入其他画布空间");
```
Add recognition mode assertion:
```java
floors.getFirst().setSpaceMode("UNDECIDED");
seedCanvas(F1, "[]", "[{\"id\":\"CZ-9\",\"kind\":\"zone\",\"name\":\"办公区\",\"sourceAnalysisId\":\"FPA-1\"}]");
synchronizer.syncFloorFromCanvas(F1);
assertEquals("DRAWING_RECOGNITION", floors.getFirst().getSpaceMode());
```

- [x] **Step 2: Run tests and confirm they fail**

Run: `mvn -f backend/pom.xml -Dtest=SpaceStructureServiceTest test`
Expected: `CZ-1` incorrectly binds or new canvas spaces are added.

- [x] **Step 3: Implement binding rules**

Extend canvas zone record with `structureSpaceId/sourceAnalysisId/source/geometrySource`.
Bind `structureSpaceId` first. Only when floor mode is not `DOCUMENT_MANUAL`, allow existing-name binding and auto-add. Mark `DRAWING_RECOGNITION` for recognition-source zones. Keep stale binding cleanup for deleted canvas zones.

- [x] **Step 4: Run tests and confirm they pass**

Run the same command. Expected: PASS.

---

### Task 4: 前端空间状态与文档楼层上传禁用

**Files:**
- Modify: `frontend/app/types/workspace.ts`
- Modify: `frontend/app/utils/spaceStructureDraft.ts`
- Modify: `frontend/app/components/SpatialStructureSection.vue`
- Modify: `frontend/app/components/ProjectDrawingRecognition.vue`
- Test: `frontend/scripts/test-space-structure.mjs`
- Test: `frontend/scripts/e2e-space-structure.mjs`

**Interfaces:**
- Produces: `FloorSpaceMode`, `SidebarSpaceItem.pendingManual`, `selectSpace(space, floorId)` with `drawSpaceId` navigation.

- [x] **Step 1: Write failing tests**

Pure test:
```js
const manual = sidebarSpacesForFloor({ ...recognizedFloor, spaceMode: 'DOCUMENT_MANUAL' }, [])
assert.equal(manual[0].pendingManual, true)
assert.equal(manual[0].color, NEUTRAL_SPACE_COLOR)
const grouped = sidebarSpacesForFloor({ floors: [] }.floors?.[0], [])
assert.equal(grouped[0].color, '#FACC15')
```
Browser test:
- Set `spaceMode='DOCUMENT_MANUAL'` in the mocked saved structure.
- Assert unbound name computed color is gray while swatch remains custom zone color.
- Click an unbound space and assert URL is `/canvas?floorId=OFLR-1&drawSpaceId=OSP-1`.
- Open drawing page and assert upload tab is disabled or absent and manual tab active.

- [x] **Step 2: Run tests and confirm they fail**

Run: `node scripts/test-space-structure.mjs` and `node scripts/e2e-space-structure.mjs`.
Expected: pending flag absent; unbound click still goes to drawing upload page.

- [x] **Step 3: Implement mode display and upload gating**

- Add `spaceMode` to `WorkspaceFloor` and `SpaceStructureFloor`; add `pendingManual` to `SidebarSpaceItem`.
- For `DOCUMENT_MANUAL`, ungrouped swatches stay neutral gray; recognition keeps `spaceCategoryColor`.
- Style `.row.pending-manual .truncate` gray; bound names remain black.
- Clicking unbound space activates clicked floor then routes to `/canvas?floorId=…&drawSpaceId=space.spaceId`; bound space uses the clicked floor too.
- In `ProjectDrawingRecognition`, force manual tab for `DOCUMENT_MANUAL`, disable upload entry and reject `recognizeFile` with the mode message.

- [x] **Step 4: Run tests and confirm they pass**

Rebuild then run both scripts. Expected: PASS.

---

### Task 5: 手画几何绑定与完成后显示

**Files:**
- Modify: `frontend/app/types/office.ts`
- Modify: `frontend/app/stores/office.ts`
- Modify: `frontend/app/components/OfficeCanvas/SpaceReview.vue`
- Modify: `frontend/scripts/e2e-space-structure.mjs`

**Interfaces:**
- Consumes: `route.query.drawSpaceId`, structure space with `spaceId`, `canvasZoneId`, `name`.
- Produces: `ZoneObject.structureSpaceId`; `store.addDrawnZone(polygon, asMm, target?: { structureSpaceId: string, name: string })`.

- [x] **Step 1: Write failing browser test**

- Click unbound `洽谈室` and wait for `data-testid="sketch-bar"`.
- Drag rectangle on `img[aria-label="空间核对画布"]`.
- Mock canvas PUT to keep `structureSpaceId`, and mock synchronizer to set `canvasZoneId` on the matching planned space.
- Assert saved zone has `structureSpaceId='OSP-1'` and tree space name becomes black while swatch stays custom color.

- [x] **Step 2: Run test and confirm it fails**

Run: `node scripts/e2e-space-structure.mjs`.
Expected: new zone is named `手动空间 …`, no binding, name stays gray.

- [x] **Step 3: Implement target binding**

- Add `structureSpaceId?: string` to `ZoneObject`.
- Extend `addDrawnZone` with optional target and override zone name/structureSpaceId.
- In `SpaceReview`, resolve `drawSpaceId` in current floor structure; start sketch automatically; save with the target; clear query after success.
- Refresh structure after canvas save so `pendingManual=false` when backend binding is returned.

- [x] **Step 4: Run tests and confirm they pass**

Rebuild and run `e2e-space-structure`, `e2e-space-review`, `e2e-project-floors`.
Expected: PASS without breaking generic hand-drawing.

---

### Task 6: 全量回归与文档收尾

**Files:**
- Modify: `docs/tasks/WORKSPACE-009-space-structure-tree.md`
- Modify: `docs/status.md`
- Modify: `docs/superpowers/specs/2026-12-15-floor-space-modes-design.md` (only if implementation evidence differs)

- [x] **Step 1: Run full backend tests**

Run: `mvn -f backend/pom.xml test`
Expected: all tests pass; record count and skips.

- [x] **Step 2: Run frontend build and regressions**

Run:
```bash
cd frontend
pnpm build
node scripts/test-space-structure.mjs
node scripts/e2e-space-structure.mjs
node scripts/e2e-project-floors.mjs
node scripts/e2e-project-permissions.mjs
node scripts/e2e-sidebar-collapse.mjs
node scripts/e2e-workspace-isolation.mjs
```
Then run `e2e-workflows` on a separate production preview via `BASE_URL`.
Expected: all pass.

- [x] **Step 3: Browser visual check and docs**

Capture the space tree with one pending gray name, one drawn black name and preserved swatches; review upload-disabled manual floor. Record actual mock evidence and untested real-AI/backend gaps in task/status docs.

- [x] **Step 4: Final checks**

Run `git diff --check`. Do not commit or push unless the user explicitly requests it.

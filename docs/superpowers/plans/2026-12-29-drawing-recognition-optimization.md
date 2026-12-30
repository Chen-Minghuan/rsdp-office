# Drawing Recognition Optimization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make image/PDF space drafts faster and more accurate through page precheck, focused prompts, bounded label grounding, non-blocking dimension evidence, and traceable execution records.

**Architecture:** Keep the existing `FloorPlanJobService` background task and `QwenVisionClient` model boundary. Precheck runs after the durable preview; space and label recognition retain their concurrent path, while dimension recognition runs as a supplement persisted only after the space draft is ready. Prompt resources carry versions and use the five agreed sections.

**Tech Stack:** Java 17, Spring Boot, Jackson, RestTemplate, JUnit 5, Mockito, MockRestServiceServer, PDFBox/ImageIO.

**Spec:** `docs/superpowers/specs/2026-12-29-drawing-recognition-optimization-design.md`

## Global Constraints

- Work on `yxj/optimize-drawing`; preserve unrelated changes and do not modify CAD behavior.
- No production behavior without a failing test first; run each targeted test red, then green.
- Fixed model and image settings for A/B evidence; no automatic retries.
- No dimension UI or automatic canvas scaling; no functional-zone async rewrite.
- No git commit/push unless the user explicitly requests it.

---

## Execution status

- 用户后续取消页面预检：Task 2 及上传/识别预检相关实现已完整回退移除，历史试跑只保留为实验记录。


- Tasks 1–6: implemented and verified on 2026-12-29.
- Task 7: final Java full suite passed after precheck removal (1149 tests, 148 skipped); Gemini 3-sample smoke completed (FL053 BLOCK, BL030 REVIEW, FL046 PASS); 12～18-sample baseline acceptance remains pending.

### Task 1: Versioned five-section prompt resources

**Files:**
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/service/prompt/PromptResources.java`
- Create: `backend/src/test/java/com/rsdp/officeproduct/importer/service/prompt/PromptResourcesTest.java`
- Create: `backend/src/main/resources/prompts/vision/page-precheck.md`
- Create: `backend/src/main/resources/prompts/vision/space-recognition.md`
- Create: `backend/src/main/resources/prompts/vision/room-labels.md`
- Create: `backend/src/main/resources/prompts/vision/dimension-recognition.md`
- Create: `backend/src/main/resources/prompts/vision/functional-zone-classification.md`
- Modify: `backend/src/main/resources/prompts/vision/furniture-recognition.md`

**Interfaces:**
- Produces: `PromptResources.VersionedPrompt(String body, String version)` and `PromptResources.loadVersioned(String path)`; version header is `<!-- prompt-version: 1.0.0 -->`.

- [ ] Write a failing test that loads each vision prompt, asserts a readable version, and asserts the five section headings `## role`, `## task`, `## context`, `## output`, `## constraints`.
- [ ] Run `mvn -f backend/pom.xml -Dtest=PromptResourcesTest test` and confirm failure because versioned loading/resources do not exist.
- [ ] Implement the record and parser:

```java
public record VersionedPrompt(String body, String version) {}
public static VersionedPrompt loadVersioned(String path) {
    String body = load(path);
    String firstLine = body.lines().findFirst().orElse("");
    if (!firstLine.matches("<!-- prompt-version: [0-9]+\\.[0-9]+\\.[0-9]+ -->")) {
        throw new IllegalStateException("AI 提示词缺少版本头：" + path);
    }
    return new VersionedPrompt(body, firstLine.substring(22, firstLine.length() - 4));
}
```

- [ ] Write concise prompts using the frozen space/precheck/dimension rules; retain existing furniture direction and fixed-size contracts while regrouping them under the five headings.
- [ ] Re-run the targeted test green.

### Task 2: Page precheck with fail-open degradation

**Files:**
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/service/VisionImagePreparer.java`
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/service/QwenVisionClient.java`
- Create: `backend/src/test/java/com/rsdp/officeproduct/importer/service/QwenVisionClientPrecheckTest.java`

**Interfaces:**
- Produces: `String VisionImagePreparer.precheckDataUri(PreparedImage image)` using a maximum 1024px edge.
- Produces: `ObjectNode QwenVisionClient.precheckPage(PreparedImage image)` with `status=PASS|BLOCK|REVIEW`, `pageType`, `confidence`, `reason`, `providerRequestId`, `model`, and prompt versions.
- Blocks only high-confidence `MULTI_SCHEME`, `MULTI_FLOOR`, or `NON_FLOOR_PLAN`; malformed responses, HTTP failures, and `UNCLEAR` return `REVIEW`.

- [ ] Write failing MockRestServiceServer tests for PASS, three BLOCK categories, mixed auxiliary drawings, malformed JSON, and HTTP 500.
- [ ] Run the tests and confirm the method is missing.
- [ ] Implement the 1024px PNG derivative and one short JSON request (`max_tokens=1024`, `temperature=0`) using `page-precheck.md`.
- [ ] Re-run tests green and decode the request image in one test to prove its longest edge is at most 1024 while the standard image is unchanged.

### Task 3: Focused space request and bounded label grounding

**Files:**
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/config/VisionProperties.java`
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/service/QwenVisionClient.java`
- Modify: `backend/src/test/java/com/rsdp/officeproduct/importer/service/QwenVisionClientTest.java`
- Create: `backend/src/test/java/com/rsdp/officeproduct/importer/service/QwenVisionClientLabelTimeoutTest.java`

**Interfaces:**
- Adds: `VisionProperties.labelGroundingGraceMs`, default `15000`.
- `recognizePrepared` sends only the standard image and space prompt; dimension crops/line images are exclusive to `recognizeDimensions`.
- Main completion waits at most the configured grace for labels, then merges `status=UNAVAILABLE`, records `labelGroundingTimedOut=true`, and uses primary `labelBbox` evidence.

- [ ] Write a failing payload test proving the space request contains no dimension prompt, `dimensionReferences`, `dimensionText`, or dimension crop images.
- [ ] Write failing tests for label completion before main, completion inside grace, timeout fallback, primary failure cancellation, and late label results not mutating the completed result.
- [ ] Run tests red; use a small test grace such as 50ms for the timeout case.
- [ ] Split space and dimension request builders, retain existing normalization/refinement contracts, and implement timed `Future.get` with cancellation and fallback.
- [ ] Re-run the new tests and existing `QwenVisionClientTest` green.

### Task 4: Non-blocking dimension supplement and execution records

**Files:**
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/service/RecognitionProgress.java`
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/service/FloorPlanJobService.java`
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/service/FloorPlanDimensionService.java`
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/service/FloorPlanService.java`
- Modify: `backend/src/test/java/com/rsdp/officeproduct/importer/service/FloorPlanJobServiceTest.java`
- Modify: `backend/src/test/java/com/rsdp/officeproduct/importer/service/FloorPlanDimensionServiceTest.java`
- Create: `backend/src/test/java/com/rsdp/officeproduct/importer/service/RecognitionProgressTest.java`

**Interfaces:**
- Adds: `RecognitionProgress.supplement(String name, String status, long since)` producing `processing.supplement.dimensions={status,elapsedMs}` even after main `DONE`.
- Adds: `FloorPlanDimensionService.completeBackground(String analysisId, int revision, JsonNode result)` persisting only dimension fields through revision CAS; it never changes rooms, unit resolution, or canvas data.
- Job order: precheck → start dimension future → space completion/DONE → persist dimension supplement → publish supplement status.

- [ ] Write a failing job test that blocks the dimension future, verifies `completeBackground` and `DONE` occur before dimension release, then verifies a late dimension result is persisted without another space save.
- [ ] Write failing tests for precheck BLOCK preventing all recognition calls, precheck REVIEW continuing, dimension failure preserving the completed draft, and stale revision rejection.
- [ ] Write a failing progress test proving supplement updates do not reopen or replace main `DONE`.
- [ ] Run tests red, then implement the minimal orchestration and CAS supplement persistence.
- [ ] Add prompt-version/model/request-id fields and stage timings for precheck, labels, spaces, dimensions, contours, zones, and save without logging API keys or image data.
- [ ] Re-run targeted tests green.

### Task 5: Functional-zone prompt externalization and timing

**Files:**
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/service/SpaceFunctionalZoneClassifier.java`
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/service/FloorPlanService.java`
- Modify: `backend/src/test/java/com/rsdp/officeproduct/importer/service/SpaceFunctionalZoneClassifierTest.java`

**Interfaces:**
- Keeps `List<String> classify(List<RoomBrief> rooms)` unchanged.
- Adds `static String promptVersion()` and records `functionalZonePromptVersion` plus `functionalZoneTimingMs` in the recognition raw result.

- [ ] Write a failing test proving the classifier request uses the external five-section prompt and existing fallback behavior remains unchanged.
- [ ] Run red, replace the inline prompt with the versioned resource, and record the synchronous timing in `applyFunctionalZones`.
- [ ] Re-run classifier and floor-plan service tests green.

### Task 6: Configuration and architecture documentation

**Files:**
- Modify: `backend/src/main/resources/application.yml`
- Modify: `docs/vision-configuration.md`
- Modify: `docs/architecture.md`
- Modify: `docs/status.md`
- Create: `docs/tasks/RECOG-004-drawing-recognition-optimization.md`

- [ ] Document `rsdp.vision.label-grounding-grace-ms=15000`, prompt versions/files, precheck fail-open behavior, non-blocking dimension reports, and unchanged manual calibration.
- [ ] Record exact executed tests and clearly separate MockRestServiceServer/UI-mock evidence from real-model acceptance.
- [ ] Run `git diff --check` and check changed documentation links.

### Task 7: Verification and limited real-sample acceptance

**Files:**
- Update: `docs/tasks/RECOG-004-drawing-recognition-optimization.md`
- Update: `docs/status.md`

- [ ] Run `mvn -f backend/pom.xml test` and record actual totals/failures.
- [ ] Select representative samples and write expected precheck/spaces/exclusions/dimensions; ask the user only about ambiguous business boundaries.
- [ ] With the configured real model, run 3 samples first and inspect request counts, prompt versions, raw outputs, stage timings, and failures.
- [ ] Run the agreed 12～18 sample baseline/comparison only after the 3-sample evidence is coherent; report quality and full draft P50/P90.
- [ ] Do not expand to 52 groups without explicit user confirmation; never describe mocked responses as real recognition acceptance.

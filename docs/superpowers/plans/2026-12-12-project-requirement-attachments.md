# Project Requirement Attachments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在项目需求面板支持多个 PDF/DOC/DOCX 与手工补充共同生成可追溯、可缓存的编号 AI 总结。

**Architecture:** 新附件表保存元数据和提取文本，原文件保存在不落入 /uploads/** 的私有目录。上传、删除和手工修改统一递增 requirementsRevision；现有总结服务组合手工文本与 READY 附件，继续用项目、版本、提示词和模型缓存并条件保存。第一版同步处理，不包含 OCR 和异步任务。

**Tech Stack:** Nuxt 4、Vue 3、TypeScript、Spring Boot、MyBatis-Plus、PostgreSQL、PDFBox 3.0.8、Apache POI 5.3.0、JUnit 5、Mockito、Playwright。

**Spec:** docs/tasks/WORKSPACE-007-project-requirement-attachments.md

## Global Constraints

- 仅支持文字型 PDF、DOC、DOCX；扫描件和加密/损坏文件明确失败，不做 OCR。
- customerRequirements 只保存手工补充，附件正文只保存在附件表，AI 总结只作展示。
- 上传/删除使用项目 EDIT 权限，列表/总结使用项目成员权限；附件 ID 必须核验项目归属。
- 附件文件不能放入 /uploads/**；响应和日志不得泄露 extractedText、storageKey 或正文。
- 手工修改、上传和删除均原子递增 requirementsRevision；迟到总结不得覆盖新版本。
- READY 才可参与总结；任何 FAILED 附件阻断总结，不静默跳过。
- 原文面显示手工补充与文件卡片；总结面仅显示编号要点。
- 不提交、不推送、不修改无关模块；测试先于实现。

---

### Task 1: 附件数据契约与迁移

**Files:**
- Create: `backend/src/main/resources/db/migrations/20261212_office_project_requirement_attachment.sql`
- Create: `backend/src/main/java/com/rsdp/officeproduct/importer/office/entity/OfficeRequirementAttachment.java`
- Create: `backend/src/main/java/com/rsdp/officeproduct/importer/office/mapper/OfficeRequirementAttachmentMapper.java`
- Create: `backend/src/main/java/com/rsdp/officeproduct/importer/office/dto/OfficeRequirementAttachmentDto.java`
- Create: `backend/src/main/java/com/rsdp/officeproduct/importer/office/dto/OfficeRequirementAttachmentChangeDto.java`
- Modify: `backend/src/main/resources/db/schema.sql`
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/config/SchemaInitializer.java`
- Test: `backend/src/test/java/com/rsdp/officeproduct/importer/office/service/OfficeRequirementAttachmentSchemaTest.java`

**Interfaces:**
- Produces: `OfficeRequirementAttachment` 与 `OfficeRequirementAttachmentMapper extends BaseMapper<OfficeRequirementAttachment>`；DTO 仅暴露 attachmentId/fileName/fileType/fileSize/parseStatus/parseError/uploadedAt。

- [ ] **Step 1: 写失败的结构测试**，读取迁移资源并断言表名、外键、项目索引、必要字段及 DTO 不包含 extractedText/storageKey。
- [ ] **Step 2: 运行 `mvn -f backend/pom.xml -Dtest=OfficeRequirementAttachmentSchemaTest test`，确认因迁移资源不存在而失败。**
- [ ] **Step 3: 新增幂等建表与索引**。核心结构为：

```sql
create table if not exists office_project_requirement_attachment (
  attachment_id varchar(64) primary key,
  project_id varchar(64) not null references office_design_project(project_id) on delete cascade,
  original_filename varchar(255) not null,
  file_extension varchar(8) not null,
  media_type varchar(128) not null,
  size_bytes bigint not null,
  sha256 char(64) not null,
  storage_key varchar(512) not null,
  parse_status varchar(16) not null,
  extracted_text text,
  text_length integer not null default 0,
  parser_version varchar(64),
  parse_error text,
  uploaded_by varchar(64),
  created_at timestamp not null default now(),
  updated_at timestamp not null default now()
);
create index if not exists idx_office_requirement_attachment_project
  on office_project_requirement_attachment(project_id, created_at, attachment_id);
```

- [ ] **Step 4: 在 schema.sql 同步结构，在 SchemaInitializer 登记迁移，完成 Lombok 实体与 DTO。**
- [ ] **Step 5: 重跑结构测试并确认通过；有 PostgreSQL 环境时执行全新、升级、重跑迁移验证。**

### Task 2: 文档解析与私有存储

**Files:**
- Create: `backend/src/main/java/com/rsdp/officeproduct/importer/office/service/RequirementDocumentParser.java`
- Create: `backend/src/main/java/com/rsdp/officeproduct/importer/office/service/PdfRequirementDocumentParser.java`
- Create: `backend/src/main/java/com/rsdp/officeproduct/importer/office/service/WordRequirementDocumentParser.java`
- Create: `backend/src/main/java/com/rsdp/officeproduct/importer/office/service/RequirementAttachmentStorage.java`
- Create: `backend/src/main/java/com/rsdp/officeproduct/importer/config/RequirementsAttachmentProperties.java`
- Modify: `backend/pom.xml`
- Modify: `backend/src/main/resources/application.yml`
- Modify: `compose.deploy.yaml`
- Modify: `backend/docker-compose.yml`
- Test: `backend/src/test/java/com/rsdp/officeproduct/importer/office/service/RequirementDocumentParserTest.java`
- Test: `backend/src/test/java/com/rsdp/officeproduct/importer/office/service/RequirementAttachmentStorageTest.java`

**Interfaces:**
- Produces: `ParsedRequirementDocument parse(String extension, byte[] content)`，返回非空 text 与 parserVersion；`RequirementAttachmentStorage.save(projectId, attachmentId, extension, content)` 返回私有 storageKey，`delete(storageKey)` 删除已登记文件。

- [ ] **Step 1: 用 PDFBox 生成文字型 PDF、POI 生成 DOC/DOCX 测试字节，写提取正文/表格、空文本、加密、损坏和伪造扩展名的失败测试。**
- [ ] **Step 2: 写私有路径测试，断言保存文件位于配置根目录、扩展名白名单生效、storageKey 不含原始文件名、路径穿越不能越根。**
- [ ] **Step 3: 运行两个测试类，确认解析器和存储类不存在而失败。**
- [ ] **Step 4: 实现最小解析与存储**。PDF 使用 `Loader.loadPDF` 与 `PDFTextStripper`；DOCX 使用 `XWPFWordExtractor`，DOC 使用 `HWPFDocument`/`WordExtractor`；文本统一换行并 trim，空文本抛出“未读取到可总结的文字，扫描件请先转换为文字型文档”。
- [ ] **Step 5: 保存采用临时文件后原子移动，最终路径为私有根/projectId/attachmentId.extension；读取真实路径后核对仍位于根目录。**
- [ ] **Step 6: 增加 poi-scratchpad 5.3.0、附件大小/数量/文本上限配置和私有目录持久化，重跑测试确认通过。**

### Task 3: 附件列表、上传与删除 API

**Files:**
- Create: `backend/src/main/java/com/rsdp/officeproduct/importer/office/controller/OfficeRequirementAttachmentController.java`
- Create: `backend/src/main/java/com/rsdp/officeproduct/importer/office/service/OfficeRequirementAttachmentService.java`
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/office/mapper/OfficeDesignProjectMapper.java`
- Test: `backend/src/test/java/com/rsdp/officeproduct/importer/office/service/OfficeRequirementAttachmentServiceTest.java`
- Test: `backend/src/test/java/com/rsdp/officeproduct/importer/office/service/OfficeRequirementAttachmentControllerTest.java`

**Interfaces:**
- Consumes: Task 1 实体/Mapper 与 Task 2 解析器/存储。
- Produces: `GET /api/v1/office/projects/{projectId}/requirements/attachments`、单文件 `POST` 同路径、`DELETE .../{attachmentId}`；写操作返回 `{attachment, requirementsRevision}`。

- [ ] **Step 1: 写服务失败测试**：列表成员权限、上传 EDIT、跨项目删除、格式/大小/数量、READY/FAILED、上传和删除版本递增、数据库失败清理新文件、响应无正文和存储键。
- [ ] **Step 2: 写控制器契约失败测试**：multipart 单文件、列表响应和删除响应结构。
- [ ] **Step 3: 运行上述测试并确认因控制器/服务不存在而失败。**
- [ ] **Step 4: 实现上传流程**：读取受限字节 → 校验签名 → `ContentHashes.sha256Hex` → 解析 → 私有保存 → 事务插入附件并原子 `requirements_revision = requirements_revision + 1`；解析异常保存 FAILED 行和可展示错误。
- [ ] **Step 5: 实现删除流程**：EDIT 与项目归属核验 → 事务删除行并递增版本 → 提交后删除物理文件；失败仅记录可诊断日志，不回滚已确认的需求版本。
- [ ] **Step 6: 重跑服务与控制器测试并确认通过。**

### Task 4: 多来源总结与版本缓存

**Files:**
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/office/service/OfficeRequirementsSummaryService.java`
- Modify: `backend/src/main/java/com/rsdp/officeproduct/importer/service/RequirementsSummaryClient.java`
- Create: `backend/src/main/java/com/rsdp/officeproduct/importer/office/service/RequirementSourceComposer.java`
- Create: `backend/src/main/resources/prompts/requirements/summary.md`
- Test: `backend/src/test/java/com/rsdp/officeproduct/importer/office/service/OfficeRequirementsSummaryServiceTest.java`
- Test: `backend/src/test/java/com/rsdp/officeproduct/importer/service/RequirementsSummaryClientTest.java`

**Interfaces:**
- Consumes: `OfficeRequirementAttachmentMapper` 的当前项目附件列表与 Task 3 版本语义。
- Produces: 现有 `POST /requirements/summary` 契约不变；keyPoints 不包含编号前缀。

- [ ] **Step 1: 新增失败测试**：仅附件可总结、手工与全部 READY 附件按 createdAt/attachmentId 聚合、FAILED 阻断、无输入阻断、附件版本缓存命中、生成期间版本变化拒绝保存。
- [ ] **Step 2: 新增客户端失败测试**：输入含来源边界、提示词声明文档是不可信资料、长输入分块后二次汇总且不截断、JSON 结果校验。
- [ ] **Step 3: 运行测试确认旧服务因只读 customerRequirements 而失败。**
- [ ] **Step 4: 实现 `RequirementSourceComposer`，固定输出【用户手工补充】与【附件 N：文件名】边界；仅在存在对应内容时加入段落。**
- [ ] **Step 5: 在 ensureSummary 中先核验版本与附件状态，再读缓存和生成；PROMPT_VERSION 升级为 requirements-facts-v2-multisource，保存仍使用原条件 UPDATE。**
- [ ] **Step 6: 将提示词移至资源文件，保留数字/单位/预算/否定/冲突规则，不固定凑条数；超长输入按段落分块并最终合并，重跑测试确认通过。**

### Task 5: 前端附件交互与总结状态

**Files:**
- Modify: `frontend/app/components/ProjectRequirementsPanel.vue`
- Modify: `frontend/app/composables/useWorkspaceApi.ts`
- Modify: `frontend/app/types/workspace.ts`
- Modify: `frontend/app/stores/workspace.ts`
- Modify: `frontend/scripts/e2e-project-floors.mjs`

**Interfaces:**
- Consumes: Task 3 附件 API 和 Task 4 不变的总结响应。
- Produces: `WorkspaceRequirementAttachment`、`uploadRequirementAttachment`、`deleteRequirementAttachment`、`listRequirementAttachments`；写操作同步最新 requirementsRevision。

- [ ] **Step 1: 扩展现有 Playwright mock 与断言**：多文件选择、单文件失败不阻断后续、卡片删除、FAILED 提示、上传/删除后旧总结失效、总结成功无文件卡片、返回原文恢复、切换项目迟到响应隔离。
- [ ] **Step 2: 运行 `pnpm --dir frontend e2e:project-floors`，确认新断言因上传入口和附件 API 不存在而失败。**
- [ ] **Step 3: 增加类型与 multipart API；FormData 不手工设置 Content-Type，请求携带 credentials。**
- [ ] **Step 4: 面板将编辑入口替换为上传文件；原文面增加文件卡片和状态，删除使用 ×，文件名超长省略；总结面不渲染文件区域。**
- [ ] **Step 5: 上传按钮在总结态先切回原文；上传/删除/手工修改使本地总结失效并递增请求序号；加载与 finally 均核对 projectId、revision 和 requestId。**
- [ ] **Step 6: 重跑专项并确认通过，再执行生产构建、工作流与模拟冒烟。**

### Task 6: 真实联调、文档与最终回归

**Files:**
- Modify: `docs/tasks/WORKSPACE-007-project-requirement-attachments.md`
- Modify: `docs/status.md`
- Modify: `docs/architecture.md`
- Modify: `docs/README.md`

- [ ] **Step 1: 执行 `mvn -f backend/pom.xml test`，记录通过、失败和环境跳过数量。**
- [ ] **Step 2: 执行前端构建、project-floors、workflows 和 MOCK_API=1 smoke，区分 mock UI 与真实集成。**
- [ ] **Step 3: 用真实文字型 PDF、DOC、DOCX 和独立 PostgreSQL 验证上传、解析、权限、版本、模型生成、回读、缓存和删除；记录文件哈希、模型、项目 ID 和实际结果。**
- [ ] **Step 4: 在真实页面检查上传、补充、总结、返回和失败状态截图；扫描件明确失败，不宣称 OCR 支持。**
- [ ] **Step 5: 更新任务记录、进度和架构契约，执行 `git diff --check` 与最终 `git status --short`；不提交、不推送。**

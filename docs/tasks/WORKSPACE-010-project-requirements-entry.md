# WORKSPACE-010 项目需求录入弹窗与搜索高亮定位

状态：已编码待验证
更新日期：2026-12-15
负责人：杨雄健
基线/交付版本：`yxj/spatial-structure-tree` 工作区（未提交）
关联：WORKSPACE-007 项目需求附件与多来源总结；WORKSPACE-009 空间结构树

## 目标与验收

触发：在左侧「项目需求」点击上传按钮打开「项目需求录入」弹窗，管理文件、AI 解析并编辑结论后保存；点击搜索按钮输入需求关键词。

范围：项目需求文件暂存与保存、AI 解析预览接口、需求结论编辑保存；需求要点搜索高亮与上下循环定位。保留原铅笔编辑弹窗和需求要点勾选行为。

- [x] 「项目需求录入」弹窗：项目名称、已上传文件列表（原附件 + 本次新选文件，均可暂存删除）、点击/拖放上传 PDF/DOC/DOCX、AI 解析按钮、可编辑结论大文本框、保存。
- [x] 取消/关闭不保存新文件、不删除原附件、不改需求文本；AI 解析仅预览，不落库、不递增版本。
- [x] 保存时先应用暂存删除，再上传本次新文件，文本有修改时更新「客户需求备注」；全部沿用现有附件/需求接口，保存成功后刷新并触发新版本要点总结；失败保留弹窗和错误提示。
- [x] 后端新增不落库预览接口：接收已选原附件 ID 与新文件，复用现有文档解析与需求总结模型，返回编号结论文本。
- [x] 搜索：一个关键词命中多条时全部需求条目仍显示，命中文字高亮；自动定位第一条；上下按钮切换并在首尾循环；显示当前序号/总数；无匹配提示但保留全部条目；清空或关闭取消高亮。
- [x] 需求要点行内编辑：移除勾选框；左侧项目需求直接按行展示已保存的客户需求文本（解析结论编号行可直接显示），不自动调用百炼生成要点；所有需求要点点击文字直接进入编辑，回车或失焦自动保存到客户需求备注，Esc 取消；刷新后回读修改后的内容，只有弹窗内点击「AI 解析」才调用模型。
- [x] 回归：旧上传按钮不再直接触发系统选文件；旧铅笔编辑、附件总结版本刷新、权限与侧栏行为保持。

## 现状与依赖

- 现有需求附件仍为 PDF/DOC/DOCX，单项目最多 10 个；结论保存到 `office_design_project.customer_requirements`。
- 新接口 `POST /api/v1/office/projects/{projectId}/requirements/analyze`（multipart：`files` + 可选重复 `attachmentIds`）只读取附件抽取文本和新文件文本，经 `RequirementsSummaryClient` 生成编号结论。
- 保存按顺序调用现有 `DELETE/POST attachments` 与 `PATCH requirements`；中途失败时已成功步骤保留在服务端，弹窗保持打开并可按当前剩余暂存项重试。
- 未验证：真实通义千问模型解析新文件、真实 Java + PostgreSQL 端到端联调、真实用户手动业务验收。

## 实施步骤

- [x] 后端预览服务、控制器、DTO 与单元测试
- [x] 前端附件分析 API、项目需求录入弹窗、上传入口改造
- [x] 需求搜索高亮与上下循环定位纯函数及组件改造
- [x] 更新项目楼层旧回归并新增需求录入专项回归
- [x] 构建、全量后端测试与相关前端回归
- [x] 任务与进度文档更新

## 决策与过程

| 日期 | 发现/决定 | 原因或证据 | 对下一步的影响 |
| --- | --- | --- | --- |
| 2026-12-15 | 格式仍为 PDF/DOC/DOCX，不新增 MD | 用户确认沿用现有附件能力 | 上传暂存校验与后端解析保持一致 |
| 2026-12-15 | 文件在弹窗内暂存，保存时才调用现有附件接口；AI 解析走不落库预览接口 | 用户确认取消弹窗不留未使用文件 | 新增 `OfficeRequirementPreviewService` 与 `/requirements/analyze` |
| 2026-12-15 | 结论保存到「客户需求备注」，只基于弹窗当前文件（原附件 + 新文件） | 用户确认与铅笔编辑同一份内容 | 不改客户需求以外的字段，不额外保存结论快照 |
| 2026-12-15 | 搜索保留全部条目，高亮命中并上下循环定位 | 用户确认为单关键词命中多条、末尾下一条循环回第一条 | 纯函数 `requirementSearch.ts` 与 `e2e-requirements-entry` 覆盖 |
| 2026-12-15 | 去掉需求要点勾选框，点击文字行内编辑，回车/失焦保存到当前版本要点缓存 | 用户确认所有要点都能改、自动保存 | 新增 `PATCH /requirements/summary` 单点更新；不递增需求版本、不覆盖客户需求原文 |
| 2026-12-15 | 左侧项目需求不再自动调用百炼生成要点，改为直接按行展示已保存的需求文本 | 用户反馈保存慢，确认改备注后不需要调用百炼模型 | 行内编辑改为更新客户需求备注；弹窗保存后立即反映文本，页面刷新也不触发模型总结；仅弹窗「AI 解析」调用模型 |

## 验证记录

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-15 | 工作区，Java 后端（行内编辑后复测） | `mvn -f backend/pom.xml test` | 892 项通过，0 失败，0 错误，81 项跳过（含要点单点更新与控制器测试） | 真实 AI 与真实接口联调 |
| 2026-12-15 | 工作区，前端 | `pnpm build` | 生产构建通过 | 无独立 lint/typecheck |
| 2026-12-15 | 纯函数 | `node scripts/test-requirement-search.mjs`、`node scripts/test-space-structure.mjs` | 高亮拆分、匹配索引、上下循环及既有空间纯函数通过 | — |
| 2026-12-15 | 生产构建 + 模拟 API | `node scripts/e2e-requirements-entry.mjs` | 上传按钮开弹窗、原附件/暂存文件删除、AI 解析接收原附件+新文件、取消不落库、保存统一删除/上传/更新需求、搜索高亮与上下循环、无勾选框与点击行内编辑/回车保存/失焦保存/Esc取消/刷新回读通过；确认未触发 `/requirements/summary` 模型请求；`dialog.png`、`inline-edit.png`、`search-highlight.png` 截图已核对 | 真实后端与真实模型 |
| 2026-12-15 | 生产构建 + 模拟 API | `e2e-project-floors`、`e2e-project-permissions`、`e2e-sidebar-collapse`、`e2e-workspace-isolation` | 均通过 | — |
| 2026-12-15 | 独立生产预览 | `BASE_URL=http://127.0.0.1:4599 node scripts/e2e-workflows.mjs` | 主工作流模拟回归通过 | 真实后端 |

## 交付与下一步

- 后端：`OfficeRequirementPreviewService`、`OfficeRequirementAnalysisController`、`OfficeRequirementAnalysisDto`，`OfficeRequirementAttachmentService.extractForPreview`，`OfficeRequirementsSummaryService.updatePoint` 与 `PATCH /requirements/summary`。
- 前端：`useWorkspaceApi.analyzeRequirementAttachments` / `updateRequirementSummaryPoint`、`ProjectRequirementsEntryDialog.vue`、`ProjectRequirementsSection.vue`、`utils/requirementSearch.ts`；新增 `test-requirement-search.mjs`、`e2e-requirements-entry.mjs`；更新 `e2e-project-floors.mjs`。
- 下一步：配置真实模型密钥后用真实 PDF/DOC/DOCX 验证解析结论质量与保存链路，并确认中途失败重试体验。

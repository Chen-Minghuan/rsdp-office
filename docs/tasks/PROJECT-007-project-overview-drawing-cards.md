# PROJECT-007 项目总览图纸卡片与放大预览

状态：已编码待验证（自动化验证完成，真实业务验收未执行）
更新日期：2026-12-14
关联：[WORKSPACE-005](WORKSPACE-005-project-overview-navigation.md)、[PROJECT-005](PROJECT-005-floor-reference-images.md)、[PROJECT-006](PROJECT-006-fixed-project-reference-cover.md)、[TENANT-006](TENANT-006-admin-project-audit.md)

## 目标与验收

项目总览把楼层图纸从文字条目改为横向图片卡片；图纸与楼层参考图点击后可在视口内放大预览。无预览图的楼层继续显示占位图，并明确标注「尚未上传图纸」。

- [x] 当前楼层图纸以横向卡片展示文件名、识别状态和图片；有识别预览时使用预览图，否则使用占位图。
- [x] 点击图纸卡片或楼层参考图卡片打开放大预览；按 Esc、点击空白处或关闭按钮退出，关闭后焦点回到触发卡片。
- [x] 放大预览是模态对话框：Tab 不离开弹层，Esc 不触发背后的其他键盘处理。
- [x] 空楼层不再把占位图伪装成可放大的图纸：占位卡片不可点击，并显示「尚未上传图纸」。
- [x] 楼层参考图沿用原有上传、替换、删除、保存中禁用和只读权限；卡片模式复用同一 `ProjectReferenceImagesEditor`。
- [x] 项目需求的唯一入口保留为工作台右侧 `ProjectRequirementsPanel`；总览主体不再显示「项目需求录入与更新」按钮。
- [ ] 真实后端、真实登录账号和人工业务验收（本轮未执行）。

## 决策与过程

| 日期 | 发现/决定 | 原因或证据 | 对下一步的影响 |
| --- | --- | --- | --- |
| 2026-12-14 | 总览主体移除项目需求按钮和 `CustomerRequirementsDialog` | 需求面板已由 WORKSPACE-005 固定在右侧栏；避免同一入口重复。`e2e-workflows` 断言主体不再出现该按钮 | 合并 origin/main 时，将 `e2e-admin-audit` 的需求只读断言改为检查右侧面板原文，保留 TENANT-006 的只读口径 |
| 2026-12-14 | 图纸卡片始终渲染图片；无文件时渲染不可点击占位卡 | 提交说明要求「始终以图片呈现」；同时避免空楼层出现可放大的伪图纸 | 空状态文案恢复为「尚未上传图纸」 |
| 2026-12-14 | `ImageLightbox` 补齐焦点归还、Tab 限制和 Esc 阻断 | 与 `ProductImagePreview` 现有弹层行为一致，避免模态层背后继续响应键盘 | 回归断言覆盖关闭后焦点位置 |
| 2026-12-14 | 合并 origin/main 时修复 `</tr>上传参考图片` 孤立文本 | 该文本由功能提交带入，会渲染在房间进度表内 | 已从工作区删除；原提交历史保持不改写 |
| 2026-12-14 | 同分支隐藏工作台页面原生滚动条（`a63fab00`） | 仅移除滚动条外观，保留滚动能力；不影响数据或交互 | 未单独增加验收项，随主工作流与窄屏回归覆盖 |

## 验证记录

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-14 | 工作区（合并 origin/main 后） | `pnpm --dir frontend build` | 通过 | 独立 typecheck、lint 未配置 |
| 2026-12-14 | 生产预览 3001，模拟 API | `pnpm --dir frontend e2e:workflows` | 通过；覆盖总览固定封面、预算、需求入口移除和主工作流 | 真实接口未执行 |
| 2026-12-14 | 自起预览，模拟 API | `pnpm --dir frontend e2e:admin-audit` | 通过；只读总览、右侧需求原文、图纸卡片、画布与报价只读 | 真实管理员账号未执行 |
| 2026-12-14 | 自起预览，模拟 API | `pnpm --dir frontend e2e:project-floors` | 通过；新增图纸卡片放大、Esc 关闭和焦点归还断言 | 真实图纸未执行 |
| 2026-12-14 | 自起预览，模拟 API | `pnpm --dir frontend e2e:floor-references` | 通过；新增参考图卡片放大、Esc 关闭和焦点归还断言 | 真实上传服务未执行 |
| 2026-12-14 | 本机 | `mvn -f backend/pom.xml test` | 760 项，0 失败，0 错误，78 跳过；`BUILD SUCCESS`。跳过项为 PostgreSQL 环境门控 | 未配置 `RSDP_TEST_POSTGRES_URL` |
| 2026-12-14 | 生产预览 3001，模拟 API | `MOCK_API=1 pnpm --dir frontend e2e:smoke` | 通过 | 不代表真实服务 |

以上浏览器套件均拦截 API，属于模拟 UI 验证。未执行真实后端、PostgreSQL、人工业务验收、独立 lint/typecheck 或统一 CI；本次不涉及 CAD，未运行 CAD 测试。修改过的 E2E 脚本通过 `node --check`，全部改动通过 `git diff --check`。

## 交付与下一步

变更集中在 `frontend/app/components/ProjectBenchOverview.vue`、`frontend/app/components/ProjectReferenceImagesEditor.vue`、`frontend/app/components/ImageLightbox.vue`、新增占位图资源及相关 E2E 脚本。与 origin/main 的合并在 `46083eb0`；本轮补全改动尚未提交或推送，真实环境和人工验收待执行。

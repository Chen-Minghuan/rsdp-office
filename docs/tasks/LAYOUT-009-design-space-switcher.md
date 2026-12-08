# LAYOUT-009 排版页直接切换空间

## 2026-12-02 单列与长文本回归

项目树下的核对与设计空间列表均显式保持单列；核对模式的空间名称和用途标签允许收缩并省略，不再由长文本撑宽侧栏。`e2e:space-review` 与 `e2e:single-space` 分别补充两种模式的列数、长名称/长用途省略及容器无横向溢出断言，测试后恢复模拟数据，不改变后续业务场景。

本轮实际执行 `pnpm build`、`pnpm e2e:space-review`、`pnpm e2e:single-space`、`pnpm e2e:project-floors`、`pnpm e2e:workflows` 和 `MOCK_API=1 pnpm e2e:smoke`，均通过；浏览器 API 全部模拟，未执行真实后端或数据库业务验收。

## 2026-10-28 总览与排版共用项目空间树

按用户要求合并最左侧项目树与空间核对页的“识别空间”栏：当前楼层下只保留一个空间入口，并先移除核对页内重复的项目/楼层树。`DesignSpaceSwitcher` 增加总览/排版两种模式；总览按后续反馈恢复紧凑单行，不显示“可用”和“改名”按钮，双击名称改名，保留删除、展开和示例加载；右侧属性通过“编辑”按钮修改名称，尺寸、面积和复核状态集中在属性面板。排版保留原有状态、件数、确认汇总和前后切换。总览点击复用 `activeZoneId`，与画布及右侧属性双向同步；排版点击继续复用 `designZoneId`、`enterDesign` 和 URL，不新增后端接口。画布选中第六个之后的空间时自动展开项目树，外部删除空间后清理失效聚焦。核对页移除独立左栏，改为画布与属性两栏。

验证均在 `frontend/` 执行，UI API 全部模拟：`pnpm build`、`pnpm e2e:space-review`（新增项目树选择联动属性及无独立栏断言，双击列表改名、右侧编辑名称、删除/撤销等继续通过）、`pnpm e2e:drawing-entry`、`node scripts/e2e-selected-space-entry.mjs`、`pnpm e2e:single-space`、`pnpm e2e:project-floors`、`pnpm e2e:workflows` 通过；`git diff --check` 通过。完整工作流使用独立 3001 生产预览，未停止用户既有 3000 开发服务。未执行真实后端集成、Java/CAD 测试或真实业务验收。

## 2026-10-27 楼层下空间树

按用户要求移除设计页顶部通栏“排版空间”下拉框，改为左侧当前楼层下的紧凑空间列表。每个楼层独立保存空间折叠状态，刷新后恢复；折叠与楼层切换/双击改名分开。空间项继续显示待排版、待确认/已确认及家具件数，保留当前空间高亮、前后切换和确认汇总。点击空间复用 `enterDesign` 与既有 URL 同步，从其他项目页面也可进入对应当前楼层的设计页；其他楼层的数据仍由既有切层隔离逻辑加载，不在树中混用。

本次验证（均使用本机 Chrome，UI API 全部模拟）：`pnpm build`、`pnpm e2e:project-floors`、`pnpm e2e:single-space`、`pnpm e2e:annotations`、`pnpm e2e:adaptive-layout`、`pnpm e2e:layout-planning`、`pnpm e2e:reference-layouts`、`pnpm e2e:layout-references`、`pnpm e2e:workflows`、`MOCK_API=1 pnpm e2e:smoke` 通过；`git diff --check` 通过。覆盖按楼层折叠、刷新恢复、空间切换、家具与确认保留、URL 恢复及 320–1024px 窄屏布局；移动端项目树限制高度并内部滚动，避免长空间列表挤压主内容。未执行真实后端集成，历史验证记录保留在下方。

日期：2026-10-17。状态：已实现并通过专项验证。基线：b5e35a1，工作区起始干净。

用户在单空间设计页找不到其他空间的排版入口。新增明显的“排版空间”选择器、前后空间按钮和排版状态，不要求返回总览。切换只修改设计目标与视图，保留所有空间几何、已有家具和排版确认；画布继续只展示当前空间。

使用已有 enterDesign 路径和 zoneId URL 同步，不新增 store 动作或后端接口。切换清除对象选择、逐件放置预览、标注工具与弹窗；原空间家具不迁移到新空间。已有画布自动适屏及模块设置恢复复用原逻辑。

验证结果（在 `frontend/` 执行）：

| 检查 | 结果与边界 |
| --- | --- |
| `pnpm build` | 通过；保留既有自动导入重名警告，不代表独立 typecheck/lint。 |
| `OUT_DIR=/tmp/rsdp-layout-space-switch pnpm e2e:single-space` | 通过；新增下拉/前后切换、边界按钮、URL/刷新恢复、另一空间独立自动排版与撤销、原空间家具及确认保留、逐件放置取消、状态计数检查；原有几何/视图隔离检查继续通过。全部 API 模拟。 |
| `OUT_DIR=/tmp/rsdp-layout-space-switch-auto pnpm e2e:auto-layout` | 通过；旧单排恢复后自动多排、参数/拖动反馈、撤销/刷新与 900 高视口入口回归。API 模拟。 |
| `OUT_DIR=/tmp/rsdp-layout-space-switch-template pnpm e2e:templates` | 通过；保存、复用、撤销、刷新与过期响应保护。API 模拟。 |
| `OUT_DIR=/tmp/rsdp-layout-space-switch-preview pnpm e2e:render-preview` | 通过；快照、生成中/刷新、历史结果、下载、失败重试与查询恢复。API 模拟。 |
| 差异与文档 | `git diff --check` 及相关 Markdown 相对链接检查通过；已查看 1600×1000 与 1850×1100 专项截图，切换入口和画布操作可见。 |

单空间测试初次在“重新调整排版”按钮的精确可访问名称处超时：现有未知图标占位文字包含在按钮名称中。测试改为匹配按钮内的实际文案后通过，未为此改动无关图标组件。

本轮仅修改前端选择入口与切换清理。功能开发阶段未运行 Java/CAD 测试、真实数据库集成或识别质量验收；未重启用户服务，未修改真实业务数据。截图保存在上述 `/tmp` 目录，不纳入仓库。

2026-10-17 合并补记：远程已有常用排布任务 LAYOUT-007 与多选任务 LAYOUT-008，本任务由 LAYOUT-007 调整为 LAYOUT-009。合并提交 `23eebaa` 后恢复本任务改动，三份前端改动与合并前备份哈希一致；再次构建、单空间切换/多选/自动排版 UI mock 均通过，截图目录为 `/tmp/rsdp-merge-20261017-switch`。合并过程与 Java/其他回归记录见 [进度表](../status.md)。用户随后要求将本任务及相关文档提交到本地，未推送；提交前仅更新记录并检查差异，未重复运行已通过且代码未变化的测试。

## 2026-10-20 空间核对进入排版目标修复

原因：SpaceReview.advance 固定优先选择第一个 OPEN_OFFICE，忽略核对页 selectedId，因此选择其他空间仍进入同一办公区。现在按当前选中稳定 ID 查找空间，仅当选择已不存在时回退首个空间；沿用 enterDesign 与 zoneId 路由，不改写空间/家具数据。

新增 UI mock 回归覆盖会议室→办公区→会议室分别从核对页进入排版、URL/画布/设计 ID 一致及刷新保持。修复前可稳定复现 ROOM-L !== ROOM-B。前端构建、空间核对专项通过；单空间全量回归结果见下方补记。未运行真实数据库或识别验收。

验证补记：在 frontend 执行 `node scripts/e2e-selected-space-entry.mjs` 通过，新增入口用例独立保留；`pnpm e2e:space-review` 通过；`pnpm build` 通过。`pnpm e2e:single-space` 全量未通过：旧用例依次遇到尺寸标注 line 数量、会议用途单件规则、按钮“添加到画布”已更名等不匹配；临时适配后仍在“重新调整排版”按钮等待超时。该旧脚本恢复原样，未将全量回归记录为通过。本轮只用独立入口专项证明修复，不扩大其他排版交互验收。

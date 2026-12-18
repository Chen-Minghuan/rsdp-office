# GEOM-022 空间批量重命名

状态：已实现，待人工业务验收
更新日期：2026-12-18
负责人：张伟旭
基线/交付版本：实现基线 `7104c223`（批量重命名提交 `2fd59d2e`），PR #120 评审版本 `dfe9c498`
关联：[GEOM-010 空间选择与批量删除](GEOM-010-delete-spaces.md)、[SPACE-001 房间设置面板](SPACE-001-room-settings-panel.md)、[开发规范](../development.md)

## 目标与验收

触发：在 `/canvas?floorId=<楼层ID>` 空间核对右栏点击减号进入批量模式，勾选一个或多个空间后点击「重命名」，在前缀或后缀输入框中填写内容并点击「确认」。

结果：仅已勾选空间按「前缀-原名」或「原名-后缀」更新名称；整批共用一个持久化提交和一条撤销记录；点击锁定空间的复选框时提示先解锁。

- [x] 前缀/后缀仅作用于已勾选空间，前后空格去除，空白输入不可提交，提交后清空对应输入框。验证：`pnpm test:space-batch-rename`、`pnpm e2e:space-batch-rename`。
- [x] 两个及以上空间整批改名只增加一条撤销记录和一次画布修订，设置 `spaceTemplateDirty`；撤销/重做恢复全部名称。验证：`pnpm e2e:space-batch-rename`。
- [x] 锁定空间跳过并提示；仅勾选锁定空间时不改动画布、版本、历史，也不触发保存；混合选择提示重命名数与跳过数。验证：`pnpm test:space-batch-rename`、`pnpm e2e:space-batch-rename`。
- [x] 清空勾选、退出批量模式、权限/只读/路由/楼层等上下文变化会关闭面板、丢弃草稿并清空临时勾选；READ 成员禁用批量入口。验证：`pnpm e2e:space-batch-rename` 覆盖 READ 与上下文变化，其余沿用 `ReviewRoomList` 既有 `contextKey` 监听。
- [x] 不改变画布当前选中空间、空间几何、家具和选品；保留原有单个改名与复核入口；项目总览未启用批量模式，不出现批量入口。验证：`pnpm e2e:space-batch-rename` 与组件用法检索。
- [x] `git diff --check` 与文档链接检查通过。

范围：仅空间核对右栏批量模式内的重命名交互与 `office.renameZones` 提交；不新增后端接口或数据库迁移，不改复核状态、排版或方案确认，不包含批量编号或其他命名规则。

## 现状与依赖

- 2026-12-15 的 GEOM-010 阶段明确「本期不包含批量重命名」。2026-12-17 提交 `2fd59d2e` 在 `ReviewRoomList`、`SpaceReview` 和 `office` store 中补齐前缀/后缀批量改名，但缺少对应测试与任务记录。
- 现有机制：批量模式由 `ReviewRoomList` 维护勾选集合与 `contextKey` 清空；单个改名经 `store.updateObject()` 写历史和持久化；批量改名共用同一 `objectUpdate()` 入口，无后端变更。
- 复核发现：原实现中 store 对锁定空间使用 `scopeId: 'space-review'` 发出警告，而 `SpaceReview` 随后对成功数量发出同 scope 提示，`useNotify` 会替换同 scope 旧提示，混合选择时锁定警告被吞掉。本轮改为 `renameZones` 返回 `{ renamed, skippedLocked }`，由 `SpaceReview` 输出单条结果提示。
- 名称组成与更新规划抽到 [spaceBatchRename.ts](../../frontend/app/utils/spatial/spaceBatchRename.ts)，便于 Node 纯函数测试；锁定空间名称未变化时不误报跳过。

## 实施步骤

- [x] 明确输入输出与边界：仅 `kind === 'zone'`、未锁定、名称实际变化的空间写入更新；空串/空白与非空间对象忽略。
- [x] 抽取 `composeBatchRenameItems`、`planZoneRenames` 并接入 `ReviewRoomList` 与 `office` store。
- [x] 新增 `test-space-batch-rename.mjs` 与 `e2e-space-batch-rename.mjs`，在 `package.json` 注册 `test:space-batch-rename`、`e2e:space-batch-rename`。
- [x] 更新 GEOM-010 阶段说明、本任务记录、`docs/status.md` 与 `docs/README.md`。

## 决策与过程

| 日期 | 发现/决定 | 原因或证据 | 对下一步的影响 |
| --- | --- | --- | --- |
| 2026-12-17 | 提交 `2fd59d2e` 增加前缀/后缀批量改名 | 组件与 store 代码；此前 GEOM-010 明确不含该功能 | 需要独立任务记录与验证 |
| 2026-12-18 | 锁定空间跳过并计数，不再由 store 单独提示 | 同 scope 成功提示会替换锁定警告；改为返回结果由界面组合一条提示 | 混合选择提示同时包含重命名与跳过数量 |
| 2026-12-18 | 纯函数抽取到 `spaceBatchRename.ts` | 项目规范要求状态规则可验证；Node 单测覆盖 trim、去重、非空间、锁定与未变化项 | e2e 继续验证组件与 store 集成 |

## 验证记录

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-18 | 工作区（基线 `7104c223`），Node v24.20.0 / pnpm 12.11.2 | `pnpm test:space-batch-rename` | 通过：12 项纯函数断言 | 仅纯函数 |
| 2026-12-18 | 同上 | `pnpm build` | 通过：Nuxt/Nitro 生产构建完成 | 不代表 lint/typecheck |
| 2026-12-18 | 同上，mock API + 独立生产预览 | `pnpm e2e:space-batch-rename` | 通过：覆盖前缀/后缀、两空间整批单次撤销重做、锁定跳过提示、草稿重置、READ 权限、保存与刷新持久化 | 真实后端/PostgreSQL、真实账号与人工验收未执行 |
| 2026-12-18 | 同上 | `pnpm e2e:batch-delete`、`pnpm e2e:space-marquee` | 通过：右栏批量删除与画布框选回归 | 均为 mock API |
| 2026-12-18 | 工作区 | `git diff --check` | 通过 | — |

## 交付与下一步

- 变更：`frontend/app/utils/spatial/spaceBatchRename.ts`（新增）、`frontend/app/stores/office.ts`、`frontend/app/components/OfficeCanvas/ReviewRoomList.vue`、`frontend/app/components/OfficeCanvas/SpaceReview.vue`、`frontend/scripts/test-space-batch-rename.mjs`、`frontend/scripts/e2e-space-batch-rename.mjs`、`frontend/package.json`、`docs/tasks/GEOM-022-space-batch-rename.md`、`docs/tasks/GEOM-010-delete-spaces.md`、`docs/status.md`、`docs/README.md`。
- 下一步：使用真实后端项目与真实账号做人工业务验收，确认名称在刷新、其他账号及下游方案/效果图链路中的呈现；未执行真实数据库联调，当前结论仅基于模拟 API。

## PR #120 合并评审修复

前缀或后缀加到原名之后，按完整名称的 200 字符上限校验。任一可改房间超长时保留输入和本批原名。前端复用画布版本化事务，收到服务端成功回执才更新名称、登记撤销历史并清空已提交的输入。提交失败可以直接修改原输入重试。

后端在楼层写锁下根据整批最终名称验证空间树唯一性，先腾出变动的旧名称，再写入最终名称。画布与结构树一起提交，已绑定空间保留节点与房间 ID。未参与改名的树节点仍占用其原名，发生重名时整批回滚。画布与空间树的撤销、重做沿用同一事务。

- 隔离 PostgreSQL 16 上的 `mvn -f backend/pom.xml test` 运行 1,050 项，0 失败、0 错误、0 跳过。空间结构专项覆盖批量借用旧名、名称互换、撤销、真实重名及超长整批回滚，以及恰好 200 字符时保存。
- `pnpm build`、`test:space-batch-rename`、`test:space-marquee`、`e2e:space-batch-rename`、`e2e:space-marquee`、`e2e:canvas-zone-fill`、`e2e:batch-delete`、`e2e:space-structure`、`e2e:room-context-actions` 和 `e2e:workflows` 通过。浏览器回归使用模拟 API，真实账号与人工业务验收未执行。
- 补跑 `e2e:layout-regions` 未通过。等待地插改名标注时超时，`main@0ee9548f` 在同一断言复现。再次运行通过该断言，在后续灭火器标注断言失败。

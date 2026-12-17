# LAYOUT-058 房间右键操作与家具方案复制

状态：实现完成；纯函数、构建、模拟浏览器和 Java 测试通过，待用户真实业务实测
更新日期：2026-12-17
负责人：hxy（AI 会话）
基线：分支 `hxy/room-context-actions`，从同步 `upstream/main` 后的 `dev/hxy` 创建

## 需求定稿

1. 全层空间画布右键房间，固定目标房间并显示操作菜单：进入房间、编辑轮廓、复制、粘贴、锁定/解锁；删除按钮从菜单移除。笔刷和快捷键说明仅占位，不实现格式刷与快捷键面板。
2. 进入房间复用单空间复核、重叠确认与路由流程；编辑轮廓复用现有 `edit` 模式。选择模式不再直接移动或缩放房间。
3. 复制保存源房间全部家具、尺寸、旋转/镜像、相对排版及有效已选商品；未选品家具仍复制，不产生报价。
4. 目标房间粘贴后进入单房间预览。用户整组自由拖动，实时显示墙距和组间净距；不自动找位、居中、缩放、旋转或吸附。右键确认粘贴，Esc 取消，不显示顶部点击操作栏。
5. 确认粘贴允许越界、重叠和压占通道，提示不阻断。该放行只针对粘贴，不等于确认排版；目标房间新旧家具在粘贴后均为排版待确认。
6. 家具、选品关联与目标房间报价数量使用现有 `commitCanvasCart` / `saveCanvasAndCart` 原子提交；撤销和重做同时恢复家具、报价与确认状态。
7. 锁定阻止空间删除、属性/轮廓修改、家具修改、自动排版和作为粘贴目标；仍允许选中、进入查看、作为复制源和解锁。用户尝试被阻止的操作时显示明确警告。锁定/解锁可撤销并持久化，但不属于权限控制。

## 实现边界

- 不重复实现空间设计与家具排版合并；使用主线已有全层态/单房间态。
- 不改变现有家具多选 `Ctrl+C/Ctrl+V` 的同房间、自动落位、清空选品语义；房间方案使用独立 session-only 剪贴板。
- 不修改自动布局预览的逐件拖动、吸附和硬校验；房间粘贴用显式预览标记切换为整组自由拖动。
- 锁定是防误编辑，不替代项目 EDIT 权限，也不新增服务端权限模型。

## 主要链路

```text
SpatialCanvas contextmenu
  → SpaceReview 固定 zoneId / RoomActionMenu
  → 进入房间 / 编辑轮廓 / 锁定

复制源房间
  → roomLayoutClipboard（楼层隔离、session-only）
  → 目标房间粘贴并进入 design
  → canvas.vue LayoutPreview(roomLayoutPaste)
  → CanvasBoard 整组拖动 + LayoutDimensions
  → 画布/预览家具/已有家具右键确认（Esc 取消）
  → store 原子粘贴计划
  → commitCanvasCart / saveCanvasAndCart
  → atomicCart 撤销与重做
```

## 验收清单

- [x] 右键选中正确房间，菜单不触发左键拖拽，边缘不超出视口，Esc/外部点击关闭（模拟浏览器）。
- [x] 进入房间保留自动复核和重叠弹窗；编辑轮廓进入现有编辑态（共用现有处理函数；普通入房重叠流程由既有专项覆盖）。
- [x] 选择模式点击/拖动不修改房间，无缩放手柄和标签直接编辑；编辑轮廓仍沿用原有修改链路。
- [x] 锁定后菜单写入口给出明确提示且数据不变；查看和复制源可用；刷新保留锁定，撤销/重做可切换锁定（模拟浏览器）。
- [x] 已选品与未选品家具混合复制，数量、相对排版、旋转/镜像、商品和报价数量正确（纯函数及模拟浏览器）。
- [x] 预览只改临时状态；整组拖动不吸附，墙距实时更新；Esc 取消无写入（模拟浏览器及截图）。
- [x] 空白画布、预览家具及已有家具右键均可确认；任意位置可粘贴，粘贴后目标排版待确认，源房间不变（纯函数及模拟浏览器）。
- [x] 粘贴、撤销、重做均保持家具与报价一致；失败保留预览且不产生半份数据，快速重复右键只提交一次（模拟事务 API）。
- [x] 768 / 1024 / 1500px 下菜单未超出视口，粘贴预览无顶部操作栏且仍可使用（模拟浏览器边界断言）。
- [x] 相关纯函数、前端构建、模拟浏览器和 Java 测试按实际结果记录。
- [ ] 真实后端、真实账号与人工业务验收；模拟测试不替代该项。

## 实现摘要

- `SpatialCanvas.vue`：选择模式不再发出房间 `transformStart`，移除八手柄和选择模式名称标签编辑；显式编辑轮廓时保留选中房间标签的名称、用途和数值尺寸入口，并合入主干等比缩放提示。
- 总览右下角重复的原图对照、当前空间聚焦和显示全部按钮已移除；底图设置、适屏及工具栏显示全部空间入口保留。
- `RoomActionMenu.vue` / `SpaceReview.vue`：固定房间 ID 的 48px 纯图标竖向菜单，不显示房名和说明文字；图标保留悬停名称及无障碍标签，更多省略号点击仅提示「暂未开放」；入房、编辑、复制、粘贴和锁定/解锁，不提供删除按钮。锁定按状态显示带圆形钥匙孔的闭锁/开锁图标；格式刷/快捷键仅占位。
- `roomLayoutPaste.ts`：完整家具快照、手动组合重键、选品与报价计划、任意位置粘贴和确认失效；输入不可变。
- `office.ts`：session-only 剪贴板与一次性 pending；原子粘贴、异步执行时复核目标、锁定持久化和主要空间/家具写入门禁。
- `canvas.vue` / `CanvasBoard.vue`：目标房间整组预览共同平移，不吸附、不做位置硬阻断；保留墙距/净距，画布右键确认、Esc 取消，不再渲染顶部操作栏。保存中冻结拖动并显示忙碌状态，重复右键去重，迟到响应只清理同一目标房间的预览；粘贴和锁定期间禁用方案写入口。
- `ReviewRoomList.vue`：锁定标识和重命名提示。

## 验证记录

### 通过

- `pnpm test:room-layout-paste`：全部纯函数用例通过。
- `pnpm build`：生产构建通过。仅有项目既存 Node 22.19.0 版本提示、重复 auto-import、chunk 大小和 css sourcemap 警告。
- `pnpm e2e:room-context-actions`：通过。覆盖选择只读、纯图标菜单和删除项移除、闭锁/开锁图标、右键复制/粘贴、三档视口、Esc 取消、整组拖动、预览家具及已有家具右键确认、重复右键单事务、事务失败后重试、选品数量、撤销/重做、锁定提示/持久化/查看/复制源和方案切换门禁。
- 合并最新主干后重新执行 `pnpm build`、`test:manual-furniture-growth`、`test:room-layout-paste`、`test:furniture-footprint`、`test:mixed-layout`、`test:scheme-slots`、`test:bubble-contour`、`test:layout-regions`、`test:space-boolean`，均通过；保留主干 Plan C、轮廓等比缩放、泡泡图和侧栏能力。
- `pnpm e2e:batch-delete`：通过，既有空间批删与报价原子事务未受本任务影响。
- `mvn -f backend/pom.xml test`：`Tests run: 1027, Failures: 0, Errors: 0, Skipped: 128`，`BUILD SUCCESS`。PostgreSQL 环境门控用例包含在跳过项中，未声称执行真实数据库事务。
- `git diff --check`：通过。
- 模拟浏览器截图：`frontend/screenshots/room-context-actions/room-action-menu.png`、`room-layout-paste.png`、`room-locked.png`。这些是被 gitignore 的验证产物，不作为真实业务验收证据。

### 未通过 / 未执行

- `pnpm e2e:room-editing`：停在既有「当前空间待复核确认」提示断言，未计为通过。
- `pnpm e2e:preview-drag`：停在已移除的「进入家具排版 →」旧按钮断言，未计为通过；当前界面使用「进入房间」。
- 合并 `upstream/main`（`90cb6291`）后，`pnpm e2e:space-review` 已适配选择只读及“编辑轮廓后点标签做数值编辑”，并通过选择只读、编辑等比缩放、数值编辑、撤销和重描等前段场景；随后等待生产代码及 `upstream/main` 均不存在的「去校准」按钮超时，未计为通过，未为该旧脚本新增无关入口。
- 未执行完整 `pnpm e2e:workflows`、CAD 测试和真实前后端/PostgreSQL 联调。
- 桌面预览服务可启动并到达登录页，但未使用用户账号登录；功能截图来自独立 Chromium + 模拟 API 专项，不声称完成真实账号浏览器验收。
- Obsidian MCP 连接失败（ECONNREFUSED），未写入 Obsidian。

原开发验证时未部署。用户原有 `QwenImageClient.java` 空行改动留在原工作区。

## PR #116 合并评审修复

基线为已评审提交 `edb5c174`。验收覆盖失效规格从粘贴副本和新选品行移除、源房间和历史引用保留，已锁定房间的方案切换被页面及服务端拦截，以及柱形剔除只检查实际相交房间并保持整批原子。

- `mvn -f backend/pom.xml test` 在隔离 PostgreSQL 16 上运行 1,035 项，0 失败、0 错误、0 跳过。新增事务用例使用真实数据库和模拟商品目录，覆盖有效与失效选品并存、历史保留和撤销重做。
- `pnpm build`、`test:room-layout-paste`、`test:space-boolean`、`test:scheme-slots`、`test:manual-furniture-growth`、`test:furniture-footprint`、`test:mixed-layout` 和 `git diff --check` 通过。
- `e2e:room-context-actions`、`e2e:space-cutouts-and-doors`、`e2e:batch-delete`、`e2e:manual-desk-groups` 和 `e2e:workflows` 通过，均使用模拟 API。
- `MOCK_API=1 pnpm e2e:smoke` 在等待「选择 / 缩放」按钮时超时，合并前的 `main`（`90cb6291`）在同一断言复现。真实目录端到端验证、CAD 和人工验收未执行。

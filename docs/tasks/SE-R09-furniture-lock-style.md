# SE-R09 单件家具锁定与样式粘贴

状态：前端实现与模拟回归通过；真实后端/账号业务验收未执行
更新日期：2026-12-21
负责人：杨雄健

需求来源：飞书《03 空间编辑｜任务认领清单》SE-R09「增加单件家具锁定与样式粘贴」及桌面归档解读（`空间编辑SE-R07至R11需求解读/SE-R09-单件家具锁定与样式粘贴`）。

## 需求定稿

1. 单件家具可锁定：锁定后仍可选中、右键查看尺寸与属性，但拖动、删除、批量变换（移动/旋转/镜像/缩放/替换模块/扩展/重新排版等）按锁定规则拦截并提示。
2. 锁定/解锁可撤销、可重做并随画布持久化（`locked` 字段随家具对象写入已有画布 JSON，无数据库迁移），刷新后保持一致；锁定仅为防误编辑，不替代权限或房间锁。
3. 样式字段限定为外观/规格字段：`furnitureTemplateId`、`moduleSnapshot`、`label`、`w`、`h`、`heightMm`、`wingWidthMm`、`mirrorX`、`mirrorY`。
4. 可粘贴对象：当前楼层当前空间内未锁定、未只读的家具（支持单选或同空间多选）；已锁定家具可复制样式作为来源，但不接受样式粘贴；只读、锁定房间或跨楼层剪贴板被拒绝。
5. 粘贴样式只更新上述样式字段，位置 `x/y`、旋转、ID、空间归属、商品绑定、组合关系、锁定状态保持不变；粘贴后该空间排版确认失效。
6. 若款式、尺寸、侧翼或镜像变化会影响占地，按目标原位置执行现有硬校验（空间边界、家具重叠、入口/禁放区、通道）；任一目标校验失败则整批不修改并保留原对象。
7. 复制/创建副本、房间方案粘贴生成的家具不继承锁定，避免把防误锁扩散到副本。

## 实现摘要

- `frontend/app/types/office.ts`：`FurnitureObject.locked` 可选字段。
- `frontend/app/utils/furnitureStyle.ts`：样式快照捕获、应用、相等判断与占地影响判断的纯函数；深拷贝自定义模块快照。
- `frontend/app/utils/furnitureLock.ts`：锁定提示与拦截纯函数。
- `frontend/app/stores/office.ts`：新增 session-only 样式剪贴板（按楼层隔离、不落本地草稿）、`setFurnitureLocked`、`copyFurnitureStyle`、`pasteFurnitureStyle`；对移动、旋转、镜像、单/批量改尺寸、替换模块、扩展、删除、设置主桌、清空家具、替换/重新生成排版、`updateObject`/`moveObject` 补充锁定守卫；副本与房间方案预览剥离锁定。
- `frontend/app/components/OfficeCanvas/CanvasBoard.vue`：选中操作条新增「锁定/解锁」「复制样式」「粘贴样式」；锁定家具显示锁标识并阻止拖动/删除/旋转预览/扩展手柄；支持 `Ctrl+Alt+L`、`Ctrl+Alt+C`、`Ctrl+Alt+V`。
- `frontend/app/components/OfficeCanvas/CanvasFurnitureSizeDialog.vue`：右键尺寸弹窗显示已锁定状态，拦截锁定家具删除并显示原因；弹窗打开时支持同一组快捷键。
- `frontend/package.json`：新增 `test:furniture-style`、`e2e:furniture-lock-style`。

## 验收清单

- [x] 单件家具可锁定，锁定后可选中并在右键尺寸弹窗查看（模拟 UI）。
- [x] 拖动、删除（快捷键/按钮/弹窗）、批量变换（移动/旋转/镜像/缩放/替换等 store 写入口）按锁定规则拦截（模拟 UI 与纯函数）。
- [x] 解锁、撤销/重做与刷新后锁定状态一致（模拟 UI）。
- [x] 样式字段与可粘贴对象明确，复制锁定来源允许、粘贴到锁定目标被拒绝（纯函数与模拟 UI）。
- [x] 复制/粘贴样式只更新约定样式字段，位置/旋转/归属/商品绑定/锁定状态保留（纯函数与模拟 UI）。
- [x] 涉及尺寸或款式时校验占地，失败保留原对象（模拟 UI）。
- [x] 副本文具不继承锁定（模拟 UI）。
- [ ] 真实后端、真实账号与人工业务验收；模拟测试不替代该项。

## 验证记录

### 通过

- `pnpm test:furniture-style`：样式快照/应用/相等/占地变化与锁定拦截纯函数断言通过。
- `pnpm build`：生产构建通过。
- `pnpm e2e:furniture-lock-style`（全部 API 模拟）：锁定选中查看、拖动/删除/镜像/移动/旋转/缩放/替换拦截、撤销重做与刷新保留、工具栏复制/粘贴样式、锁定目标拒绝粘贴、占地失败保留原对象、复制件不继承锁定、快捷键均通过；截图输出到 `frontend/.tmp/rsdp-furniture-lock-style/`。
- `pnpm e2e:delete-modules`、`pnpm test:room-layout-paste`、`pnpm e2e:room-context-actions`：通过，既有删除、房间方案粘贴与房间右键不受影响。
- `git diff --check`：通过。

### 未通过 / 未执行

- `pnpm e2e:multi-furniture`：停在既有工具栏「拖动」文案断言（第 65 行，当前工具栏为图标按钮，`innerText` 为空），与本次改动无关，未计为通过。
- 后端未改动，未运行 `mvn -f backend/pom.xml test`、CAD 测试与真实 PostgreSQL/账号联调；独立 lint/typecheck 与统一 CI 项目未配置。

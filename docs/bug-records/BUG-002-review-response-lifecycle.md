# BUG-002 空间复核迟到响应与暂停提示残留

日期：2026-12-11
分支：`hxy/nearby-notify`
关联任务：[UI-001](../tasks/UI-001-nearby-notifications.md)
原功能分支状态：已修复并通过模拟回归

## 现象

1. 单个或一键复核请求在途时修改空间，旧 `CONFIRMED` 响应可能写回修改后的几何，使新轮廓显示“可用”，但凭据属于修改前修订。
2. 复核途中切楼层时，store 虽可因 `workspaceId` 变化放弃合并，组件仍可能显示旧成功或旧批量结果；复核方法也未核对账号作用域。
3. 消息悬停暂停后活动 timer 被清除；如果排版画布宿主卸载时不清理，旧消息可能永久留在模块状态，并在重新进入时复活。

## 原因

- `confirmSpaceReview()` / `confirmAllSpaceReviews()` 原来只检查 `workspaceId`，未固定并复核 `storageScope`、`canvasRevision` 或目标几何。
- store 成功和上下文变化都缺少明确的组件返回语义，组件在 `await` 后无条件显示单个复核成功，批量则继续使用旧结果。
- `CanvasBoard` 卸载没有清理通知；通用 `NotifyHost` 也未处理暂停中的可见消息。

## 原功能分支处理

- 在 `utils/spatial/review.ts` 增加复核请求上下文、空间几何签名和 `context-changed / canvas-changed / null` 判断。
- store 在保存后、响应后分别检查账号、楼层和修订；单个复核额外检查目标几何。`baseCanvasRevision` 使用本次保存结果确定的修订，不再在异步返回后读取可变值。
- store 返回 `applied / canvas-changed / context-changed`；组件使用操作序号、原上下文和卸载状态过滤提示，并保护新请求的忙碌状态不被旧 `finally` 清除。
- `NotifyHost` 卸载时只按自身 `visibleItems` 的消息 ID 调用 `dismiss`，避免顶部与居中宿主互相误清。
- 同时恢复已确认的最终交互：校准数字输入位于画布两点附近；画新空间提示在宽度足够时保持单行。

## 关键收获

异步操作需要同时回答两个问题：**数据是否仍可应用**、**提示是否仍属于当前页面上下文**。仅禁用按钮不能覆盖请求已经发出后的编辑；仅检查楼层 ID 也不能覆盖同 ID 的账号变化。暂停计时器是独立资源，宿主卸载必须显式清理。

## 原功能分支验证

- `node scripts/test-review-request-context.mjs`：7 项通过。
- `pnpm test:space-boolean`：10 项通过。
- `pnpm e2e:space-review`：通过，含延迟响应、切楼层、正常复核恢复、暂停消息卸载/重新进入。
- `pnpm build`、`MOCK_API=1 pnpm e2e:smoke`、`pnpm e2e:workflows`、`pnpm e2e:project-floors`：通过。
- 普通失败约 10020ms 消失；复核失败悬停后移开约 12043ms；相关截图已目检。
- `git diff --check`：通过。

## 遗留与边界

- 全部为模拟 API；真实后端、多账号 Cookie 和真实图纸业务验收未执行。
- `pnpm e2e:workspace-isolation` 在既有首页 redirect 断言处提前失败，未进入账号切换，未记为通过。

## 2026-12-14 合并复核

主线已通过楼层同步队列和账号、楼层、方案、修订校验管理复核回执。合并保留这套写入机制，页面继续以同步更新的操作上下文检查提示，并在切换或卸载时清除通知。暂停计时器随所属宿主的通知一并清理。合并验证见 [UI-001](../tasks/UI-001-nearby-notifications.md#2026-12-14-pr-94-合并修复)。

## 2026-12-14 主线整合

复核继续使用主线的楼层写入队列和方案令牌，并保留人工与系统来源。浏览器模拟使用实际楼层树切换，覆盖工作区选择已更新而画布尚待切换期间的迟到回执。当前楼层复核失败在画布中央显示，通知出现时保持画布尺寸和坐标。

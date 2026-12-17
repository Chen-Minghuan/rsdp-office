# BUG-20261216 目录上下摆放未识别对桌

日期：2026-12-16
分支：`hxy/manual-desk-groups`
关联任务：[LAYOUT-057](../tasks/LAYOUT-057-manual-desk-groups.md)
状态：已修复，纯函数与模拟浏览器回归通过，待人工实测

## 现象

不点击「+」，直接从目录连续摆放两张上下贴边的直线桌，两件仍是独立单桌，没有形成对桌关系。此时候选位置已被另一张桌占用，点击「+」也无法正常按对桌单元扩展。

## 根因

`attachManualFurniturePlacement` 只检查左右共边并建立侧接组，没有检查上下共边。两件缺少共同的 `manualGroupId/manualUnitId` 和 pair 单元标记，手柄只能按单桌及碰撞结果处理。

## 修复

- 保留左右侧接优先规则；没有有效左右接触时，再按实际轮廓查找上下共边。
- 上下接触的两件写入同一组、同一 pair 单元和 `pair-back/pair-front` 关系，保持用户已摆放的位置、旋转和镜像不变。
- 已是 pair 的源件不再吸收第三件进入同单元。普通上下对桌仍各自保留主桌，左右可继续扩展完整对桌单元。
- 未贴边的独立摆放仍不成组；同时存在上桌和左桌接触时仍优先有效左右侧接，不回退既有主续规则。

## 验证

- 红灯：目录上下放置后 `manualUnitKind === 'pair'` 断言失败。
- 转绿：`pnpm test:manual-furniture-growth` 通过，检查组/单元 ID、pair 件序、主续、占用方向关闭和左右开放手柄。
- `pnpm e2e:manual-desk-groups` 通过，真实 store 连续放置上下两件后验证自动成组、占用方向不重复添加及左右扩展入口。
- `pnpm build` 与 `git diff --check` 通过。

## 遗留

验证使用本机 Chrome、模拟 API 和确定性几何，未执行真实账号业务验收。

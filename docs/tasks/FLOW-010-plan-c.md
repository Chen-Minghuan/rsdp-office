# FLOW-010 房间方案 Plan C

## 2026-12-17 最多三种方案

- 房间方案槽位扩展为 Plan A / Plan B / Plan C，最多创建三种。新方案按 A→B→C 顺序创建，首次创建时复制当前激活方案内容；创建 Plan C 后不再显示添加按钮。
- 后端 `office_room_scheme.inactive_json` 改为按槽位字母索引的映射，保存除当前激活槽外的所有方案；启动迁移兼容旧版单槽结构并把槽位约束扩展到 A/B/C。`room-scheme` 状态与 `slots` 接口返回已创建槽位及各槽家具摘要，确认/取消与楼层确认门禁继续校验当前激活槽。
- `/canvas` 产品方案视图按已创建槽位显示 Plan A/B/C，添加按钮根据下一个缺失槽位创建。`/proposal` 空间详情方案按钮、待确认方案横幅、预检查提示和项目总览方案列均支持展示与切换 Plan C。
- 2026-12-17 双轴审查后补测：`pnpm test:scheme-slots` 常驻纯函数测试覆盖槽位排序/上限、旧状态兼容及三槽家具摘要；新增 `pnpm e2e:scheme-slots` 独立模拟 UI 并通过，实际执行创建 B、从 B 创建 C、复制当前槽、创建 C 后隐藏添加入口、全案清单三槽摘要、确认/取消 Plan C 与取消后切回 A。`e2e-room-editing` 与 `e2e-proposal-group-nav` 通过。Java 全量 946 项，0 失败、0 错误、126 项数据库环境门控跳过；前端 `pnpm build` 通过。
- `e2e-product-scheme` 已更新旧返回入口、缩放控件和成功反馈等待方式，并扩展 A/B/C 场景；完整套件仍停在“刷新后模板尚未恢复时进行的几何编辑轮换 spaceTemplateId”断言。将同一更新脚本放到 `main`（`55d2eb1e`）的独立构建上复跑，得到相同失败，故属于基线既有问题，本任务未修改模板业务代码或删除该断言。独立 Plan C 专项的通过不替代完整套件。
- `e2e:workflows` 仍停在已移除的「进入家具排版 →」，`MOCK_API=1 pnpm e2e:smoke` 仍停在已移除的「选择 / 缩放」；均不计入通过。真实 PostgreSQL 迁移、真实账号和人工业务验收未执行；未配置独立 lint/typecheck 或统一 CI。

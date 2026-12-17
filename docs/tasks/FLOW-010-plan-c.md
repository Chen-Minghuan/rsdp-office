# FLOW-010 房间方案 Plan C

## 2026-12-17 最多三种方案

- 房间方案槽位扩展为 Plan A / Plan B / Plan C，最多创建三种。新方案按 A→B→C 顺序创建，首次创建时复制当前激活方案内容；创建 Plan C 后不再显示添加按钮。
- 后端 `office_room_scheme.inactive_json` 改为按槽位字母索引的映射，保存除当前激活槽外的所有方案；启动迁移兼容旧版单槽结构并把槽位约束扩展到 A/B/C。`room-scheme` 状态与 `slots` 接口返回已创建槽位及各槽家具摘要，确认/取消与楼层确认门禁继续校验当前激活槽。
- `/canvas` 产品方案视图按已创建槽位显示 Plan A/B/C，添加按钮根据下一个缺失槽位创建。`/proposal` 空间详情方案按钮、待确认方案横幅、预检查提示和项目总览方案列均支持展示与切换 Plan C。
- 验证：前端 `pnpm build` 通过；Java 全量 `mvn -f backend/pom.xml test` 通过（含新增 Plan C 顺序/上限与旧数据兼容测试）；`e2e-proposal-group-nav.mjs` 通过；临时 Playwright 模拟用例验证 canvas 创建 A→B→C、创建 C 后隐藏添加按钮、proposal 显示/切换/确认 Plan C 通过。`e2e-room-editing.mjs` 与 `e2e-product-scheme.mjs` 停在本次改动前主线已存在的旧控件断言（上一提交已移除方案反馈文本、标题栏返回入口变化），未计入通过；真实 PostgreSQL 迁移与人工业务验收未执行。

# CAT-018 商品导入批量跳过已有型号

状态：已编码待验证（构建、专项与模拟 UI 回归通过，真实业务验收待执行）
更新日期：2026-12-03
负责人：Codex
基线/交付版本：基线 `d2ba202b`；工作区（codex/product-import-skip-existing）
关联：[商品需求](../product-requirements.md)、[本地商品录入](INTEG-003-office-product-review.md)

## 目标与验收

Excel 中包含本工作区已有商品时，不再逐条取消选择或被第一件重复商品阻断整批。

- [x] 模板和供应商原表预览一次核对已有型号，显示跳过数量及型号；新商品仍按既有资料检查确认（模拟 UI）。
- [x] 已有商品不占新增额度，不更新已有商品、规格、图片、价格或版本（隔离 PostgreSQL）。
- [x] 正式保存在工作区事务锁内再次跳过重复型号，覆盖预览后另一批导入的情况（隔离 PostgreSQL 顺序模拟另一批先提交，未进行双连接并发压力测试）。
- [x] 完成后汇总新增与跳过数量；批次重试返回原保存结果，全部重复也可安全处理（模拟 UI 与隔离 PostgreSQL）。
- [x] 手工新增和编辑沿用原有重复/版本冲突检查，跳过策略拒绝编辑 ID（隔离 PostgreSQL；既有版本冲突逻辑未改）。
- [ ] 在用户实际工作簿和实际工作区验证并部署。

## 实施与契约

预览新增 `existingModels`，按当前工作区和绑定供应厂匹配厂内型号；无绑定供应厂时遵循既有规则匹配工作区内所有供应厂。型号沿用去首尾空白、区分大小写的既有保存规则。前端直接排除这些商品，集中展示跳过列表。

保存请求新增可选 `skipExisting`（默认 false），仅适用于新增。Excel 确认传 true；服务端在工作区锁内过滤重复型号后计算额度并保存，只返回实际新增商品。请求摘要包含跳过策略，重复提交返回原结果。全跳过批次保存空结果，不推送空审核单；导入历史的商品数量继续仅统计实际新增。无需数据库迁移。

## 验证记录

2026-12-03，JDK 21、本机 Chrome、工作区代码：

- 前端 `pnpm --config.verify-deps-before-run=false build` 通过。标准 `pnpm build` 首次被 pnpm 自动依赖核验触发的非交互安装阻止；关闭本次命令的自动依赖核验后使用已有依赖正常构建，未改锁文件和依赖。
- `BASE_URL=http://127.0.0.1:3018 PLAYWRIGHT_EXECUTABLE_PATH=… pnpm --config.verify-deps-before-run=false e2e:workflows` 通过。新增模板与供应商混合重复、全部重复、重复不占最后一个额度、预览后服务端再次跳过及结果汇总断言。拦截 API，不代表真实业务验收。
- 同一临时前端服务 `MOCK_API=1 … pnpm --config.verify-deps-before-run=false e2e:smoke` 通过。
- `mvn -f backend/pom.xml -Dtest=LocalProductImportPostgresTest,LocalProductWorkbookTest test`：22 项通过，0 跳过；新增 8 项使用一次性数据库和随机 schema，覆盖原商品/规格/图片/参考价保留、最后名额、全跳过空推送、批次重放、手工重复、非法商品回滚、绑定供应厂范围、旧请求摘要兼容及预览后另一次导入。
- `mvn -f backend/pom.xml test` 在一次性数据库中：651 项，1 失败、0 错误、7 跳过。唯一失败为已有 `LocalFavoritePostgresTest` 的精确列表断言（搜索 `MODEL-NEW` 同时召回 `TEA-TABLE`）；使用 `git archive d2ba202b backend` 导出的未修改基线在另一一次性数据库单独运行此测试，复现同一失败。本次不修改无关搜索/收藏规则。
- 全量检查第一次直接指向已有本机库时额外遇到 `LocalCatalogReaderPostgresTest` 尝试删除已有索引依赖的 `pg_trgm` 扩展而报错；改为一次性空数据库后此项通过。未为通过测试删除业务库扩展或索引。
- `git diff --check`、新增文档相对链接检查通过。未执行独立 lint/typecheck（项目未配置）。

首次交付时尚未重启现用前后端或部署测试站，用户实际工作簿和真实工作区导入未验收。已有 `INTEG-003` 文档的未提交修改原样保留。

## 2026-12-03 本机旧标签页复核

用户再次反馈 `13MYM005` 重复报错。检查本机 `3001` / `8082`，两者已由 10:37 构建的 `output/local-runtime/restart-20261203.CJoVTiyI` 提供；运行 JAR 的 `LocalProductService`、`LocalProductModels$SaveRequest`、`LocalProductWorkbook` 与本次编译结果一致，实际提供的前端 `DmG5yHBy.js` 含批量跳过提示。Edge 中原有标签页尚未刷新，仍显示旧导入组件、10 件勾选和旧重复报错。

通过用户原有已登录的 `http://localhost:3001/products/local` 标签页刷新，重新选择同一真实文件 `1宋韵（月影胡桃.xlsx`，页面直接显示「已跳过 10 件已有型号商品 · 查看型号」和「此文件中的商品型号均已存在，无需重复导入」，不再要求核对品类或逐件取消选择。前后录入占用均为 56 / 5000 件，未执行新增或覆盖保存。

结论：本机真实工作簿的全部重复预览已核验，问题为旧标签页保留旧脚本。真实混合新旧商品的正式写入、测试站及生产部署仍未在本轮验收。

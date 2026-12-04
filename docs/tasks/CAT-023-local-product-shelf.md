# Office 本地商品上下架

更新日期：2026-12-04。分支 `hxy/shelf`，基于 `dev/hxy`（= `upstream/main` @ `427a31d9`）。

## 目标

本地商品库在「确认入库即上架」之外，增加显式的单件/批量上架、下架：

- 单个与批量共用一套后端逻辑（单个即数量为 1 的批次）。
- 整批原子：一件冲突整批回滚，明确提示「本次未下架任何商品」。
- 逐商品 revision 校验；已是目标状态按幂等成功处理，不重复 bump。
- 排序加锁 + 批次 `batchId` 幂等，支持网络重试。
- 下架不级联删除：购物车、画布、已确认报价、方案快照保留。
- 已下架商品退出新选品与新报价；已选方案保留，报价/方案确认时拦截。

## 接口

`PUT /api/v1/office/local-products/shelf`

请求：

```json
{ "batchId": "uuid", "shelfStatus": "off", "products": [{ "id": "LOCAL-A", "revision": 3 }] }
```

响应：

```json
{ "batchId": "uuid", "shelfStatus": "off", "products": [{ "id": "LOCAL-A", "shelfStatus": "off", "revision": 4 }] }
```

约束：1–100 件、ID 去重、全部属于当前工作区、`requireWriter()`、逐商品 revision、`batchId` 幂等。

列表接口 `GET /api/v1/office/local-products?status=on|off`，响应新增 `onCount`/`offCount` 供页签计数。

## 数据变更

- `office_product.shelf_status`：`on`/`off`，默认 `on`，带检查约束与 `(workspace_id, shelf_status, updated_at desc, product_id)` 索引。
- `office_product_shelf_batch`：`(workspace_id, batch_id)` 主键，存操作人、目标状态、请求哈希与结果 JSON，用于幂等重放。

迁移：`backend/src/main/resources/db/migrations/20261204_office_product_shelf.sql`，已在 `SchemaInitializer` 注册。

## 并发与可用性

- 批量下架先按 `product_id` 排序再 `SELECT ... FOR UPDATE`，与后续报价确认的行锁顺序保持一致，避免死锁。
- 选品/报价的商品解析统一走 `LocalCatalogReader.activeVariants`、`browseRows`、`findByIds` 等，新增 `p.shelf_status = 'on'` 过滤：
  - 下架后 `currentProductVariant` 返回 null → 选品绑定与方案确认报「商品已不可用」。
  - 报价 `QuotationCatalog` 读不到本地商品 → 报价确认报「商品已下架或不在当前商品目录，需重新选品」。
- 上架要求至少一条有效规格；下架不校验价格与引用。
- 审计：仅真实发生 on↔off 翻转的商品写 `PRODUCT_SHELF_CHANGED`，幂等 no-op 不写。

## 验证

- Java 主/测试源码编译通过；`mvn -f backend/pom.xml clean test` 退出码 0（Postgres 用例无 `RSDP_TEST_POSTGRES_URL` 跳过；本地环境需先 clean，否则 `target` 里残留旧 class 会触发 surefire 发现失败）。
- 新增 `LocalProductShelfPostgresTest`（Postgres 门控）：单件幂等、旧 revision 整批回滚、混合状态幂等、重复 ID/缺件整批拒绝、同 batchId 不同内容 409、100 件上限、上架需有效规格。
- `git diff --check` 通过。
- 未执行：前端 `pnpm build`（沙箱内 pnpm 11 在 install 链接阶段卡死，见下），真实 Postgres 与业务联调。

## 未覆盖与后续

1. 报价确认目前只锁楼层、未按 `product_id` 排序锁商品行；批量下架侧已按序加锁。极端并发下「报价先读到 on、随后下架提交」的窗口未完全消除，需要时在报价确认入口按同样序锁本地商品行。
2. 前端页签/勾选/批量按钮已实现，但构建与 UI 回归未跑：沙箱 pnpm 在 `pnpm install` 链接阶段无限循环，需在正常终端执行 `pnpm install --trust-lockfile` 后 `pnpm build` 复核。
3. 「一键下架当前筛选结果」首期不做。

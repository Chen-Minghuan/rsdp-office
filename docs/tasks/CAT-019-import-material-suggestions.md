# CAT-019 商品材质待补充与当前商品 AI 建议

状态：已验收（本机指定商品预览、真实模型调用与模拟回归）
更新日期：2026-12-03
交付版本：工作区，保留 CAT-018 及其他已有改动。

## 目标与验收

- 缺材质的商品在列表和详情标为「待补充材质」，不显示「资料齐全」。保留材质可选的既有保存规则。
- 材质识别的数量提示、失败反馈和建议只显示在所属商品，切换商品不串用。
- 当前商品即使原表说明为空，也能通过 AI 识别当前预览图片获得待确认建议；不借用相邻商品数据。
- 图片只给出外观可判断的材质大类，具体基材、种类和等级不得伪装为原表事实。建议采纳前保留空材质与待补充状态。
- 更新本机前后端，并在真实格致工作簿的 `12FWS202` 上调用模型核验。

## 接口与实现

新增 `POST /api/v1/office/local-products/excel-product-material-suggestion`，接收当前商品名称、型号、原表说明和当前会话预览图片引用。后端核验录入权限和图片归属，从 `WorkbookPreviewCache` 读取字节并转换为 PNG，复用 Qwen 客户端。

返回 `material`、`basis`（`SOURCE_TEXT` / `IMAGE_ESTIMATE` / `UNKNOWN`）和 `reason`。说明证据继续要求材料词连续原样出现；图像推测仅允许板材、木质材料、金属、玻璃、石材、皮革类、织物、塑料。无证据不补值。前端只保留建议，用户采用后才写入可编辑字段；正式入库仍需确认。

旧说明提取接口保留，批量识别提示按商品存放。材质为空不额外阻止导入，不改变已有接口的可选字段契约。

## 验证记录

2026-12-03，工作区代码、JDK 21、本机 Chrome / Edge：

- 前端 `pnpm --config.verify-deps-before-run=false build` 通过。
- `mvn -f backend/pom.xml -Dtest=WorkbookMaterialSuggestionServiceTest,LocalProductImportAssistantTest,LocalProductWorkbookTest test`：23 项，0 失败、0 错误、0 跳过。新增 5 项验证当前图片及账号归属、无说明的图片估计、拒绝无原文支持的具体基材、纯文字证据、无证据不调用模型、权限/预览失效先拒绝及畸形输入/响应。
- `BASE_URL=http://127.0.0.1:3018 PLAYWRIGHT_EXECUTABLE_PATH=… pnpm --config.verify-deps-before-run=false e2e:workflows` 通过。模拟两件商品：缺材质无绿色齐全标记、原表为空仍可请求识别、建议采用前不回填、切换商品不串数量提示/建议/错误、采纳后材质与状态联动。首次回归在采纳后的输入标签查询超时，定位为来源标签改变了输入无障碍名称；补固定 `aria-label="材质"` 后回归通过，最后前端构建版本再次通过。
- `mvn -f backend/pom.xml -DskipTests package` 成功。前后端复制至独立运行目录 `output/local-runtime/material-20261203.iy3godtj`；后端使用其中 `office.jar`，最终前端使用 `web-verified/.output`。本机 `3001` / `8082` 已更新；前端 200、匿名商品接口 401，已有登录会话保持有效。未改数据库结构或用户商品数据。
- 在用户原有已登录的本机 Edge 标签页重新打开 `/products/local?view=import`，选择真实格致原表（25 MB），搜索 `12FWS202`。列表与详情均显示「待补充材质」，无「资料齐全」。点击「AI 识别当前商品材质」真实调用 Qwen 后显示「当前商品 1 个规格有 AI 材质建议」「AI 建议：板材、金属」及「基于商品图片估计，具体材质待确认」。材质输入保持空白，未点击采用或确认导入；工作区商品数量仍为 56 件。
- `git diff --check`、相关文档相对链接核对通过。

本次不重新运行无关 Java 全量测试（CAT-018 已记录原版本收藏搜索断言失败）。没有执行新商品正式保存；服务器测试站和生产未部署。模型结果只是当前商品图片的估计，不能确认具体板材基材和金属种类。

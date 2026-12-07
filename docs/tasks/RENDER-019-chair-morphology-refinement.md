# RENDER-019 休闲四脚椅与办公转椅形态拆分

日期：2026-11-27
状态：已实现；样例、参数回归、加载和版本失效测试通过

## 问题与原因

左侧两件独立椅与圆桌配套椅都是 `chair`，但不应共用同一外观。原实现只有“矩形座面 + 直立矩形靠背 + 两侧扶手柱 + 通用脚”的骨架，商品参数不足以表达四脚细腿休闲扶手椅。

QC 原先验证生成结果与自身参数轮廓的一致性，不验证与商品照片的相似度；因此错误的通用椅也可能通过数值 QC。

## 修改逻辑

### 1. 椅类形态参数

- `frameStyle`：`lounge` 四脚休闲扶手椅、`task` 办公转椅、`standard` 通用四脚/板式椅。
- 新增靠背后仰角、横向弧面、座垫厚度、座垫圆角、细腿半径。
- 扶手区分 `integrated` 侧框架和 `separate` 独立扶手。
- 缺省值按脚型推导：五星脚为 task，四脚为 lounge；显式形态优先。
- 参数仍受毫米尺寸、上下限和非法组合控制，形态变化会改变 `frameKey`，不同商品/变体的 GLB 仍独立。

### 2. Blender 结构

- lounge：圆角薄座垫、闭合的横向弧面后靠背、四根细锥腿、与座框连接的扶手侧框架。
- task：保留原气杆、五星脚、脚轮、独立座背，不套用休闲椅形态。
- 修复了初版靠背封口错误、扶手过宽和后仰方向符号错误；负角度现在让靠背顶部沿 +Y 远离座面，QC 增加顶部平均 Y 大于底部的方向断言。后续按真实页面与 Three.js 正侧面复核，进一步将靠背下缘接回座垫后缘、扶手后端接回靠背两侧，不再只验证后仰而忽略连接。曲面方向单独校验：中部向椅后凸起，座面/人体侧形成凹面，避免凸点朝向人体。没有降低 0.75 轮廓 QC 阈值。
- 继续保持中性白模材质，不把照片投影到模型上。

### 3. 旧模型失效

- 任务表新增 `generator_version`，当前生成器版本为 5；版本 5 使座面侧为凸面的旧模型失效。
- 旧版本成功模型不再直接复用，会重新入队生成；新版本且 GLB 存在才复用。
- 后端文件读取按当前 manifest 版本过滤，生成过程中不会读取旧版本 GLB。
- 没有删除真实商品资产、修改商品绑定或现有排版。

## 文件清单

| 文件 | 修改内容与职责 |
| --- | --- |
| `frontend/app/utils/furniture3d/l2ChairParams.ts` | 休闲/转椅形态、曲面、圆角、细腿和扶手参数归一化。 |
| `frontend/scripts/l2/blender_l2_worker.py` | 休闲椅闭合曲面、细锥腿、侧框架和座框；转椅回归路径。 |
| `frontend/scripts/l2/l2-asset-worker.mjs` | 视觉模型分类提示和 manifest 生成器版本。 |
| `frontend/scripts/test-l2-product-model.mjs` | 形态参数边界和结构键隔离回归。 |
| `backend/src/main/resources/db/migrations/20261126_l2_asset_jobs.sql` | 幂等增加生成器版本字段。 |
| `backend/src/main/java/com/rsdp/officeproduct/importer/office/service/L2AssetJobService.java` | 旧版本重生成、当前版本模型文件过滤。 |
| `backend/src/test/java/com/rsdp/officeproduct/importer/office/service/L2AssetJobServiceTest.java` | 版本复用与旧版本再生成测试。 |
| `docs/status.md` | 当前进度与验证记录。 |
| `docs/tasks/RENDER-019-chair-morphology-refinement.md` | 本修改说明。 |

## 实际验证

- `node frontend/scripts/test-l2-product-model.mjs`：通过；覆盖形态参数、结构键及既有品类回归。
- 当时曾通过本地样例验证休闲椅和办公转椅生成，测试输入已按要求清理；真实商品生成走 `l2:product`。
- 现有 `GLTFLoader` 实际解析新休闲椅 GLB 成功。
- `mvn -f backend/pom.xml -Dtest=L2AssetJobServiceTest test`：6 项通过，0 失败。
- 前端生产构建：通过。
- `git diff --check`：通过。

## 视觉复核与边界

已将整张页面截图裁成单品参考，原页面截图不作为干净单品图。新模型已能区分四脚休闲扶手椅与办公转椅，但扶手曲线、软包边缘和局部比例仍是简化近似，不宣称与商品照片完全一致。

未对真实商品 ID 执行重新生成或页面验收；两张不同商品椅在后续真实生成时应分别提取图片参数并复核。未提交代码。

# RENDER-020 椅类形态族与结构参数扩展

日期：2026-11-28
状态：已实现；四种新形态、参数回归、GLB 加载、构建和版本测试通过

## 任务目标

不再让所有四脚椅只改变宽高和曲面。按用户要求同时实现：

- 形态分类与大模型选择提示；
- 完整受控 JSON 参数；
- 北欧细框、中式圈椅、弓形脚、无扶手四脚椅的真实几何结构；
- 座形、靠背、扶手、支撑与材质分区；
- QC、结构键、样例与加载验证。

不是只给 JSON 加字段，也没有把新款式强行回退为通用 lounge。

## 实现逻辑

### 1. 形态与参数选择

- `chairStyle` 支持 `task / lounge / nordic / round-arm / cantilever / side-chair`。
- 大模型先选形态，再填写该形态允许的受控参数；无法匹配时返回 `unsupported`。
- 保留旧 `frameStyle` 和 `leg` 输入的兼容默认，已有 lounge/task 生成路径不变。
- 参数归一化统一约束毫米尺寸、上下限和枚举；结构差异进入 `frameKey`，不同商品与变体仍独立生成 GLB。

### 2. 结构参数

- 座面：`seatShape`、`seatThicknessMm`、`seatCornerMm`、`seatCushion`。
- 靠背：`backStyle`、`backTopStyle`、`backHeightMm`、`backThicknessMm`、`backAngleDeg`、`backCurveMm`、`backSlatCount`。
- 扶手：`armStyle`、`armWidthMm`、`armHeightMm`、`armCurveMm`、`armConnection`。
- 支撑：`legStyle`、`legRadiusMm`、`legTaperRatio`、`legSplayDeg`、`legCurveMm`、`stretcherStyle`、`caster`。
- 材质分区：`frameMaterial`、`seatMaterial`、`backMaterial`。白模仍统一中性材质，但几何区分薄板、软包、框架和开放靠背。

### 3. Blender 几何

独立 `blender_chair_variants.py`，避免继续把主生成器堆成单一文件：

- `nordic`：细框、薄座垫、薄靠背、外张细腿和简洁扶手。
- `round-arm`：连续弯木扶手与拱形靠背圈、开放框架、侧撑。
- `cantilever`：连续弓形金属支撑，不再使用四根直腿。
- `side-chair`：无扶手、圆座面、条背结构。
- 通用结构同时支持矩形/圆/前宽后窄座面、整板/条背/镂空/分段靠背、横撑与材质分区。

原 lounge 的凹面朝向人体、后仰和座背连接校验保持；新生成器版本为 6，旧模型会重新生成。

## 文件清单

| 文件 | 修改内容与职责 |
| --- | --- |
| `frontend/app/utils/furniture3d/l2ChairParams.ts` | 形态族、结构参数、材质分区、边界与兼容默认。 |
| `frontend/scripts/l2/blender_chair_variants.py` | 四种新形态和通用座背/扶手/支撑几何。 |
| `frontend/scripts/l2/blender_l2_worker.py` | 接入独立形态生成模块，保留原有转椅/lounge 路径。 |
| `frontend/scripts/l2/l2-asset-worker.mjs` | 大模型形态选择与结构提示、版本 6 manifest。 |
| `backend/src/main/java/com/rsdp/officeproduct/importer/office/service/L2AssetJobService.java` | 旧模型按版本 6 失效。 |
| `frontend/scripts/test-l2-product-model.mjs` | 全形态默认、结构键与既有品类回归。 |
| `docs/status.md` | 当前进度与验证结果。 |
| `docs/tasks/RENDER-020-chair-form-families.md` | 本修改说明。 |

## 实际验证

- `node frontend/scripts/test-l2-product-model.mjs`：通过；覆盖四种形态、结构键、材质和既有品类回归。
- 当时曾通过四种本地样例验证 Blender 生成，测试输入已按要求清理；真实商品生成走 `l2:product`。
- 四份 GLB 均由现有 `GLTFLoader` 实际解析成功，网格数量和结构不同。
- 前端生产构建：通过。
- `mvn -f backend/pom.xml -Dtest=L2AssetJobServiceTest test`：6 项通过，0 失败。
- `git diff --check`：通过。

## 预览与边界

以上为不同结构的参数化中性示意模型，不是具体商品的照片级还原或人工视觉批准。未对真实商品 ID 批量生成，未修改现有排版、商品绑定或持久资产库。需重启后端使版本 6 生效，再按真实商品图复核形态选择和外观。代码未提交。

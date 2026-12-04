# RENDER-018 会议/茶几/前台 L2 商品模型扩展

日期：2026-11-27
状态：已实现；参数、三类生成与加载验证通过

## 任务目标

沿用椅类扩展的同一闭环，新增三类 L2 商品示意模型：

- 会议/洽谈桌：矩形、圆形、椭圆、船形。
- 茶几/边几：矩形、圆形、椭圆、船形及四脚/板式/中柱支撑。
- 前台/吧台：直线、L 形、台面前挑、前立面和踢脚。

不复制任务入队、GLB 注册、加载和回退架构，不修改数据库、白膜主组件或现有排版。

## 实现逻辑

### 1. 分类与参数

- 商品资料分别映射为 `conference-table`、`coffee-table`、`counter`。
- 自动分类提示已允许三类，其他品类仍返回 `unsupported`。
- 会议/茶几独立 `l2TableParams.ts`：桌形、台面厚度、支撑方式和桌腿内缩，禁止过大/非法尺寸。
- 前台独立 `l2CounterParams.ts`：直线/L 形、台面厚度、前立面高度、踢脚高度、侧翼宽度和方向；L 形至少要求 900mm 进深。
- 缺高度时按类回退：会议 750、茶几 450、前台 1100mm；真实商品有高度仍以真实尺寸为准。
- 参数进入现有 `frameKey`，结构变化产生新键，材质变体不复制几何。

### 2. Blender 与 QC

- 会议/茶几使用同一受控桌形生成器：矩形、圆/椭圆、船形，四脚、板式或中柱底座。
- 前台增加直线/L 形台体、台面、前立面和踢脚。
- 必备部件分别校验：会议/茶几 `desktop/leg`；前台 `counterBody/counterTop/counterFascia`。
- 复用现有尺寸归一、流形/面数/轮廓 QC 和 `pipeline_valid` 状态。
- 船形轮廓 QC 使用与参数一致的船形轮廓参考，不将矩形轮廓当作船形，也不降低 0.75 的验收阈值。

### 3. 白膜接入

继续走现有 manifest、GLTFLoader、实例克隆、尺寸适配、主题中性材质和失败恢复链路，不新增第二套渲染逻辑。

## 文件清单

| 文件 | 修改内容与职责 |
| --- | --- |
| `frontend/app/utils/furniture3d/l2TableParams.ts` | 会议/洽谈桌与茶几的桌形、台面和支撑参数边界。 |
| `frontend/app/utils/furniture3d/l2CounterParams.ts` | 前台/吧台形状、台面、前立面、踢脚和 L 翼参数。 |
| `frontend/scripts/l2/l2-product-source.mjs` | 三类分类映射与缺省高度。 |
| `frontend/scripts/l2/l2-asset-worker.mjs` | 三类受控提示、归一化和必备部件接入。 |
| `frontend/scripts/l2/blender_l2_worker.py` | 桌形与前台几何、L 翼、QC 部件和船形轮廓参考。 |
| `frontend/scripts/l2/sample-conference-job.json` | 2600×1200×750mm 船形会议桌样例。 |
| `frontend/scripts/l2/sample-coffee-job.json` | 700×700×450mm 中柱圆茶几样例。 |
| `frontend/scripts/l2/sample-counter-job.json` | 2200×1500×1100mm L 形前台样例。 |
| `frontend/scripts/test-l2-product-model.mjs` | 三类分类、参数边界、结构变化和既有品类回归。 |
| `frontend/package.json` | 增加三类样例入口。 |
| `docs/status.md` | 记录实现和验证结果。 |
| `docs/tasks/RENDER-018-table-counter-l2-generation.md` | 本修改说明。 |

## 实际验证

- `node frontend/scripts/test-l2-product-model.mjs`：全部通过，覆盖三类与既有桌/沙发/柜/椅类。
- `pnpm l2:sample:conference`：通过，`pipeline_valid`；2600×1200×750mm，船形轮廓 IoU 约 0.988，1256 三角面。
- `pnpm l2:sample:coffee`：通过；700×700×450mm，圆形中柱茶几，轮廓 IoU 约 0.781，816 三角面。
- `pnpm l2:sample:counter`：通过；2200×1500×1100mm，L 形前台，轮廓 IoU 约 0.847，1316 三角面。
- 三份 GLB 均通过现有 `GLTFLoader` 实际解析。
- 前端生产构建：通过。
- `git diff --check`：通过。

## 预览与边界

- [船形会议桌](../../output/temp/RENDER-018-conference.png)
- [圆形茶几](../../output/temp/RENDER-018-coffee.png)
- [L 形前台](../../output/temp/RENDER-018-counter.png)

以上为参数化中性示意模型，不代表具体商品照片级外观或人工视觉批准。未对真实商品 ID 执行生成，未新增商品或修改现有排版，代码未提交。

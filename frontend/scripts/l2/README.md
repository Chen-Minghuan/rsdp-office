# L2 商品示意模型 worker（受控）

目标：把商品图和准确尺寸转成受控的临时 L2 模型，不让 LLM 自由执行几何代码，也不在仓库积累生成资产。

## 链路

```text
job.json / 商品变体 ID
  → categoryOf                 categoryPath / kind / desc / name
  → classifyCategory           特殊名称再用商品图分类 desk / sofa / cabinet / unsupported
  → llmParams                  只输出受控参数
  → normalizeL2*Params         尺寸、类别和结构硬边界
  → blender_l2_worker.py       确定性建模与四视角预览
  → approveL2PipelineAsset     占地 / 部件 / 流形 / 面数 / 俯视管线 IoU
  → 后端临时目录               GLB + PNG + 临时 JSON
  → API manifest/file          前端直接读取并注册到页面内存
  → WhiteModelPreview         QC 通过自动载入，标记“自动示意 / 待复核”
```

不再生成 `frontend/public/models/l2`，也不维护 `index.json`。后端为每次运行创建独立临时目录，停止服务时删除；商品变更、后端重启或临时文件不存在时重新生成。

## 按真实商品生成

```bash
cd frontend
pnpm l2:product <商品变体 ID>
# 等价于
node scripts/l2/l2-asset-worker.mjs --product <商品变体 ID>
```

1. 用 `.env` 的 `RSDP_BOOTSTRAP_*` 登录本地后端。
2. 从 `/api/v1/office/products` 读取名称、分类、宽深高、颜色和商品图。
3. 品类优先读取 `categoryPath / kind / desc / name`；仍无法判断时，用商品图在 desk/sofa/cabinet/unsupported 中受控分类。
4. 数值 QC 通过后自动载入当前白模；人工可对照四视角再执行 `pnpm l2:approve <资产键> <审核人>`，将当前临时资产标为 approved。

后端调用 worker 时通过 `RSDP_L2_OUTPUT_DIR` 指定本次服务的临时目录。手动运行且未设置该变量时，产物写入系统临时目录下的 `rsdp-office-l2`，仍不会写入仓库。

## 运行样例（离线参数夹具）

```bash
cd frontend
USE_REAL_LLM=false pnpm l2:sample
USE_REAL_LLM=false pnpm l2:sample:desk
USE_REAL_LLM=false pnpm l2:sample:desk-l
USE_REAL_LLM=false pnpm l2:sample:cabinet
```

样例参数只是离线调试输入。真实链路可复用以下配置：

```bash
VISION_API_KEY=sk-...
VISION_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
VISION_MODEL=qwen3-vl-plus
CODER_MODEL=qwen-max
USE_REAL_LLM=true
```

Blender 路径默认 `C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`，可用 `BLENDER_PATH` 覆盖。

## 当前边界

- 已实现 sofa（直形/弧形/波浪/圆形，不含贵妃位和 L 型）、desk（直桌 / L 型桌，含屏风、抽屉柜、挡板）与 cabinet（开门、抽屉、开放格、左右混合；踢脚/柜腿/落地底座）。
- 柜类通过 `columns / rows / front / base / panelThicknessMm` 复用同一生成器，QC 分别核验柜体、前脸和底座；开放格不强制要求门板。
- L 型主台面至少 450mm、侧翼至少 180mm；“延伸位/桌面悬挑”不等于 L 型，总进深不足 630mm 时自动校正为直桌并记录 `paramCorrections`。
- silhouette IoU 只有“生成模型 vs 业务俯视轮廓”的管线校验；front/side 不复制 top 数值，商品相似度仍需查看四视角。
- 已绑定商品首次生成期间显示等待层和秒数，不先展示 L1；失败时显示明确原因。无商品绑定的家具使用 L1/L0。
- 原始白模的地板、L0/L1/L2 家具和配套椅统一使用同一种白色；彩色只保留在独立装修预览和功能标注中。
- GLB 受业务占地收缩/回正保护，模型和颜色都不反向修改 2D 排版。

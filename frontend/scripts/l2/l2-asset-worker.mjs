import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { stripTypeScriptTypes } from 'node:module'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const execFileAsync = promisify(execFile)
const root = fileURLToPath(new URL('../../', import.meta.url))
const l2Worker = fileURLToPath(new URL('./blender_l2_worker.py', import.meta.url))
const assetsRoot = process.env.RSDP_L2_OUTPUT_DIR || path.join(os.tmpdir(), 'rsdp-office-l2')

async function moduleUrl(url, dependencies = {}) {
  let source = stripTypeScriptTypes(await readFile(url, 'utf8'))
  for (const [alias, target] of Object.entries(dependencies)) source = source.replaceAll(`'${alias}'`, `'${target}'`)
  return 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
}
const registryUrl = await moduleUrl(new URL('../../app/utils/furniture3d/modelRegistry.ts', import.meta.url))
const l2 = await import(await moduleUrl(new URL('../../app/utils/furniture3d/l2ProductModel.ts', import.meta.url), { './modelRegistry': registryUrl }))
const { l2InputProblem, normalizeL2SofaParams, l2FrameKey, l2AssetKey, approveL2PipelineAsset, approveL2VisualAsset, L2_SCHEMA_VERSION } = l2
const { normalizeL2DeskParams } = await import(await moduleUrl(new URL('../../app/utils/furniture3d/l2DeskParams.ts', import.meta.url)))
const { normalizeL2CabinetParams } = await import(await moduleUrl(new URL('../../app/utils/furniture3d/l2CabinetParams.ts', import.meta.url)))
const { normalizeL2ChairParams } = await import(await moduleUrl(new URL('../../app/utils/furniture3d/l2ChairParams.ts', import.meta.url)))
const { normalizeL2TableParams } = await import(await moduleUrl(new URL('../../app/utils/furniture3d/l2TableParams.ts', import.meta.url)))
const { normalizeL2CounterParams } = await import(await moduleUrl(new URL('../../app/utils/furniture3d/l2CounterParams.ts', import.meta.url)))

const BLENDER_PATH = process.env.BLENDER_PATH || 'C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe'

/** 复用项目视觉模型配置；L2_LLM_* 仍可覆盖。不覆盖已有 process.env。 */
for (const envFile of [path.join(root, '.env'), path.join(root, '..', '.env')]) {
  if (!existsSync(envFile)) continue
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (!match || process.env[match[1]] !== undefined) continue
    process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '')
  }
}
// 优先 L2_* 专用变量；其次复用仓库根 .env 已有的 DashScope 配置，避免密钥重复。
const LLM_KEY = process.env.L2_LLM_KEY || process.env.VISION_API_KEY || process.env.DASHSCOPE_API_KEY
const LLM_BASE_URL = (process.env.L2_LLM_URL || process.env.VISION_BASE_URL
  || process.env.DASHSCOPE_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1').replace(/\/$/, '')
const LLM_VISION_MODEL = process.env.L2_LLM_MODEL || process.env.VISION_MODEL
  || process.env.RSDP_VISION_MODEL || 'qwen3-vl-plus'
const LLM_CODER_MODEL = process.env.L2_LLM_CODER_MODEL || process.env.CODER_MODEL || 'qwen-max'
const USE_REAL_LLM = (process.env.USE_REAL_LLM || 'true') !== 'false' && !!LLM_KEY
const CHAT_COMPLETIONS_URL = LLM_BASE_URL.endsWith('/chat/completions') ? LLM_BASE_URL : `${LLM_BASE_URL}/chat/completions`

function jobOverall(job) {
  return {
    productId: job.productId,
    variantId: job.variantId,
    widthMm: job.widthMm,
    depthMm: job.depthMm,
    heightMm: job.heightMm,
    materialKey: job.materialKey,
  }
}

function SOFA_PROMPT(job) {
  return `你是 L2 商品示意模型参数助手。只输出 JSON，不要解释。字段必须是受控参数：seatHeightMm, seatDepthMm, backHeightMm, backAngleDeg, backThicknessMm, armrest(none|low|high|wide|integrated), armWidthMm, leg(metal|wood|plinth|caster|hidden), sections(1-8), curve(straight|arc|wave|round)。商品：${job.productName || job.productId}，类别 ${job.category}，总体 ${job.widthMm}×${job.depthMm}×${job.heightMm}mm。必须保持比例、座深、靠背、扶手、腿式、分块大致正确，不得超出总体尺寸。当前不支持贵妃位或 L 型沙发，遇到这些商品只返回 {"unsupported":"原因"}，不得按直沙发生成。`
}

function DESK_PROMPT(job) {
  return `你是 L2 桌类示意模型参数助手。只输出 JSON，不要解释。字段必须是受控参数：shape(straight|L), topThicknessMm, desktopDepthMm, leg(metal|wood|panel|plinth|caster|hidden), legInsetMm, screen(none|front|side|L), screenHeightMm, drawers(none|single|double|pedestal), pedestalWidthMm, modestyPanel(true|false), wingWidthMm, wingDepthMm, wingSide(left|right)。商品：${job.productName || job.productId}，类别 ${job.category}，总体 ${job.widthMm}×${job.depthMm}×${job.heightMm}mm。桌面高度等于总体高度；“延伸位”“桌面悬挑”或桌面伸出柜体都不等于 L 型，只有存在垂直回转台面才能选择 L；L 型主台面 desktopDepthMm 至少 450mm，侧翼使用剩余总进深且至少 180mm，总体进深不足 630mm 时必须选择 straight 并将 wingWidthMm/wingDepthMm 设为 0；屏风高度从桌面向上计算，不得超过总体高度。`
}

function CABINET_PROMPT(job) {
  return `你是 L2 柜类示意模型参数助手。只输出 JSON，不要解释。字段必须是受控参数：front(doors|drawers|open|mixed), columns(1-6), rows(1-8), base(none|plinth|legs), baseHeightMm, panelThicknessMm, handle(true|false)。商品：${job.productName || job.productId}，类别 ${job.category}，总体 ${job.widthMm}×${job.depthMm}×${job.heightMm}mm。front 分别表示开门、抽屉、全开放、左门右开放；columns 是横向格数，rows 是竖向层数；开放格不能生成门板。柜体、板厚、底座和把手不得超出总体尺寸。`
}

function CHAIR_PROMPT(job) {
  return `你是 L2 椅类示意模型参数助手。只输出 JSON，不要解释。先根据商品图选择 chairStyle(task|lounge|nordic|round-arm|cantilever|side-chair)，再填该形态的结构参数：seatShape(rect|round|saddle|tapered), seatHeightMm, seatDepthMm, seatThicknessMm, seatCornerMm, seatCushion(none|thin|thick), backStyle(panel|slat|ring|open|split), backTopStyle(flat|arch|curved), backHeightMm, backThicknessMm, backAngleDeg, backCurveMm, backSlatCount(1-8), armrest(true|false), armStyle(none|integrated|separate|ring|curved), armWidthMm, armHeightMm, armCurveMm, armConnection(seat|back|leg), leg(four|five-star|panel), legStyle(straight|tapered|splayed|cantilever|five-star|panel), legRadiusMm, legTaperRatio(0.3-1), legSplayDeg, legCurveMm, stretcherStyle(none|side|cross|ring), caster(true|false), frameMaterial(wood|metal|mixed), seatMaterial(wood|fabric|leather), backMaterial(wood|fabric|leather|open)。商品：${job.productName || job.productId}，类别 ${job.category}，总体 ${job.widthMm}×${job.depthMm}×${job.heightMm}mm。task 是气杆五星脚转椅；lounge 是四脚细腿软包扶手椅；nordic 是细框薄座垫/薄靠背；round-arm 必须有连续弯木扶手与靠背圈，不得用整板软包靠背替代；cantilever 必须有连续弓形金属脚；side-chair 为无扶手四脚椅。凹面朝向人体，凸面朝向椅后；负 backAngleDeg 为后仰。armHeightMm 是座面到扶手的垂直高度，不是离地高度，通常 180–260mm，不得把扶手顶到靠背顶；无法匹配这些形态时返回 {"unsupported":"原因"}，不得强行使用 lounge。`
}

function TABLE_PROMPT(job, family) {
  return `你是 L2 会议/洽谈桌或茶几示意模型参数助手。只输出 JSON，不要解释。字段必须是受控参数：shape(rect|round|oval|boat), topThicknessMm, support(four|panel|pedestal), legInsetMm。商品：${job.productName || job.productId}，类别 ${family}，总体 ${job.widthMm}×${job.depthMm}×${job.heightMm}mm。rect 为矩形，round 为圆形，oval 为椭圆，boat 为船形/两端收窄；four 为四脚，panel 为板式桌脚，pedestal 为中柱或底座。桌面高度等于总体高度，支撑与台面厚度不得超出总体尺寸。`
}

function COUNTER_PROMPT(job) {
  return `你是 L2 前台/吧台示意模型参数助手。只输出 JSON，不要解释。字段必须是受控参数：shape(straight|L), topThicknessMm, fasciaHeightMm, kickHeightMm, wingWidthMm, wingSide(left|right)。商品：${job.productName || job.productId}，类别 ${job.category}，总体 ${job.widthMm}×${job.depthMm}×${job.heightMm}mm。直线或 L 形台体，台面、前立面和踢脚分离；只有存在回转台面才使用 L，L 形进深至少 900mm。不得超出总体尺寸。`
}

async function requestLlm(job, prompt) {
  const imagePath = job.imagePath ? path.resolve(root, job.imagePath) : ''
  let imageUrl
  if (job.hasCleanProductImage && imagePath && existsSync(imagePath)) {
    const ext = path.extname(imagePath).toLowerCase()
    const mime = ext === '.png' ? 'image/png' : 'image/jpeg'
    imageUrl = `data:${mime};base64,${await readFile(imagePath, 'base64')}`
  }
  const content = imageUrl ? [{ type: 'image_url', image_url: { url: imageUrl } }, { type: 'text', text: prompt }] : prompt
  const res = await fetch(CHAT_COMPLETIONS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${LLM_KEY}` },
    body: JSON.stringify({ model: imageUrl ? LLM_VISION_MODEL : LLM_CODER_MODEL, temperature: 0.1, max_tokens: 1024, messages: [
      { role: 'system', content: '只输出可解析 JSON。' },
      { role: 'user', content },
    ] }),
  })
  if (!res.ok) throw new Error(`L2 LLM HTTP ${res.status}`)
  const data = await res.json()
  const text = data.choices?.[0]?.message?.content || ''
  const match = text.match(/\{[\s\S]*\}/)
  if (!match) throw new Error('L2 LLM 未返回 JSON')
  return { raw: JSON.parse(match[0]), source: imageUrl ? 'vision-llm' : 'coder-llm' }
}

async function llmParams(job) {
  if (!USE_REAL_LLM) return { raw: job.llmParams || {}, source: 'rule' }
  return requestLlm(job, job.category === 'desk' ? DESK_PROMPT(job) : job.category === 'cabinet' ? CABINET_PROMPT(job) : job.category === 'chair' ? CHAIR_PROMPT(job) : job.category === 'counter' ? COUNTER_PROMPT(job) : ['conference-table', 'coffee-table'].includes(job.category) ? TABLE_PROMPT(job, job.category) : SOFA_PROMPT(job))
}

async function classifyCategory(job) {
  if (!USE_REAL_LLM) throw new Error('商品主档无法确定品类，且未配置视觉模型进行分类')
  const prompt = `根据商品图片和资料判断应使用哪个 L2 生成器，只输出 {"category":"desk"}、{"category":"sofa"}、{"category":"cabinet"}、{"category":"chair"}、{"category":"conference-table"}、{"category":"coffee-table"}、{"category":"counter"} 或 {"category":"unsupported"}。desk 包括职员桌、主管桌、直桌和 L 型办公桌；cabinet 包括文件柜、矮柜、高柜、活动柜、玄关柜和储物柜；chair 包括办公椅、会议椅、访客椅、休闲椅、培训椅、吧椅和吧凳；conference-table 包括会议桌、洽谈桌和培训桌；coffee-table 包括茶几和边几；counter 包括前台、接待台和吧台。其他品类均为 unsupported。不要根据颜色词猜测。商品名称：${job.productName || job.productId}；主档资料：${job.categoryEvidence || '无'}。`
  const { raw } = await requestLlm(job, prompt)
  if (['desk', 'sofa', 'cabinet', 'chair', 'conference-table', 'coffee-table', 'counter'].includes(raw.category)) return raw.category
  throw new Error(`L2 暂不支持该商品品类：${job.productName || job.productId}`)
}

export async function ensureProductModel(job) {
  if (!job.category) job.category = await classifyCategory(job)
  const inputProblem = l2InputProblem(job)
  if (inputProblem) throw new Error(inputProblem)
  const overall = jobOverall(job)
  const { raw, source } = await llmParams(job)
  if (raw?.unsupported) return { productId: job.productId, variantId: job.variantId || 'base', status: 'rejected', problem: String(raw.unsupported) }
  const normalized = job.category === 'desk' ? normalizeL2DeskParams(raw, overall) : job.category === 'cabinet' ? normalizeL2CabinetParams(raw, overall) : job.category === 'chair' ? normalizeL2ChairParams(raw, overall) : job.category === 'counter' ? normalizeL2CounterParams(raw, overall) : ['conference-table', 'coffee-table'].includes(job.category) ? normalizeL2TableParams(raw, job.category, overall) : normalizeL2SofaParams(raw, overall)
  const requiredParts = job.category === 'desk' ? ['desktop', 'legs']
    : job.category === 'cabinet' ? ['cabinetBody', 'cabinetBase', ...(normalized.params.front === 'open' ? [] : ['cabinetFront'])]
    : job.category === 'chair' ? ['seat', 'back', 'leg']
    : ['conference-table', 'coffee-table'].includes(job.category) ? ['desktop', 'leg']
    : job.category === 'counter' ? ['counterBody', 'counterTop', 'counterFascia']
    : ['seat', 'back', 'support']
  const frameKey = l2FrameKey(normalized.params)
  const assetKey = l2AssetKey(overall, frameKey, overall.materialKey)
  const outDir = path.join(assetsRoot, assetKey)
  await mkdir(outDir, { recursive: true })
  const payloadPath = path.join(outDir, 'payload.json')
  const generatedAt = new Date().toISOString()
  await writeFile(payloadPath, JSON.stringify({ overall, params: normalized.params, source, schemaVersion: L2_SCHEMA_VERSION, generatedAt }, null, 1), 'utf8')

  const baseManifest = {
    productId: job.productId,
    variantId: job.variantId || 'base',
    schemaVersion: L2_SCHEMA_VERSION,
    generatorVersion: 8,
    frameKey,
    materialKey: overall.materialKey || 'neutral',
    key: assetKey,
    url: `/api/v1/office/l2-assets/${job.productId}/file/model`,
    previews: {
      top: `/api/v1/office/l2-assets/${job.productId}/file/top`,
      front: `/api/v1/office/l2-assets/${job.productId}/file/front`,
      side: `/api/v1/office/l2-assets/${job.productId}/file/side`,
      perspective: `/api/v1/office/l2-assets/${job.productId}/file/3q`,
    },
    params: normalized.params,
    ...(normalized.corrections?.length ? { paramCorrections: normalized.corrections } : {}),
    paramSource: source,
    generatedAt,
  }
  if (normalized.problems.length) {
    const rejected = { ...baseManifest, status: 'rejected', problem: normalized.problems.join('；') }
    await writeFile(path.join(outDir, 'asset.json'), JSON.stringify(rejected, null, 1), 'utf8')
    return rejected
  }

  await execFileAsync(BLENDER_PATH, ['--background', '--python-exit-code', '1', '--python', l2Worker, '--', payloadPath, outDir, assetKey], {
    timeout: Number(process.env.L2_BLENDER_TIMEOUT_MS || 180000),
    maxBuffer: 8 * 1024 * 1024,
  })
  const qc = JSON.parse(await readFile(path.join(outDir, `${assetKey}_qc.json`), 'utf8'))
  const draftAsset = {
    key: assetKey,
    url: baseManifest.url,
    unit: 'mm',
    nativeSizeMm: qc.measuredSizeMm,
    anchor: 'floor-center',
    frameKey,
    materialKey: overall.materialKey,
    status: 'draft',
  }
  try {
    const pipelineAsset = approveL2PipelineAsset(draftAsset, qc, requiredParts)
    const manifest = { ...baseManifest, ...pipelineAsset, status: 'pipeline_valid', visualReviewStatus: 'unreviewed', qc }
    await writeFile(path.join(outDir, 'asset.json'), JSON.stringify(manifest, null, 1), 'utf8')
    return manifest
  } catch (failure) {
    const rejected = { ...baseManifest, status: 'rejected', problem: failure instanceof Error ? failure.message : String(failure), qc }
    await writeFile(path.join(outDir, 'asset.json'), JSON.stringify(rejected, null, 1), 'utf8')
    return rejected
  }
}

async function approveVisualAsset(assetKey, reviewer) {
  if (!/^[A-Za-z0-9_-]+$/.test(assetKey || '')) throw new Error('L2 资产键不合法')
  const outDir = path.join(assetsRoot, assetKey)
  const assetPath = path.join(outDir, 'asset.json')
  if (!existsSync(assetPath)) throw new Error('找不到待审核 L2 资产')
  const asset = JSON.parse(await readFile(assetPath, 'utf8'))
  const approved = approveL2VisualAsset(asset, reviewer || 'manual')
  await writeFile(assetPath, JSON.stringify(approved, null, 1), 'utf8')
  return approved
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2)
  if (args[0] === '--approve-visual') {
    assert.ok(args[1], '用法: node l2-asset-worker.mjs --approve-visual <资产键> [审核人]')
    const result = await approveVisualAsset(args[1], args[2])
    console.log(JSON.stringify(result, null, 1))
  } else {
    let job
    if (args[0] === '--product') {
      assert.ok(args[1], '用法: node l2-asset-worker.mjs --product <商品ID> [category]')
      const { resolveProductJob } = await import(new URL('./l2-product-source.mjs', import.meta.url))
      job = await resolveProductJob(args[1], { category: args[2] })
      console.log(`L2 商品解析：${job.productName} / ${job.category || 'auto'} / ${job.widthMm}×${job.depthMm}×${job.heightMm}mm / image=${job.imagePath || 'none'}`)
    } else {
      assert.ok(args[0], '用法: node l2-asset-worker.mjs job.json | --product <商品ID>')
      job = JSON.parse(await readFile(path.resolve(args[0]), 'utf8'))
    }
    const result = await ensureProductModel(job)
    console.log(JSON.stringify(result, null, 1))
    if (!['pipeline_valid', 'approved'].includes(result.status)) process.exitCode = 2
  }
}

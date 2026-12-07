import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'

async function moduleUrl(path, dependencies = {}) {
  let source = stripTypeScriptTypes(await readFile(new URL(path, import.meta.url), 'utf8'))
  for (const [alias, url] of Object.entries(dependencies)) source = source.replaceAll(`'${alias}'`, `'${url}'`)
  return 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
}
const l2 = await import(await moduleUrl('../app/utils/furniture3d/l2ProductModel.ts'))
const { l2InputProblem, normalizeL2SofaParams, l2FrameKey, l2AssetKey, l2QcProblem, approveL2PipelineAsset, approveL2VisualAsset } = l2
const { normalizeL2DeskParams } = await import(await moduleUrl('../app/utils/furniture3d/l2DeskParams.ts'))
const { normalizeL2CabinetParams } = await import(await moduleUrl('../app/utils/furniture3d/l2CabinetParams.ts'))
const { normalizeL2ChairParams } = await import(await moduleUrl('../app/utils/furniture3d/l2ChairParams.ts'))
const { normalizeL2TableParams } = await import(await moduleUrl('../app/utils/furniture3d/l2TableParams.ts'))
const { normalizeL2CounterParams } = await import(await moduleUrl('../app/utils/furniture3d/l2CounterParams.ts'))
const { categoryOf } = await import('../scripts/l2/l2-product-source.mjs')

assert.equal(categoryOf({ name: '0 (蓝宝石)', categoryPath: ['办公家具', '职员桌'] }), 'desk')
assert.equal(categoryOf({ name: '0 (蓝宝石)', kind: 'desk' }), 'desk')
assert.equal(categoryOf({ name: '特殊型号', desc: '三人沙发' }), 'sofa')
assert.equal(categoryOf({ name: '0', categoryPath: ['会议桌'] }), 'conference-table')
assert.equal(categoryOf({ name: '特殊型号', categoryPath: ['家具', '柜类'] }), 'cabinet')
assert.equal(categoryOf({ name: '0 (蓝宝石)', kind: 'cabinet' }), 'cabinet')
assert.equal(categoryOf({ name: '办公转椅', kind: 'chair' }), 'chair')
assert.equal(categoryOf({ name: '会议椅', categoryPath: ['办公家具', '座椅'] }), 'chair')
assert.equal(categoryOf({ name: '吧凳', categoryPath: ['办公家具', '吧椅'] }), 'chair')
assert.equal(categoryOf({ name: '八席矩形会议桌', categoryPath: ['办公家具', '会议桌'] }), 'conference-table')
assert.equal(categoryOf({ name: '洽谈桌', categoryPath: ['办公家具', '洽谈'] }), 'conference-table')
assert.equal(categoryOf({ name: '圆形茶几', categoryPath: ['办公家具', '茶几'] }), 'coffee-table')
assert.equal(categoryOf({ name: '座间边几', categoryPath: ['办公家具', '边几'] }), 'coffee-table')
assert.equal(categoryOf({ name: '直线前台', categoryPath: ['办公家具', '前台'] }), 'counter')
assert.equal(categoryOf({ name: '吧台', categoryPath: ['办公家具', '吧台'] }), 'counter')

// 输入门槛：无干净单品图/缺尺寸不进入 L2 自动生成
assert.match(l2InputProblem({ productId: 'P1', category: 'sofa', widthMm: 2000, depthMm: 900, heightMm: 800, hasCleanProductImage: false }), /干净图/)
assert.match(l2InputProblem({ productId: 'P1', category: 'sofa', widthMm: 0, depthMm: 900, heightMm: 800, hasCleanProductImage: true }), /w\/d\/h/)
assert.equal(l2InputProblem({ productId: 'P1', category: 'sofa', widthMm: 2000, depthMm: 900, heightMm: 800, hasCleanProductImage: true }), null)

// 参数归一化：越界 LLM 参数被 clamp 到总体尺寸与类别硬边界
const overall = { widthMm: 2000, depthMm: 900, heightMm: 820, materialKey: 'fabric-blue' }
const normalized = normalizeL2SofaParams({
  seatHeightMm: 9999, seatDepthMm: 1200, backHeightMm: 9999, backThicknessMm: 999,
  armrest: 'wide', armWidthMm: 999, leg: 'metal', sections: 99, chaiseDirection: null, curve: 'arc',
}, overall)
assert.equal(normalized.problems.length, 0)
assert.ok(normalized.params.seatHeightMm <= 560)
assert.ok(normalized.params.seatDepthMm <= 900)
assert.ok(normalized.params.backHeightMm <= 820 - normalized.params.seatHeightMm)
assert.ok(normalized.params.armWidthMm <= 480)
assert.equal(normalized.params.sections, 8)
assert.equal(normalized.params.materialKey, 'fabric-blue')
assert.match(normalizeL2SofaParams({ chaiseDirection: 'left' }, overall).problems.join('；'), /贵妃沙发尚未实现/)
assert.match(normalizeL2SofaParams({ curve: 'L-shape' }, overall).problems.join('；'), /L 型沙发尚未实现/)

// 几何/材质拆分：换材质不改变 frameKey，结构参数变化才改变
const frameA = l2FrameKey(normalized.params)
const frameSame = l2FrameKey({ ...normalized.params, materialKey: 'fabric-red' })
assert.equal(frameA, frameSame, '材质变体不得生成新 frameKey')
assert.notEqual(l2FrameKey({ ...normalized.params, sections: 4 }), frameA, '几何分块变化才改变结构款')
assert.notEqual(l2AssetKey({ productId: 'P1' }, frameA, 'fabric-blue'), l2AssetKey({ productId: 'P1' }, frameA, 'fabric-red'), '材质变体不能共用资产缓存键')

// QC 状态门：低轮廓/缺部件/非流形/超面数都不得 approved
const goodQc = { silhouetteIouTop: 0.86, silhouetteIouFront: 0.82, silhouetteIouSide: 0.78, footprintErrorMm: 8, bboxErrorRatio: 0.01, partsPresent: { seat: true, back: true, support: true }, manifold: true, triangles: 12000 }
assert.equal(l2QcProblem(goodQc), null)
assert.match(l2QcProblem({ ...goodQc, silhouetteIouSide: 0.6 }), /轮廓 IoU/)
assert.match(l2QcProblem({ ...goodQc, partsPresent: { seat: true, back: false, support: true } }), /必备部件 back/)
assert.match(l2QcProblem({ ...goodQc, manifold: false }), /非流形/)
assert.match(l2QcProblem({ ...goodQc, triangles: 90000 }), /面数/)

const asset = { key: 'p1-l2', url: '/models/p1.glb', unit: 'mm', nativeSizeMm: { widthMm: 2100, depthMm: 920, heightMm: 830 }, anchor: 'floor-center', frameKey: frameA, materialKey: 'fabric-blue' }
const pipelineAsset = approveL2PipelineAsset(asset, goodQc)
assert.equal(pipelineAsset.status, 'pipeline_valid')
assert.equal(pipelineAsset.visualReviewStatus, 'unreviewed')
assert.ok(pipelineAsset.qc.silhouetteIou >= 0.78)
const approved = approveL2VisualAsset(pipelineAsset, 'reviewer-a')
assert.equal(approved.status, 'approved')
assert.equal(approved.visualReviewStatus, 'approved')
assert.equal(approved.visualReviewedBy, 'reviewer-a')
assert.throws(() => approveL2VisualAsset(asset, 'reviewer-a'), /管线质检通过/)
assert.throws(() => approveL2PipelineAsset(asset, { ...goodQc, silhouetteIouTop: 0.5 }), /轮廓 IoU/)

// 桌类参数：越界尺寸/枚举被 clamp，L 型侧翼不越界，结构变化才换 frameKey
const desk = normalizeL2DeskParams({
  shape: 'L', topThicknessMm: 999, leg: 'gold', legInsetMm: 999, screen: 'L', screenHeightMm: 9999,
  drawers: 'pedestal', pedestalWidthMm: 9999, wingWidthMm: 9999, wingDepthMm: 9999, wingSide: 'left', modestyPanel: true,
}, { widthMm: 1600, depthMm: 1400, heightMm: 750, materialKey: 'oak-natural' })
assert.equal(desk.problems.length, 0)
assert.equal(desk.params.family, 'desk')
assert.equal(desk.params.leg, 'metal')
assert.equal(desk.params.wingSide, 'left')
assert.ok(desk.params.topThicknessMm <= 80)
assert.ok(desk.params.screenHeightMm <= 600)
assert.ok(desk.params.pedestalWidthMm <= 600)
assert.ok(desk.params.wingWidthMm <= 1440)
assert.ok(desk.params.desktopDepthMm >= 450)
assert.equal(desk.params.desktopDepthMm + desk.params.wingDepthMm, 1400)
const shallowDesk = normalizeL2DeskParams({ shape: 'L', desktopDepthMm: 420, wingWidthMm: 800, wingDepthMm: 180 }, { widthMm: 1200, depthMm: 600, heightMm: 750 })
assert.equal(shallowDesk.problems.length, 0, '延伸位误报为 L 型时不应整单拒绝')
assert.equal(shallowDesk.params.shape, 'straight')
assert.equal(shallowDesk.params.desktopDepthMm, 600)
assert.equal(shallowDesk.params.wingWidthMm, 0)
assert.equal(shallowDesk.params.wingDepthMm, 0)
assert.match(shallowDesk.corrections.join('；'), /已按直桌处理/)
assert.match(normalizeL2DeskParams({}, { widthMm: 1200, depthMm: 600, heightMm: 2000 }).problems.join('；'), /总高/)
assert.notEqual(l2FrameKey({ ...desk.params, shape: 'straight' }), l2FrameKey(desk.params), 'L 型与直桌必须是不同结构款')

// 柜类：门/抽屉/开放格/混合结构共用参数，部件与底座限制在总尺寸内
const cabinet = normalizeL2CabinetParams({ front: 'doors', columns: 99, rows: 4, base: 'plinth', baseHeightMm: 999, panelThicknessMm: 999 }, { widthMm: 1200, depthMm: 450, heightMm: 900 })
assert.equal(cabinet.problems.length, 0)
assert.equal(cabinet.params.family, 'cabinet')
assert.equal(cabinet.params.columns, 6)
assert.equal(cabinet.params.baseHeightMm, 220)
assert.ok(cabinet.params.panelThicknessMm <= 40)
assert.equal(normalizeL2CabinetParams({ front: 'open' }, { widthMm: 1200, depthMm: 450, heightMm: 900 }).params.handle, false)
assert.equal(normalizeL2CabinetParams({ front: 'mixed', columns: 2 }, { widthMm: 1200, depthMm: 450, heightMm: 900 }).params.handle, true)
assert.match(normalizeL2CabinetParams({}, { widthMm: 120, depthMm: 450, heightMm: 900 }).problems.join('；'), /宽度/)
assert.notEqual(l2FrameKey({ ...cabinet.params, front: 'open' }), l2FrameKey(cabinet.params), '柜类前脸变化必须产生新结构键')

// 椅类：座高、座深、靠背与扶手/支撑受控，结构变化产生新结构键
const chair = normalizeL2ChairParams({ seatHeightMm: 9999, seatDepthMm: 9999, backHeightMm: 9999, backThicknessMm: 999, armrest: true, armWidthMm: 999, leg: 'five-star' }, { widthMm: 650, depthMm: 650, heightMm: 1000 })
assert.equal(chair.problems.length, 0)
assert.equal(chair.params.family, 'chair')
assert.ok(chair.params.seatHeightMm <= 620)
assert.ok(chair.params.seatDepthMm <= 650)
assert.ok(chair.params.seatHeightMm + chair.params.backHeightMm <= 1000)
assert.ok(chair.params.armWidthMm <= 130)
assert.equal(normalizeL2ChairParams({ armrest: false }, { widthMm: 650, depthMm: 650, heightMm: 1000 }).params.armWidthMm, 0)
assert.match(normalizeL2ChairParams({}, { widthMm: 100, depthMm: 650, heightMm: 1000 }).problems.join('；'), /尺寸过小/)
assert.notEqual(l2FrameKey({ ...chair.params, leg: 'four' }), l2FrameKey(chair.params), '椅类支撑变化必须产生新结构键')
const lounge = normalizeL2ChairParams({ frameStyle: 'lounge', leg: 'four', armStyle: 'integrated', backAngleDeg: -99, backCurveMm: 999, seatThicknessMm: 75, seatCornerMm: 70, legRadiusMm: 18 }, { widthMm: 850, depthMm: 850, heightMm: 900 })
assert.equal(lounge.problems.length, 0)
assert.equal(lounge.params.frameStyle, 'lounge')
assert.equal(lounge.params.armStyle, 'integrated')
assert.equal(lounge.params.backAngleDeg, -18)
assert.ok(lounge.params.backCurveMm <= 120)
assert.equal(lounge.params.legRadiusMm, 18)
assert.notEqual(l2FrameKey(lounge.params), l2FrameKey({ ...lounge.params, frameStyle: 'task' }), '休闲四脚椅与办公转椅不能共用结构键')
assert.equal(normalizeL2ChairParams({ frameStyle: 'lounge', armrest: false }, { widthMm: 850, depthMm: 850, heightMm: 900 }).params.armStyle, 'none')
const chairStyles = {
  nordic: ['splayed', 'integrated', 'wood'],
  'round-arm': ['straight', 'ring', 'open'],
  cantilever: ['cantilever', 'curved', 'metal'],
  'side-chair': ['tapered', 'none', 'wood'],
}
for (const [chairStyle, [legStyle, armStyle, material]] of Object.entries(chairStyles)) {
  const normalized = normalizeL2ChairParams({ chairStyle, backStyle: chairStyle === 'round-arm' ? 'ring' : 'panel', backMaterial: material === 'open' ? 'open' : 'wood' }, { widthMm: 580, depthMm: 600, heightMm: 850 })
  assert.equal(normalized.problems.length, 0)
  assert.equal(normalized.params.chairStyle, chairStyle)
  assert.equal(normalized.params.legStyle, legStyle)
  assert.equal(normalized.params.armStyle, armStyle)
  if (chairStyle === 'round-arm') assert.equal(normalized.params.backMaterial, 'open')
  if (chairStyle === 'side-chair') assert.equal(normalized.params.armrest, false)
  assert.notEqual(l2FrameKey(normalized.params), l2FrameKey(lounge.params), `${chairStyle} 不得复用通用 lounge 结构键`)
}
const roundSeat = normalizeL2ChairParams({ chairStyle: 'side-chair', seatShape: 'round', backStyle: 'slat', backSlatCount: 5 }, { widthMm: 500, depthMm: 540, heightMm: 800 })
assert.equal(roundSeat.params.seatShape, 'round')
assert.equal(roundSeat.params.backSlatCount, 5)
const highArm = normalizeL2ChairParams({ chairStyle: 'round-arm', seatHeightMm: 440, backHeightMm: 460, armHeightMm: 400 }, { widthMm: 520, depthMm: 440, heightMm: 900 })
assert.equal(highArm.params.armHeightMm, 299, '扶手高度是座面以上高度，不能超过靠背高度的 65%')
assert.ok(highArm.params.seatHeightMm + highArm.params.armHeightMm < highArm.params.seatHeightMm + highArm.params.backHeightMm)

// 会议/茶几：桌形与支撑分离；前台：台面、前立面和踢脚分离，L 形翼宽受控
const conference = normalizeL2TableParams({ shape: 'boat', topThicknessMm: 999, support: 'panel', legInsetMm: 999 }, 'conference-table', { widthMm: 2600, depthMm: 1200, heightMm: 750 })
assert.equal(conference.problems.length, 0)
assert.equal(conference.params.family, 'conference-table')
assert.ok(conference.params.topThicknessMm <= 80)
assert.ok(conference.params.legInsetMm <= 240)
assert.equal(normalizeL2TableParams({}, 'coffee-table', { widthMm: 700, depthMm: 700, heightMm: 450 }).params.support, 'pedestal')
assert.match(normalizeL2TableParams({}, 'conference-table', { widthMm: 2600, depthMm: 1200, heightMm: 2000 }).problems.join('；'), /总高/)
const counter = normalizeL2CounterParams({ shape: 'L', topThicknessMm: 999, fasciaHeightMm: 999, kickHeightMm: 999, wingWidthMm: 9999, wingSide: 'right' }, { widthMm: 2200, depthMm: 1500, heightMm: 1100 })
assert.equal(counter.problems.length, 0)
assert.equal(counter.params.family, 'counter')
assert.ok(counter.params.topThicknessMm <= 140)
assert.ok(counter.params.fasciaHeightMm <= 500)
assert.ok(counter.params.kickHeightMm <= 250)
assert.ok(counter.params.wingWidthMm <= 1000)
assert.match(normalizeL2CounterParams({ shape: 'L' }, { widthMm: 2200, depthMm: 700, heightMm: 1100 }).problems.join('；'), /进深不足/)

console.log('PASS: L2 输入门槛、桌/沙发/柜/椅/会议/茶几/前台参数边界、结构键、管线质检与人工视觉批准门')

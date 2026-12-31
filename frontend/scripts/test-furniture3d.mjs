import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'

// 家具 3D 模型注册层与选中/拖拽纯判定测试：与 UI 无关，直接加载真实 TS 模块。
async function moduleUrl(path, dependencies = {}) {
  let source = stripTypeScriptTypes(await readFile(new URL(path, import.meta.url), 'utf8'))
  for (const [alias, url] of Object.entries(dependencies)) source = source.replaceAll(`'${alias}'`, `'${url}'`)
  return 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
}

const registry = await import(await moduleUrl('../app/utils/furniture3d/modelRegistry.ts'))
const selection = await import(await moduleUrl('../app/utils/furniture3d/selection.ts'))
const { furnitureKeyboardDelta, cameraKeyboardDelta } = await import(await moduleUrl('../app/utils/furniture3d/keyboard.ts'))
const { cameraViewStorageKey, parseCameraViewSnapshot, serializeCameraViewSnapshot, cameraViewSnapshotKey } = await import(await moduleUrl('../app/utils/furniture3d/cameraView.ts'))
const { cameraViewImageMatches, cameraViewImageStorageId } = await import(await moduleUrl('../app/utils/furniture3d/cameraViewImageStorage.ts'))
const threeUrl = new URL('../node_modules/three/build/three.module.js', import.meta.url).href
const roundedBoxUrl = new URL('../node_modules/three/examples/jsm/geometries/RoundedBoxGeometry.js', import.meta.url).href
const procedural = await import(await moduleUrl('../app/utils/furniture3d/procedural.ts', {
  'three/addons/geometries/RoundedBoxGeometry.js': roundedBoxUrl, three: threeUrl,
  '../yDeskGeometry': await moduleUrl('../app/utils/yDeskGeometry.ts'),
  '../lPairDeskGeometry': await moduleUrl('../app/utils/lPairDeskGeometry.ts'),
  '../manualFurniture': await moduleUrl('../app/utils/manualFurniture.ts', {
    '~/utils/manualLayoutGeometry': await moduleUrl('../app/utils/manualLayoutGeometry.ts'),
    './meetingFurnitureCatalog': await moduleUrl('../app/utils/meetingFurnitureCatalog.ts'),
  }),
}))
const THREE = await import(threeUrl)
const { visibleInstanceBoxes } = await import(await moduleUrl('../app/utils/furniture3d/captureInstanceProjection.ts', { three: threeUrl }))
const mask = new Uint8Array(4 * 4 * 4)
mask[0] = mask[4] = 1
mask[60] = 2
assert.deepEqual(visibleInstanceBoxes(mask, 4, 4, ['desk', 'chair', 'hidden']), [
  { furnitureId: 'desk', visibility: 'VISIBLE', bbox1000: [0, 750, 500, 1000] },
  { furnitureId: 'chair', visibility: 'VISIBLE', bbox1000: [750, 0, 1000, 250] },
  { furnitureId: 'hidden', visibility: 'NOT_VISIBLE' },
])
const { buildWindowModel } = await import(await moduleUrl('../app/utils/furniture3d/windowModel.ts', { three: threeUrl }))
const { buildDoorModel } = await import(await moduleUrl('../app/utils/furniture3d/doorModel.ts', { three: threeUrl }))
const polygonUrl = new URL('../node_modules/polygon-clipping/dist/polygon-clipping.esm.js', import.meta.url).href
const { buildWallGeometry } = await import(await moduleUrl('../app/utils/furniture3d/wallGeometry.ts', { three: threeUrl, 'polygon-clipping': polygonUrl }))

const { registerProductModel, registerCategoryModel, clearFurnitureModelRegistry, resolveFurnitureModel, computeModelScale } = registry
const { shouldStartDrag, reconcileSelection, FURNITURE_DRAG_THRESHOLD_PX } = selection
const { buildProceduralFurniture, setGroupEmissive } = procedural

// ---- 点击/拖动阈值与选中 reconciliation ----
assert.equal(shouldStartDrag(100, 100, 100 + FURNITURE_DRAG_THRESHOLD_PX, 100), false, '阈值内是点击')
assert.equal(shouldStartDrag(100, 100, 100 + FURNITURE_DRAG_THRESHOLD_PX + 1, 100), true, '超过阈值才拖动')
assert.equal(shouldStartDrag(0, 0, 5, 5), true, '斜向位移按欧氏距离（7.07 > 6）')
assert.equal(shouldStartDrag(0, 0, 4, 4), false, '斜向 5.66 仍在阈值内')
assert.equal(reconcileSelection('A', ['A', 'B']), 'A', '家具仍在则保持选中')
assert.equal(reconcileSelection('A', ['B']), '', '家具删除后清空选中')
assert.equal(reconcileSelection('A', []), '', '切换空间清空选中')

// WASD 遵循相机地面方向；旋转视角后重新映射，默认/快移/微调都使用毫米。
assert.deepEqual(furnitureKeyboardDelta({ key: 'd' }, { x: 4, y: 3 }), { dx: 8, dy: 6 })
assert.deepEqual(furnitureKeyboardDelta({ key: 'w' }, { x: 4, y: 3 }), { dx: -6, dy: 8 })
assert.deepEqual(furnitureKeyboardDelta({ key: 's', shiftKey: true }, { x: 4, y: 3 }), { dx: 60, dy: -80 })
assert.deepEqual(furnitureKeyboardDelta({ key: 'a', altKey: true }, { x: 4, y: 3 }), { dx: -0.8, dy: -0.6 })
assert.deepEqual(furnitureKeyboardDelta({ key: 'D' }, { x: 0, y: 1 }), { dx: 0, dy: 10 }, '相机旋转 90°，屏幕向右对应另一设计轴')
assert.equal(furnitureKeyboardDelta({ key: 'd', ctrlKey: true }, { x: 1, y: 0 }), null)
assert.equal(furnitureKeyboardDelta({ key: 'a', metaKey: true }, { x: 1, y: 0 }), null)
assert.equal(furnitureKeyboardDelta({ key: 'ArrowRight' }, { x: 1, y: 0 }), null, '方向键不再移动家具')
assert.equal(furnitureKeyboardDelta({ key: 'x' }, { x: 1, y: 0 }), null)
assert.equal(furnitureKeyboardDelta({ key: 'd' }, { x: 0, y: 0 }), null)
assert.equal(furnitureKeyboardDelta({ key: 'd' }, { x: NaN, y: 0 }), null)

// 视角导航沿用同一地面方向；相机步长独立于家具微调，且不响应 Ctrl/Command。
assert.deepEqual(cameraKeyboardDelta({ key: 'd' }, { x: 4, y: 3 }), { dx: 80, dy: 60 })
assert.deepEqual(cameraKeyboardDelta({ key: 'a' }, { x: 1, y: 0 }), { dx: -100, dy: 0 })
assert.deepEqual(cameraKeyboardDelta({ key: 'w' }, { x: 1, y: 0 }), { dx: 0, dy: 100 })
assert.deepEqual(cameraKeyboardDelta({ key: 's' }, { x: 1, y: 0 }), { dx: 0, dy: -100 })
assert.deepEqual(cameraKeyboardDelta({ key: 'W', shiftKey: true }, { x: 4, y: 3 }), { dx: -300, dy: 400 }, 'Shift/W 大写键帽同样生效')
assert.deepEqual(cameraKeyboardDelta({ key: 'a', altKey: true }, { x: 4, y: 3 }), { dx: -8, dy: -6 })
assert.deepEqual(cameraKeyboardDelta({ key: 'd' }, { x: 0, y: 1 }), { dx: 0, dy: 100 }, '视角旋转 90° 后仍按画面向右平移')
assert.equal(cameraKeyboardDelta({ key: 'd', ctrlKey: true }, { x: 1, y: 0 }), null)
assert.equal(cameraKeyboardDelta({ key: 'a', metaKey: true }, { x: 1, y: 0 }), null)
assert.equal(cameraKeyboardDelta({ key: 'ArrowRight' }, { x: 1, y: 0 }), null, '方向键不再平移视角')
assert.equal(cameraKeyboardDelta({ key: 'x' }, { x: 1, y: 0 }), null)
assert.equal(cameraKeyboardDelta({ key: 'd' }, { x: 0, y: 0 }), null)
assert.equal(cameraKeyboardDelta({ key: 'd' }, { x: NaN, y: 0 }), null)

// ---- 模型注册与解析回退链 ----
clearFurnitureModelRegistry()
const productAsset = { key: 'p1-glb', url: '/models/p1.glb', unit: 'mm', nativeSizeMm: { widthMm: 1500, depthMm: 750, heightMm: 760 }, anchor: 'floor-center' }
const deskAsset = { key: 'desk-default', url: '/models/desk.glb', unit: 'm', nativeSizeMm: { widthMm: 1400, depthMm: 700, heightMm: 750 }, anchor: 'floor-center' }

assert.equal(resolveFurnitureModel({ productId: '' }, 'desk'), null, '未注册任何模型时回退白模')
registerCategoryModel('desk', deskAsset)
assert.deepEqual(resolveFurnitureModel({ productId: '' }, 'desk'), { asset: deskAsset, matchedBy: 'category', schematic: true }, '类别示意模型')
registerProductModel('P1', productAsset)
assert.deepEqual(resolveFurnitureModel({ productId: 'P1' }, 'desk'), { asset: productAsset, matchedBy: 'product', schematic: false }, '真实商品模型优先于类别模型')
assert.equal(resolveFurnitureModel({ productId: 'P1' }, undefined)?.matchedBy, 'product', '无类别时仍命中商品模型')
assert.equal(resolveFurnitureModel({ productId: 'OTHER' }, 'chair'), null, '商品未注册且类别未注册时回退白模')
clearFurnitureModelRegistry()
assert.equal(resolveFurnitureModel({ productId: 'P1' }, 'desk'), null, '清空注册表后全部回退白模')

// 资源元数据校验：缺尺寸/单位非法直接拒绝
assert.throws(() => registerCategoryModel('desk', { key: 'bad', url: '/m.glb', unit: 'mm', nativeSizeMm: { widthMm: 0, depthMm: 700, heightMm: 750 }, anchor: 'floor-center' }), /原始尺寸无效/)
assert.throws(() => registerProductModel('P2', { key: 'bad2', url: '', unit: 'mm', nativeSizeMm: { widthMm: 1, depthMm: 1, heightMm: 1 }, anchor: 'floor-center' }), /缺少/)

// ---- 模型缩放：等比嵌入业务占地，不回写业务尺寸 ----
const fit = computeModelScale(productAsset, { widthMm: 1200, depthMm: 600 })
assert.ok(Math.abs(fit.scale - 0.8) < 1e-9, '取宽深较小比例等比缩放')
assert.deepEqual(fit.fittedSizeMm, { widthMm: 1200, depthMm: 600, heightMm: 608 })
const shrink = computeModelScale(productAsset, { widthMm: 3000, depthMm: 900 })
assert.ok(Math.abs(shrink.scale - 1.2) < 1e-9, '深度受限时按深度缩放')
assert.equal(computeModelScale(productAsset, { widthMm: 0, depthMm: 600 }), null, '业务占地无效不缩放')

// ---- 程序化示意模型：占地不超出业务 w×d，朝向与 2D 线稿一致，未知类别回退 ----
const footprintOf = group => {
  group.updateMatrixWorld(true)
  const box3 = new THREE.Box3().setFromObject(group)
  return { w: box3.max.x - box3.min.x, d: box3.max.z - box3.min.z, h: box3.max.y - box3.min.y, minY: box3.min.y, box3 }
}

const desk = buildProceduralFurniture({ kind: 'desk', w: 1200, d: 600, heightMm: 750 })
const df = footprintOf(desk)
assert.ok(df.w <= 1200.01 && df.d <= 600.01, `桌子占地不得超出业务尺寸：${df.w}×${df.d}`)
assert.ok(df.minY >= -0.01, '底面落地')
assert.ok(df.h > 750, '桌面+显示器总高应超过桌面高度')
assert.ok(df.box3.max.z > 600 / 2 - 200, '显示器应在 +z 侧（画布 -y，与 2D 线稿座位侧相对）')
const referenceDesk = buildProceduralFurniture({ kind: 'desk', w: 1200, d: 600, heightMm: 750, showMonitor: false })
assert.ok(footprintOf(referenceDesk).h < 760, '导出参考保留桌体，不把示意显示器当成排版实体')

const screenDesk = buildProceduralFurniture({ kind: 'desk', w: 1200, d: 600, heightMm: 750, screen: true })
const sf = footprintOf(screenDesk)
assert.ok(sf.w <= 1200.01 && sf.d <= 600.01, '屏风卡位占地不得超出业务尺寸')
assert.ok(sf.box3.max.y >= 1100, '屏风应高出桌面')
const referenceScreenDesk = buildProceduralFurniture({ kind: 'desk', w: 1200, d: 600, heightMm: 750, screen: true, showMonitor: false })
assert.ok(footprintOf(referenceScreenDesk).h >= 1100, '导出仍保留家具模块自带的屏风')

const chair = buildProceduralFurniture({ kind: 'chair', w: 650, d: 650, heightMm: 850 })
const cf = footprintOf(chair)
assert.ok(cf.w <= 650.01 && cf.d <= 650.01 && cf.minY >= -0.01, '椅子占地与落地')
assert.ok(cf.box3.min.z < -650 / 2 + 80, '通用椅背在 -z 侧（画布 +y，与 2D 线稿一致）')
const verticalChair = buildProceduralFurniture({ kind: 'chair', w: 650, d: 650, heightMm: 850, mirrorY: true })
assert.equal(verticalChair.children[0].scale.z, -1, '垂直镜像应翻转家具前后方向')
const verticalChairFootprint = footprintOf(verticalChair)
assert.ok(verticalChairFootprint.w <= 650.01 && verticalChairFootprint.d <= 650.01 && verticalChairFootprint.minY >= -0.01, '垂直镜像不改变椅子占地或落地高度')
assert.ok(verticalChairFootprint.box3.max.z > 650 / 2 - 130, '垂直镜像后靠背应翻到 +z 侧，而不是只移动椅位')

const meetingVisitor = footprintOf(buildProceduralFurniture({ kind: 'chair', templateId: 'chair-meeting-visitor', w: 510, d: 540, heightMm: 850 }))
assert.ok(meetingVisitor.box3.max.z > 540 / 2 - 80, 'S01 参考椅背须与线稿同向')
assert.ok(meetingVisitor.box3.min.z > -540 / 2 + 60, 'S01 不保留通用椅背方向')
const midBackChair = buildProceduralFurniture({ kind: 'chair', templateId: 'chair-meeting-mid-back', w: 620, d: 620, heightMm: 850 })
const midBackFootprint = footprintOf(midBackChair)
assert.ok(midBackFootprint.box3.max.z > 620 / 2 - 80, 'S04 靠背在 +z 侧，对应 2D 线稿上方')
assert.ok(midBackFootprint.box3.min.z > -620 / 2 + 90, 'S04 朝向修正没有保留通用椅背')
midBackChair.rotation.y = Math.PI
assert.ok(footprintOf(midBackChair).box3.min.z < -620 / 2 + 80, '识别 DOWN 保存 180° 后，S04 椅背与原图同向')

const lDesk = buildProceduralFurniture({ kind: 'l-desk', w: 1400, d: 1400, heightMm: 750 })
const lf = footprintOf(lDesk)
assert.ok(lf.w <= 1400.01 && lf.d <= 1400.01, 'L 桌占地不超出')
const lMirror = footprintOf(buildProceduralFurniture({ kind: 'l-desk', w: 1400, d: 1400, heightMm: 750, mirrorX: true }))
assert.ok(lMirror.w <= 1400.01 && lMirror.d <= 1400.01, '镜像 L 桌占地不超出')
for (const mirrorX of [false, true]) {
  const referenceL = buildProceduralFurniture({ kind: 'l-desk', w: 1400, d: 1400, heightMm: 750, mirrorX, referenceL: { wing: 550, desktopDepth: 650 } })
  referenceL.updateMatrixWorld(true)
  const x = mirrorX ? 343 : -343
  const hits = new THREE.Raycaster(new THREE.Vector3(x, 1600, -325), new THREE.Vector3(0, -1, 0)).intersectObject(referenceL, true)
  assert.equal(hits.length, 0, '目录 L 桌按 2D 轮廓留出配椅缺口，镜像后也不把椅放进侧翼')
}

for (const [kind, w, d, h] of [['table', 2800, 1200, 750], ['oval-table', 2800, 1200, 750], ['round-table', 1000, 1000, 750], ['sofa', 1600, 850, 720], ['cabinet', 1200, 450, 900], ['counter', 2200, 700, 1050], ['plant', 500, 500, 1300], ['wall', 1800, 100, 1600], ['u-desk', 2000, 1600, 750], ['y-desk', 2312, 2010, 750], ['four-desk', 2400, 1200, 750], ['four-desk', 2800, 1200, 750], ['pair-desk', 1200, 1200, 750]]) {
  const model = buildProceduralFurniture({ kind, w, d, heightMm: h })
  assert.ok(model, `${kind} 应有示意模型`)
  const f = footprintOf(model)
  assert.ok(f.w <= w + 0.01 && f.d <= d + 0.01, `${kind} 占地不得超出业务尺寸：${f.w.toFixed(1)}×${f.d.toFixed(1)} 超 ${w}×${d}`)
  assert.ok(f.minY >= -0.01, `${kind} 底面落地`)
}

// 新增 5 款家具 3D 白模：弧形/环形沙发、双人/单人休息床、异形岛式水吧台
const topHitHeight = (model, x, z) => {
  model.updateMatrixWorld(true)
  const hits = new THREE.Raycaster(new THREE.Vector3(x, 2000, z), new THREE.Vector3(0, -1, 0)).intersectObject(model, true)
  return hits.length ? hits[0].point.y : 0
}
for (const [kind, templateId, w, d, h] of [
  ['sofa', 'sofa-curved', 2400, 1000, 720],
  ['sofa', 'sofa-ring', 2600, 2600, 720],
  ['bed', 'bed-double', 1800, 2000, 950],
  ['bed', 'bed-single', 1200, 2000, 900],
  ['counter', 'counter-island-bar', 3200, 1000, 1050],
]) {
  const model = buildProceduralFurniture({ kind, templateId, w, d, heightMm: h })
  assert.ok(model, `${templateId} 应有 3D 白模`)
  const f = footprintOf(model)
  assert.ok(f.w <= w + 0.01 && f.d <= d + 0.01, `${templateId} 占地不得超出业务尺寸：${f.w.toFixed(1)}×${f.d.toFixed(1)} 超 ${w}×${d}`)
  assert.ok(f.minY >= -0.01, `${templateId} 底面落地`)
}
const curvedSofa = buildProceduralFurniture({ kind: 'sofa', templateId: 'sofa-curved', w: 2400, d: 1000, heightMm: 720 })
assert.ok(topHitHeight(curvedSofa, 0, 380) > topHitHeight(curvedSofa, 0, 0), '弧形沙发靠背位于 +z 侧且高于坐垫')
const ringSofa = buildProceduralFurniture({ kind: 'sofa', templateId: 'sofa-ring', w: 2600, d: 2600, heightMm: 720 })
assert.equal(topHitHeight(ringSofa, 2600 * 0.4, 0), 0, '环形卡座右侧通道应留空')
assert.equal(topHitHeight(ringSofa, -2600 * 0.4, 0), 0, '环形卡座左侧通道应留空')
assert.ok(topHitHeight(ringSofa, 0, 0) > 600, '环形卡座中心应有圆桌')
const doubleBed = buildProceduralFurniture({ kind: 'bed', templateId: 'bed-double', w: 1800, d: 2000, heightMm: 950 })
const singleBed = buildProceduralFurniture({ kind: 'bed', templateId: 'bed-single', w: 1200, d: 2000, heightMm: 900 })
assert.ok(topHitHeight(doubleBed, 0, 950) > topHitHeight(doubleBed, 0, -900), '双人床床头位于 +z 侧')
assert.ok(topHitHeight(singleBed, 0, 950) > topHitHeight(singleBed, 0, -900), '单人床床头位于 +z 侧')
assert.ok(doubleBed.children.length > singleBed.children.length, '双人床应比单人床多一个枕头')
const islandBar = buildProceduralFurniture({ kind: 'counter', templateId: 'counter-island-bar', w: 3200, d: 1000, heightMm: 1050 })
assert.equal(topHitHeight(islandBar, 3200 / 2 - 15, 1000 / 2 - 15), 0, '岛式水吧台两端为圆弧而非直角')
assert.ok(topHitHeight(islandBar, 0, 0) >= 1000, '岛式水吧台主体高度正确')

const lPairModel = buildProceduralFurniture({ kind: 'pair-desk', templateId: 'desk-l-pair', w: 1400, d: 2800, heightMm: 750 })
assert.ok(lPairModel, '职员L型对桌应有示意模型')
const lpf = footprintOf(lPairModel)
assert.ok(lpf.w <= 1400.01 && lpf.d <= 2800.01 && lpf.minY >= -0.01, '职员L型对桌模型占地不得超出业务尺寸且底面落地')
for (const [wingWidthMm, wing] of [[550, 400], [300, 300]]) {
  const resized = buildProceduralFurniture({ kind: 'pair-desk', templateId: 'desk-l-pair', w: 1400, d: 1600, heightMm: 750, wingWidthMm })
  resized.updateMatrixWorld(true)
  const hitTop = x => new THREE.Raycaster(new THREE.Vector3(x - 700, 1600, 700), new THREE.Vector3(0, -1, 0))
    .intersectObject(resized, true).length > 0
  assert.equal(hitTop(wing - 1), true, '白模有侧翼边内的台面')
  assert.equal(hitTop(wing + 1), false, '白模侧翼边外留空，与碰撞边界一致')
}
const lPairRowModel = buildProceduralFurniture({ kind: 'pair-desk', templateId: 'desk-l-pair', w: 2800, d: 1400, heightMm: 750 })
assert.ok(lPairRowModel, '横向职员L型对桌应有示意模型')
const lprf = footprintOf(lPairRowModel)
assert.ok(lprf.w <= 2800.01 && lprf.d <= 1400.01 && lprf.minY >= -0.01, '横向职员L型对桌模型占地不得超出业务尺寸且底面落地')
for (const mirrorX of [false, true]) {
  const mirroredPair = buildProceduralFurniture({ kind: 'pair-desk', templateId: 'desk-l-pair', w: 1400, d: 2800, heightMm: 750, mirrorX })
  mirroredPair.updateMatrixWorld(true)
  const solidX = mirrorX ? 425 : -425
  const emptyX = -solidX
  const solidHits = new THREE.Raycaster(new THREE.Vector3(solidX, 1600, 1000), new THREE.Vector3(0, -1, 0)).intersectObject(mirroredPair, true)
  const emptyHits = new THREE.Raycaster(new THREE.Vector3(emptyX, 1600, 1000), new THREE.Vector3(0, -1, 0)).intersectObject(mirroredPair, true)
  assert.ok(solidHits.length > 0, `竖向职员L型对桌 mirrorX=${mirrorX} 通长台面应在${mirrorX ? '右' : '左'}侧`)
  assert.equal(emptyHits.length, 0, `竖向职员L型对桌 mirrorX=${mirrorX} 另一侧中段应留出配椅缺口`)
}

assert.equal(buildProceduralFurniture({ kind: 'unknown-kind', w: 1000, d: 600, heightMm: 750 }), null, '未知类别回退白模方块')
assert.equal(buildProceduralFurniture({ kind: 'desk', w: 0, d: 600, heightMm: 750 }), null, '无效尺寸回退')

// 选中提亮只改自身实例材质，不串色
const chairA = buildProceduralFurniture({ kind: 'chair', w: 650, d: 650, heightMm: 850 })
const chairB = buildProceduralFurniture({ kind: 'chair', w: 650, d: 650, heightMm: 850 })
setGroupEmissive(chairA, 0x4a3a14)
let aEmissive = 0, bEmissive = 0
chairA.traverse(n => { if (n.material?.emissive) aEmissive = n.material.emissive.getHex() })
chairB.traverse(n => { if (n.material?.emissive) bEmissive = n.material.emissive.getHex() })
assert.equal(aEmissive, 0x4a3a14, '选中实例提亮')
assert.equal(bEmissive, 0, '同类其他实例不受影响')

// 取消选中恢复材质固有自发光（显示器屏幕微光不被清掉）
const glowDesk = buildProceduralFurniture({ kind: 'desk', w: 1200, d: 600, heightMm: 750 })
let screenMat = null
glowDesk.traverse(n => { if (n.material?.userData?.baseEmissive) screenMat = n.material })
assert.ok(screenMat, '显示器屏幕应带固有自发光')
setGroupEmissive(glowDesk, 0x4a3a14)
assert.equal(screenMat.emissive.getHex(), 0x4a3a14, '选中时提亮覆盖')
setGroupEmissive(glowDesk, 0)
assert.equal(screenMat.emissive.getHex(), 0x1b2836, '取消后恢复屏幕微光')

// 逐实例配色微调：不同 seed 的同类别模型配色不同，同 seed 稳定
const deskSeed1 = buildProceduralFurniture({ kind: 'desk', w: 1200, d: 600, heightMm: 750, seed: 101 })
const deskSeed2 = buildProceduralFurniture({ kind: 'desk', w: 1200, d: 600, heightMm: 750, seed: 202 })
const deskSeed1b = buildProceduralFurniture({ kind: 'desk', w: 1200, d: 600, heightMm: 750, seed: 101 })
const slabColorOf = g => { let c = 0; g.traverse(n => { if (!c && n.isMesh) c = n.material.color.getHex() }); return c }
assert.notEqual(slabColorOf(deskSeed1), slabColorOf(deskSeed2), '不同 seed 配色应不同')
assert.equal(slabColorOf(deskSeed1), slabColorOf(deskSeed1b), '同 seed 配色稳定')

// 窗洞必须贯穿墙厚，而不是完整墙面上叠玻璃；墙垛、窗台下墙和窗楣仍为实体。
const windowWall = { a: [0, 0], b: [6000, 0], heightMm: 2800, thicknessMm: 120, openings: [
  { startMm: 1000, endMm: 2500, bottomMm: 900, topMm: 2100 },
  { startMm: 3500, endMm: 5000, bottomMm: 900, topMm: 2100 },
] }
const wallMesh = new THREE.Mesh(buildWallGeometry(windowWall), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
const throughWall = (x, y, reverse = false) => new THREE.Raycaster(new THREE.Vector3(x, y, reverse ? -1000 : 1000), new THREE.Vector3(0, 0, reverse ? 1 : -1)).intersectObject(wallMesh).length
assert.equal(throughWall(1800, 1500), 0, '第一窗洞可从外向内穿透')
assert.equal(throughWall(4200, 1500, true), 0, '第二窗洞可从内向外穿透')
assert.ok(throughWall(3000, 1500) > 0, '两窗之间墙垛存在')
assert.ok(throughWall(1800, 400) > 0, '窗台下墙存在')
assert.ok(throughWall(1800, 2500) > 0, '窗楣存在')
const windowDescriptor = { id: 'W1', label: '窗', wallIndex: 0, a: [1000, 2000], b: [2800, 4400], widthMm: 3000, heightMm: 1200, baseMm: 900, wallThicknessMm: 120 }
const windowModel = buildWindowModel(windowDescriptor)
windowModel.updateMatrixWorld(true)
const parts = part => windowModel.children.filter(child => child.userData.windowPart === part)
assert.equal(parts('frame').length, 4)
assert.equal(parts('glass').length, 3, '宽窗分格，独立玻璃嵌入窗扇')
assert.equal(parts('sill').length, 1)
assert.ok(parts('handle').length > 0)
const paneBottom = windowModel.localToWorld(new THREE.Vector3(-1500, 0, 0))
const paneTop = windowModel.localToWorld(new THREE.Vector3(1500, 1200, 0))
assert.ok(paneBottom.distanceTo(new THREE.Vector3(1000, 900, -2000)) < 1e-8, '斜墙窗起点与窗台高度正确')
assert.ok(paneTop.distanceTo(new THREE.Vector3(2800, 2100, -4400)) < 1e-8, '斜墙窗末端与洞顶对齐')
for (const heightMm of [1050, 0.5]) {
  const clipped = buildWindowModel({ ...windowDescriptor, heightMm })
  assert.ok(new THREE.Box3().setFromObject(clipped).max.y <= windowDescriptor.baseMm + heightMm + 0.01, '缩短后窗框、窗扇及把手均位于洞顶以下')
}

// 门洞与窗孔可在同墙相交；落地通行空间无残留薄墙，门楣与分离墙垛保留。
const doorWall = { ...windowWall, openings: [
  ...windowWall.openings, { startMm: 1900, endMm: 3000, bottomMm: 0, topMm: 2100 },
] }
const doorWallMesh = new THREE.Mesh(buildWallGeometry(doorWall), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
const hitsDoorWall = (x, y) => new THREE.Raycaster(new THREE.Vector3(x, y, 1000), new THREE.Vector3(0, 0, -1)).intersectObject(doorWallMesh).length
assert.equal(hitsDoorWall(2700, 1), 0, '门洞一直通到地面')
assert.equal(hitsDoorWall(2700, 1200), 0, '门洞中部贯穿')
assert.equal(hitsDoorWall(2200, 1200), 0, '门窗相交处不生成破面或残墙')
assert.ok(hitsDoorWall(2700, 2500) > 0, '门楣保留')
assert.ok(hitsDoorWall(3200, 1200) > 0, '门与第二窗之间墙垛保留')
assert.ok(hitsDoorWall(1500, 400) > 0, '门旁窗下墙保留')
const lowWallDoor = { ...windowWall, heightMm: 1950, openings: [{ startMm: 1900, endMm: 3000, bottomMm: 0, topMm: 1950 }] }
const lowWallMesh = new THREE.Mesh(buildWallGeometry(lowWallDoor), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))
const lowWallHits = x => new THREE.Raycaster(new THREE.Vector3(x, 1949, 1000), new THREE.Vector3(0, 0, -1)).intersectObject(lowWallMesh).length
assert.equal(lowWallHits(2700), 0, '门洞与墙同高时上沿不会留下薄墙')
assert.ok(lowWallHits(3200) > 0, '通高门洞仍保留侧墙')
for (const opensTo of [-1, 1]) {
  const door = { id: 'D', label: '门', wallIndex: 0, a: [1000, 2000], b: [1540, 2720], widthMm: 900, heightMm: 2100, wallThicknessMm: 120, wallHeightMm: 2800, opensTo }
  const model = buildDoorModel(door)
  model.updateMatrixWorld(true)
  const leaf = model.children.find(child => child.userData.doorPart === 'leaf')
  assert.equal(model.children.filter(child => child.userData.doorPart === 'frame').length, 3, '两边框与顶框，无底部横框')
  assert.equal(model.children.filter(child => child.userData.doorPart === 'hinge').length, 3)
  assert.ok(leaf.children.some(child => child.userData.doorPart === 'handle'), '打开的门扇带独立把手')
  const start = leaf.localToWorld(new THREE.Vector3(0, 0, 0)), end = leaf.localToWorld(new THREE.Vector3(700, 0, 0))
  const direction = end.sub(start).normalize()
  assert.ok(direction.distanceTo(new THREE.Vector3(0.8 * opensTo, 0, 0.6 * opensTo)) < 1e-8, '斜墙门扇开启到墙的正确一侧')
  assert.ok(new THREE.Box3().setFromObject(model).min.y >= -0.01, '门框落地，不穿入地板')
  for (const heightMm of [1950, 0.5]) {
    const clipped = buildDoorModel({ ...door, heightMm, wallHeightMm: heightMm })
    const bounds = new THREE.Box3().setFromObject(clipped)
    assert.ok(bounds.min.y >= -0.01 && bounds.max.y <= heightMm + 0.01, '缩短后门套与五金均位于墙顶以下')
  }
}

// 双开门（含子母门比例）：3 门框、2 门扇、6 合页、双扇把手、左宽右窄
for (const opensTo of [-1, 1]) {
  const doubleDoor = {
    id: 'DD', label: '双开门', wallIndex: 0, a: [0, 0], b: [1600, 0],
    widthMm: 1600, heightMm: 2100, wallThicknessMm: 120, wallHeightMm: 2800,
    opensTo, doorType: 'double', leftLeafRatio: 0.65,
  }
  const model = buildDoorModel(doubleDoor)
  model.updateMatrixWorld(true)
  assert.equal(model.children.filter(c => c.userData.doorPart === 'frame').length, 3, '双开门两边框与顶框')
  const leaves = model.children.filter(c => c.userData.doorPart === 'leaf')
  assert.equal(leaves.length, 2, '双开门两扇门叶')
  assert.equal(model.children.filter(c => c.userData.doorPart === 'hinge').length, 6, '双开门每扇 3 合页共 6 合页')
  for (const leaf of leaves) assert.ok(leaf.children.some(c => c.userData.doorPart === 'handle'), '双开门每扇带把手')
  const leftSlab = leaves[0].children.find(c => c.userData.doorPart === 'slab')
  const rightSlab = leaves[1].children.find(c => c.userData.doorPart === 'slab')
  assert.ok(leftSlab.geometry.parameters.width > rightSlab.geometry.parameters.width, '子母门左扇宽度大于右扇宽度')
  const bounds = new THREE.Box3().setFromObject(model)
  assert.ok(bounds.min.y >= -0.01 && bounds.max.y <= 2115, '双开门落地且不超出门套高度')
}

// 推拉门：3 门框、2 滑轨、2 错位透明玻璃门扇、双侧拉手
{
  const slidingDoor = {
    id: 'SD', label: '推拉门', wallIndex: 0, a: [0, 0], b: [1600, 0],
    widthMm: 1600, heightMm: 2100, wallThicknessMm: 120, wallHeightMm: 2800,
    opensTo: 1, doorType: 'sliding',
  }
  const model = buildDoorModel(slidingDoor)
  model.updateMatrixWorld(true)
  assert.equal(model.children.filter(c => c.userData.doorPart === 'frame').length, 3, '推拉门两边框与顶框')
  assert.equal(model.children.filter(c => c.userData.doorPart === 'track').length, 2, '推拉门上下双滑轨')
  const leaves = model.children.filter(c => c.userData.doorPart === 'sliding-leaf')
  assert.equal(leaves.length, 2, '推拉门两扇滑动门叶')
  assert.ok(leaves[0].position.z !== 0 && leaves[1].position.z !== 0 && Math.sign(leaves[0].position.z) === -Math.sign(leaves[1].position.z), '两扇推拉门在前后滑轨错位')
  for (const leaf of leaves) {
    const glass = leaf.children.find(c => c.userData.doorPart === 'glass')
    assert.ok(glass && glass.material.transparent, '推拉门含透明玻璃')
    assert.ok(leaf.children.some(c => c.userData.doorPart === 'stile'), '推拉门含竖框')
    assert.ok(leaf.children.some(c => c.userData.doorPart === 'rail'), '推拉门含横框')
    assert.equal(leaf.children.filter(c => c.userData.doorPart === 'handle').length, 2, '推拉门含双侧拉手')
  }
  const bounds = new THREE.Box3().setFromObject(model)
  assert.ok(bounds.min.y >= -0.01 && bounds.max.y <= 2115, '推拉门落地且不超出门套高度')
}

// 产品画布视角持久化：键隔离、往返序列化与损坏数据容错
assert.notEqual(cameraViewStorageKey('W1', 'Z1'), cameraViewStorageKey('W2', 'Z1'), '不同工作区视角键隔离')
assert.notEqual(cameraViewStorageKey('W1', 'Z1'), cameraViewStorageKey('W1', 'Z2'), '不同空间视角键隔离')
assert.equal(cameraViewStorageKey('', 'Z1'), cameraViewStorageKey('default', 'Z1'), '空工作区回退 default 命名空间')
const snapshot = { position: [1200.5, 1600, -3400.25], target: [-200, 1380, -900] }
const rawSnapshot = serializeCameraViewSnapshot(snapshot)
assert.deepEqual(parseCameraViewSnapshot(rawSnapshot), snapshot, '视角序列化/解析往返保持位置与目标点')
assert.equal(parseCameraViewSnapshot(null), null)
assert.equal(parseCameraViewSnapshot('not-json'), null)
assert.equal(parseCameraViewSnapshot('{"position":[0,1],"target":[0,0,0]}'), null, '坐标维度不足拒绝')
assert.equal(parseCameraViewSnapshot('{"position":[0,"x",0],"target":[0,0,0]}'), null, '非数值坐标拒绝')
assert.equal(parseCameraViewSnapshot('{"position":[1e12,0,0],"target":[0,0,0]}'), null, '超范围坐标拒绝')
assert.equal(parseCameraViewSnapshot('{"position":[10,20,30],"target":[10,20,30]}'), null, '相机与目标重合拒绝')
assert.equal(parseCameraViewSnapshot('{"position":[10,20,30],"target":[10,20,31]}'), null, '目标距离过近拒绝')

// 视角截图仅在相同工作区/空间、布局与机位下复用，布局或机位变化即视为失效
const viewImageRecord = { workspaceId: 'W1', zoneId: 'Z1', sceneKey: 'scene-a', cameraKey: cameraViewSnapshotKey(snapshot) }
const viewImageExpected = { workspaceId: 'W1', zoneId: 'Z1', sceneKey: 'scene-a', camera: snapshot }
assert.equal(cameraViewImageMatches(viewImageRecord, viewImageExpected, cameraViewSnapshotKey), true, '匹配的视角截图可复用')
assert.equal(cameraViewImageMatches({ ...viewImageRecord, sceneKey: 'scene-b' }, viewImageExpected, cameraViewSnapshotKey), false, '布局变化后视角截图失效')
assert.equal(cameraViewImageMatches(viewImageRecord, { ...viewImageExpected, camera: { ...snapshot, target: [0, 0, 0] } }, cameraViewSnapshotKey), false, '机位变化后视角截图失效')
assert.equal(cameraViewImageMatches(viewImageRecord, { ...viewImageExpected, zoneId: 'Z2' }, cameraViewSnapshotKey), false, '跨空间不复用视角截图')
assert.equal(cameraViewImageMatches(viewImageRecord, { ...viewImageExpected, workspaceId: 'W2' }, cameraViewSnapshotKey), false, '跨工作区不复用视角截图')
assert.equal(cameraViewImageMatches({ ...viewImageRecord, workspaceId: 'default' }, { ...viewImageExpected, workspaceId: '' }, cameraViewSnapshotKey), true, '空工作区按 default 归一')
assert.notEqual(cameraViewImageStorageId('W1', 'Z1'), cameraViewImageStorageId('W2', 'Z1'), '不同工作区视角截图键隔离')

console.log('PASS: 家具 3D 模型注册/解析回退/缩放 + 选中/拖动 + 示意模型占地/朝向/提亮 + 窗洞贯通/墙垛/窗楣/立体窗斜墙对齐 + 双开门/推拉门 3D 建模 + 产品画布视角存储与截图匹配校验')

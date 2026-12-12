import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
const cache = new Map()
async function load(path) {
  if (cache.has(path.href)) return cache.get(path.href)
  let source = stripTypeScriptTypes(await readFile(path, 'utf8'))
  const imports = [...source.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g)]
  for (const match of imports) {
    const spec = match[1]
    if (!spec.startsWith('.') && !spec.startsWith('~/')) continue
    const resolved = new URL((spec.startsWith('~/') ? '../app/' + spec.slice(2) : spec) + (spec.endsWith('.ts') ? '' : '.ts'), spec.startsWith('~/') ? import.meta.url : path)
    source = source.replaceAll(`'${spec}'`, `'${await load(resolved)}'`)
  }
  const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  cache.set(path.href, url)
  return url
}

const {
  layoutReferenceTaskKey, cloneReferenceEditing, furnitureLayoutSignature, referenceSpaceContext,
  layoutReferenceCropGeometry, layoutReferenceSourceSignature,
} = await import(await load(new URL('../app/utils/layoutReference.ts', import.meta.url)))

const mark = (overrides = {}) => ({ templateId: 'desk-straight', categoryId: 'workstation', group: 'g1', x: 0.1, y: 0.2, width: 0.16, depth: 0.11, rotation: 0, confidence: 'high', ...overrides })
assert.equal(layoutReferenceTaskKey('ZONE-1', 'ANALYSIS-1', 3), 'ZONE-1:ANALYSIS-1:3')

// 可编辑草稿快照保留 high/low 与人工证据，但不持久化画布选中/放置状态。
const editing = {
  zoneId: 'ZONE-1', crop: { x: 1, y: 2, w: 3000, h: 2000 }, marks: [mark(), mark({ confidence: 'low', x: 0.4 })], selected: 0,
  placement: { templateId: 'desk-straight', categoryId: 'workstation', group: 'g1', rotation: 0 },
}
const snapshot = cloneReferenceEditing(editing)
assert.deepEqual(snapshot, { ...editing, selected: null, placement: null })
assert.equal(snapshot.marks.filter(item => item.confidence === 'low').length, 1, '暂存快照不过滤 low')
assert.notEqual(snapshot.marks, editing.marks)
assert.ok(snapshot.marks.every((item, index) => item !== editing.marks[index]))
assert.notEqual(snapshot.crop, editing.crop)
snapshot.marks[0].x = 0.9
snapshot.marks[1].confidence = 'manual'
assert.equal(editing.marks[0].x, 0.1, '修改快照不影响原编辑状态')
assert.equal(editing.marks[1].confidence, 'low', '人工确认不会篡改原始识别任务项')

// 排版签名：空画布为空串；与顺序无关；增/删/换家具都会改变签名。
assert.equal(furnitureLayoutSignature([]), '')
assert.equal(furnitureLayoutSignature([{ id: 'b' }, { id: 'a' }]), furnitureLayoutSignature([{ id: 'a' }, { id: 'b' }]))
assert.notEqual(furnitureLayoutSignature([{ id: 'a' }]), furnitureLayoutSignature([{ id: 'a' }, { id: 'b' }]))
assert.notEqual(furnitureLayoutSignature([{ id: 'a' }, { id: 'b' }]), furnitureLayoutSignature([{ id: 'a' }]))
assert.notEqual(furnitureLayoutSignature([{ id: 'a' }]), furnitureLayoutSignature([{ id: 'c' }]))

// 识别尺度上下文：裁图始终使用实际毫米；房间三项齐全时才追加，缺失/非法降级为仅裁图。
const crop = { w: 3000, h: 2000 }
assert.deepEqual(referenceSpaceContext(crop, { width: 2800, depth: 1800, area: 5.04 }), {
  cropWidthMm: 3000, cropDepthMm: 2000, roomWidthMm: 2800, roomDepthMm: 1800, roomAreaM2: 5.04,
})
assert.deepEqual(referenceSpaceContext(crop, { width: 2800, depth: null, area: 5.04 }), { cropWidthMm: 3000, cropDepthMm: 2000 })
assert.deepEqual(referenceSpaceContext(crop, { width: null, depth: 1800, area: 5.04 }), { cropWidthMm: 3000, cropDepthMm: 2000 })
assert.equal(referenceSpaceContext(null, { width: 2800, depth: 1800, area: 5.04 }), null)
assert.equal(referenceSpaceContext({ w: 0, h: 2000 }, { width: 2800, depth: 1800, area: 5.04 }), null)
assert.equal(referenceSpaceContext({ w: 3000, h: Number.NaN }, { width: 2800, depth: 1800, area: 5.04 }), null)

const plan = { analysisId: 'ANALYSIS-1', analysisRevision: 2, drawingBounds: { minX: 0, minY: 0, maxX: 16000, maxY: 10000 } }
const zone = {
  id: 'ZONE-1', x: 0, y: 0, w: 16000, h: 10000, reviewUnit: 'mm', mmPerSourceUnit: 1,
  polygon: [[0, 0], [16000, 0], [16000, 10000], [0, 10000]],
}
// 空间外扩仍被原图边界截断；大图最长边缩至 1600 px，世界毫米 crop 不随输出像素缩放。
assert.deepEqual(layoutReferenceCropGeometry(plan, zone, 800, 500), {
  sourceX: 0, sourceY: 0, sourceWidth: 800, sourceHeight: 500, outputWidth: 800, outputHeight: 500,
  crop: { x: 0, y: 0, w: 16000, h: 10000 },
})
const resized = layoutReferenceCropGeometry(plan, zone, 8000, 5000)
assert.equal(resized.outputWidth, 1600)
assert.equal(resized.outputHeight, 1000)
assert.deepEqual(resized.crop, { x: 0, y: 0, w: 16000, h: 10000 })
const partialZone = { ...zone, x: 1000, y: 1000, w: 14000, h: 8000, polygon: [[1000, 1000], [15000, 1000], [15000, 9000], [1000, 9000]] }
const partial = layoutReferenceCropGeometry(plan, partialZone, 800, 500)
assert.equal(partial.sourceX, 44)
assert.equal(partial.sourceY, 44)
assert.equal(partial.crop.x, 880)
assert.equal(partial.crop.y, 880)
assert.ok(partial.crop.w > 14000 && partial.crop.h > 8000, 'crop 包含 120 mm 边距及像素取整')
assert.throws(() => layoutReferenceCropGeometry(plan, partialZone, 0, 500), /底图尺寸无效/)

// 同一空间 ID 也不能复用几何、校准、障碍或图纸版本已经变化的结果。
const signature = layoutReferenceSourceSignature(plan, zone)
assert.equal(layoutReferenceSourceSignature(plan, { ...zone }), signature)
assert.notEqual(layoutReferenceSourceSignature(plan, partialZone), signature)
assert.notEqual(layoutReferenceSourceSignature(plan, { ...zone, mmPerSourceUnit: 2 }), signature)
assert.notEqual(layoutReferenceSourceSignature(plan, { ...zone, obstacles: [{ obstacleId: 'O1' }] }), signature)
assert.notEqual(layoutReferenceSourceSignature({ ...plan, analysisRevision: 3 }, zone), signature)
assert.notEqual(layoutReferenceSourceSignature({ ...plan, drawingBounds: { ...plan.drawingBounds, maxX: 15000 } }, zone), signature)

// 布置区的显示属性不影响识别来源，启用几何实际改变时仍阻止旧结果落地。
const region = { regionId: 'R1', spaceId: zone.id, name: '原名称', isPrimary: true, visible: true, enabled: true, polygonMm: [[0, 0], [8000, 0], [8000, -8000], [0, -8000]] }
const regionSignature = regions => layoutReferenceSourceSignature(plan, { ...zone, layoutRegions: regions })
assert.equal(regionSignature([{ ...region, enabled: false }]), signature)
assert.equal(regionSignature([{ ...region, visible: false, name: '新名称', isPrimary: false, wallOffsetsMm: [{ edgeIndex: 0, distanceMm: 0 }] }]), regionSignature([region]))
assert.notEqual(regionSignature([region]), signature)
const otherRegion = { ...region, regionId: 'R2', polygonMm: [[8000, 0], [12000, 0], [12000, -8000], [8000, -8000]] }
assert.notEqual(regionSignature([otherRegion]), regionSignature([region]))
assert.equal(regionSignature([region, otherRegion]), regionSignature([otherRegion, region]))

console.log('PASS: 参考识别任务键与快照、排版/来源签名、尺度上下文、120mm 裁图边距/边界截断/1600px 输出限制')

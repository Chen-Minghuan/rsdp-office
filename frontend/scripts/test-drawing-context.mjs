import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'

const cache = new Map()
async function load(path) {
  if (cache.has(path.href)) return cache.get(path.href)
  let source = stripTypeScriptTypes(await readFile(path, 'utf8'))
  for (const match of source.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g)) {
    const spec = match[1]
    if (!spec.startsWith('.')) continue
    const resolved = new URL(spec + (spec.endsWith('.ts') ? '' : '.ts'), path)
    source = source.replaceAll(`'${spec}'`, `'${await load(resolved)}'`)
  }
  const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  cache.set(path.href, url)
  return url
}

const { drawingMatchesPlan, drawingNotYetRecognized, recognitionRunning } = await import(await load(new URL('../app/utils/drawingContext.ts', import.meta.url)))
const { drawingFileDescriptor, drawingFileKind, isRecognizableDrawing } = await import(await load(new URL('../app/utils/drawingUpload.ts', import.meta.url)))

// 仅上传未识别：无 analysisId 才算未发起识别，失败/完成后的文件仍保留 analysisId。
assert.equal(drawingNotYetRecognized(undefined), false)
assert.equal(drawingNotYetRecognized(null), false)
assert.equal(drawingNotYetRecognized({ name: 'a.png', size: 1, type: 'PNG', mock: false }), true)
assert.equal(drawingNotYetRecognized({ drawingId: 'D1', name: 'a.png', size: 1, type: 'PNG', mock: false }), true)
assert.equal(drawingNotYetRecognized({ drawingId: 'D1', analysisId: 'A1', name: 'a.png', size: 1, type: 'PNG', mock: false }), false)

// 旧图纸不能冒充当前方案：以 drawingId / analysisId 绑定为准，只有缺少标识的旧草稿才退回文件名。
const plan = { analysisId: 'ANALYSIS-1', inputMode: 'image', sourceName: 'a.png' }
assert.equal(drawingMatchesPlan(undefined, plan), true, '无图纸时不视为不匹配')
assert.equal(drawingMatchesPlan({ name: 'a.png', size: 1, type: 'PNG', mock: false }, null), false, '无方案不匹配')
assert.equal(drawingMatchesPlan({ drawingId: 'D1', analysisId: 'ANALYSIS-1', name: 'a.png', size: 1, type: 'PNG', mock: false }, plan), true)
assert.equal(drawingMatchesPlan({ drawingId: 'D1', analysisId: 'ANALYSIS-2', name: 'a.png', size: 1, type: 'PNG', mock: false }, plan), false, '不同分析结果不匹配')
assert.equal(drawingMatchesPlan({ drawingId: 'D2', name: 'a.png', size: 1, type: 'PNG', mock: false }, { ...plan, sourceDrawingId: 'D1' }), false, '不同上传标识不匹配')
assert.equal(drawingMatchesPlan({ drawingId: 'D1', name: 'a.png', size: 1, type: 'PNG', mock: false }, { ...plan, sourceDrawingId: 'D1' }), true)
assert.equal(drawingMatchesPlan({ name: 'a.png', size: 1, type: 'PNG', mock: false }, plan), true, '无标识旧草稿按名称兼容')
assert.equal(drawingMatchesPlan({ name: 'b.png', size: 1, type: 'PNG', mock: false }, plan), false)
const manualPlan = { analysisId: 'TRACE-1', inputMode: 'manual', sourceName: 'b.png' }
assert.equal(drawingMatchesPlan({ name: 'manual-drawn', size: 1, type: 'PNG', mock: false }, manualPlan), true, '手动画布方案兼容旧草稿')
assert.equal(drawingMatchesPlan({ drawingId: 'D1', analysisId: 'ANALYSIS-1', name: 'a.png', size: 1, type: 'PNG', mock: false }, manualPlan), false, '描摹方案需绑定当前上传标识')
assert.equal(drawingMatchesPlan({ drawingId: 'D1', analysisId: 'ANALYSIS-1', name: 'a.png', size: 1, type: 'PNG', mock: false }, { ...manualPlan, sourceDrawingId: 'D1' }), true, '描摹方案绑定同一上传标识视为匹配')

// 识别进行中：等待/分析/未完成阶段为进行中，失败与完成后停止。
assert.equal(recognitionRunning(null), false)
assert.equal(recognitionRunning({ status: 'failed', processing: { stage: 'FAILED' } }), false)
assert.equal(recognitionRunning({ status: 'pending' }), true)
assert.equal(recognitionRunning({ status: 'analyzing' }), true)
assert.equal(recognitionRunning({ status: 'awaiting_confirm', processing: { stage: 'REFINING' } }), true)
assert.equal(recognitionRunning({ status: 'awaiting_confirm', processing: { stage: 'DONE' } }), false)
assert.equal(recognitionRunning({ status: 'awaiting_confirm' }), false)

// 上传文件类型与描述：单图标识与校验在纯函数层可验证。
assert.equal(drawingFileKind('plan.PDF'), 'PDF')
assert.equal(drawingFileKind('plan.jpeg'), 'IMAGE')
assert.equal(drawingFileKind('plan.dwg'), 'CAD')
assert.equal(drawingFileKind('notes.txt'), 'OTHER')
assert.equal(isRecognizableDrawing('plan.svg'), false)
assert.equal(isRecognizableDrawing('plan.png'), true)
assert.throws(() => drawingFileDescriptor(new File(['x'], 'notes.txt', { type: 'text/plain' })), /请选择 PDF/)
const descriptor = drawingFileDescriptor(new File(['x'], 'plan.PNG', { type: 'image/png' }))
assert.equal(descriptor.name, 'plan.PNG')
assert.equal(descriptor.type, 'PNG')
assert.equal(descriptor.mock, false)
assert.match(descriptor.drawingId, /^[0-9a-f-]{36}$/)
assert.notEqual(drawingFileDescriptor(new File(['x'], 'plan.PNG')).drawingId, descriptor.drawingId, '同图重复上传生成新的上传标识')
console.log('drawingContext/drawingUpload 纯函数通过')

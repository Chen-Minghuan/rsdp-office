import type { ProjectFile } from '~/types/office'
import { createUuid } from './uuid'

export type DrawingFileKind = 'PDF' | 'IMAGE' | 'CAD' | 'OTHER'

export function drawingFileKind(name: string): DrawingFileKind {
  const ext = (name.split('.').pop() || '').toUpperCase()
  if (ext === 'PDF') return 'PDF'
  if (['PNG', 'JPG', 'JPEG', 'WEBP'].includes(ext)) return 'IMAGE'
  if (['DWG', 'DXF'].includes(ext)) return 'CAD'
  return 'OTHER'
}

export function isRecognizableDrawing(name: string) {
  const kind = drawingFileKind(name)
  return kind === 'CAD' || kind === 'IMAGE' || kind === 'PDF'
}

export function drawingFileDescriptor(file: File): ProjectFile {
  const extension = (file.name.split('.').pop() || '').toLowerCase()
  if (!['pdf', 'png', 'jpg', 'jpeg', 'dwg', 'dxf'].includes(extension)) {
    throw new Error('请选择 PDF、PNG、JPG、DWG 或 DXF 图纸文件。')
  }
  return { drawingId: createUuid(), name: file.name, size: file.size, type: extension.toUpperCase(), mock: false }
}

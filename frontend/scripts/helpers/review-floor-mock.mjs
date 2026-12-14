const rooms = [
  { roomId: 'ROOM-001', label: '测试办公室一', roomType: 'EXECUTIVE_OFFICE', polygon: [[0, 0], [6000, 0], [6000, 7200], [0, 7200]], widthMm: 6000, depthMm: 7200 },
  { roomId: 'ROOM-002', label: '测试办公室二', roomType: 'EXECUTIVE_OFFICE', polygon: [[6000, 0], [11200, 0], [11200, 7200], [6000, 7200]], widthMm: 5200, depthMm: 7200 },
]

const preview = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1000 -1000 13200 9200"><rect x="-1000" y="-1000" width="13200" height="9200" fill="white"/><path d="M0 0H11200V7200H0Z M6000 0V7200" fill="none" stroke="black" stroke-width="60"/></svg>'

// Test-only recognition response with a millimetre scale and two rooms sharing a wall.
export const reviewFloorAnalysis = {
  analysisId: 'MOCK-OFFICE-REVIEW',
  sourceName: '工装图纸测试.png',
  inputMode: 'image',
  status: 'awaiting_confirm',
  previewUrl: 'data:image/svg+xml;base64,' + Buffer.from(preview).toString('base64'),
  previewBounds: { minX: -1000, minY: -1000, maxX: 12200, maxY: 8200 },
  drawingBounds: { minX: 0, minY: 0, maxX: 11200, maxY: 7200 },
  unitResolution: { canonicalUnit: 'mm', confirmed: true },
  geometrySource: 'ai_vision',
  rooms,
}

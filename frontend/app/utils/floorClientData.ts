/**
 * 删除楼层后清理浏览器侧残留的楼层数据：office store 本地画布草稿（localStorage）
 * 与图纸上传缓存（IndexedDB，库结构见 utils/floorFileStorage.ts）。
 * 清理为尽力而为，失败仅告警，不阻塞删除流程。
 */
export async function clearFloorClientData(floorId: string) {
  if (typeof window === 'undefined') return
  try {
    useOfficeStore().removeDraft(floorId)
  } catch (error) {
    console.warn('清理楼层画布草稿失败', error)
  }
  try {
    await clearFloorFiles(floorId, useAuth().storageScope.value)
  } catch (error) {
    console.warn('清理楼层图纸文件失败', error)
  }
}

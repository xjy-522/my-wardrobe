import { ref } from 'vue'
import { getBlobImageUrl, getTempFileURL } from '../services/storage'

/** 穿搭案例缩略图加载：签名链接优先，失败回落带登录态下载 */
export function useCaseImages() {
  const urlMap = ref<Record<string, string>>({})
  const errMap = ref<Record<string, string>>({})
  const fallbackTried = new Set<string>()

  async function hydrate(fileIDs: string[], force = false) {
    const pending = Array.from(new Set(fileIDs.filter(Boolean)))
      .filter((id) => force || (!urlMap.value[id] && !errMap.value[id]))
    for (let i = 0; i < pending.length; i += 6) {
      await Promise.all(pending.slice(i, i + 6).map(async (id) => {
        try {
          const url = await getTempFileURL(id)
          urlMap.value = { ...urlMap.value, [id]: url }
          if (errMap.value[id]) {
            const next = { ...errMap.value }
            delete next[id]
            errMap.value = next
          }
        } catch (e) {
          errMap.value = { ...errMap.value, [id]: String((e as any)?.message || e || '加载失败') }
        }
      }))
    }
  }

  async function onError(fileID: string) {
    if (!fileID) return
    if (!fallbackTried.has(fileID)) {
      fallbackTried.add(fileID)
      try {
        const url = await getBlobImageUrl(fileID, false)
        urlMap.value = { ...urlMap.value, [fileID]: url }
        return
      } catch { /* 继续标记失败 */ }
    }
    errMap.value = { ...errMap.value, [fileID]: '图片不可访问，请重新上传案例' }
  }

  return { urlMap, errMap, hydrate, onError }
}

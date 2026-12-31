import { ref } from 'vue'

/** 全局居中轻提示：删除/编辑等成功反馈，默认 3s 自动消失 */
const toastMessage = ref('')
let toastTimer: ReturnType<typeof setTimeout> | undefined

export function toast(text: string, duration = 3000) {
  if (!text) return
  toastMessage.value = text
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastMessage.value = ''
    toastTimer = undefined
  }, duration)
}

export { toastMessage }

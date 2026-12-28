import { cloudApp } from './cloudbase'
import { callFn } from './api'

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp']
const MAX_BYTES = 10 * 1024 * 1024
// PG 模式云存储：需在控制台创建同名 Bucket 并配置 storage.objects 的 RLS 策略
const BUCKET = 'wardrobe'

/**
 * H5 与 Capacitor WebView 均使用原生 file input 支持相册多选，
 * 避免不同 Capacitor 版本 Camera.getPhotos 的差异。
 */
export function pickImages(max = 9): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.multiple = true
    input.onchange = () => {
      const files = Array.from(input.files || []).filter(
        (f) => ALLOWED.includes(f.type) && f.size <= MAX_BYTES,
      )
      resolve(files.slice(0, max))
    }
    input.click()
  })
}

export function assertImage(file: File): void {
  if (!ALLOWED.includes(file.type)) throw new Error('仅支持 JPG / PNG / WebP 图片')
  if (file.size > MAX_BYTES) throw new Error('单张图片不能超过 10MB')
}

/** 上传至 CloudBase 云存储（底层即 COS），路径强制按 uid 隔离 */
export async function uploadImage(uid: string, file: File, dir: 'photos' | 'cases' | 'items'): Promise<string> {
  assertImage(file)
  if (!uid) throw new Error('请先登录后再上传')
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
  const cloudPath = `users/${uid}/${dir}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
  const { data, error } = await cloudApp.storage.from(BUCKET).upload(cloudPath, file, {
    contentType: file.type,
  })
  if (error || !data) throw new Error(`图片上传失败：${String((error as any)?.message || error || '未知错误')}`)
  // createSignedUrl 接收 bucket 内 path（不含 bucket 名），与 users/<uid>/... 归属校验兼容
  const fileID = String(data.path || cloudPath)
  // 元数据登记到云函数，便于注销时按 uid 精确清理对象
  await callFn('profile', { action: 'registerFile', fileID, dir })
  return fileID
}

export async function getTempFileURL(fileID: string): Promise<string> {
  const { data, error } = await cloudApp.storage.from(BUCKET).createSignedUrl(fileID, 3600)
  if (error || !data) throw new Error(`获取图片链接失败：${String((error as any)?.message || error || '未知错误')}`)
  return String((data as any).fullSignedURL || (data as any).signedURL || (typeof data === 'string' ? data : ''))
}

/** 保存到本地相册：App 走原生插件，H5 走下载；本期不接系统分享面板 */
export async function saveImageToAlbum(url: string, fileName: string): Promise<void> {
  const isNative = Boolean((window as any).Capacitor?.isNativePlatform)
  if (isNative) {
    const { Media } = await import('@capacitor-community/media')
    let albumIdentifier: string | undefined
    const albums = await Media.getAlbums()
    const found = (albums.albums || []).find((a) => a.name === 'my-wardrobe')
    if (found) {
      albumIdentifier = found.identifier
    } else {
      await Media.createAlbum({ name: 'my-wardrobe' })
      const refreshed = await Media.getAlbums()
      albumIdentifier = (refreshed.albums || []).find((a) => a.name === 'my-wardrobe')?.identifier
    }
    await Media.savePhoto({ path: url, fileName, albumIdentifier })
    return
  }
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
}

import cloudbase from '@cloudbase/js-sdk'

const env = import.meta.env.VITE_CLOUDBASE_ENV as string
const accessKey = import.meta.env.VITE_CLOUDBASE_ACCESS_KEY as string

if (!env || !accessKey) {
  // 开发期显式报错，避免把未配置的客户端带到真机
  console.warn('[my-wardrobe] 缺少 VITE_CLOUDBASE_ENV / VITE_CLOUDBASE_ACCESS_KEY，请复制 .env.example 为 .env.local')
}

// 初始化一次，全站复用同一个实例；Publishable Key 可放前端，Secret Key 绝不可放前端
// PG 环境网关只支持「先发邮箱验证码 → 校验 → 智能注册」，故用 v4 SDK 的 cloudbase 兼容认证模式
export const cloudApp = cloudbase.init({
  env,
  accessKey,
  region: 'ap-shanghai',
  authMode: 'cloudbase',
})
export const cloudAuth = cloudApp.auth()

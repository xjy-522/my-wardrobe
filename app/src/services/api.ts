import { cloudApp, cloudAuth } from './cloudbase'

export class ApiError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

const MESSAGE: Record<string, string> = {
  UNAUTHORIZED: '登录状态已过期，请重新登录',
  FORBIDDEN: '没有权限执行此操作',
  QUOTA_EXHAUSTED: '今日合成次数已用完，可用积分兑换更多次数',
  POINTS_NOT_ENOUGH: '积分不足，可邀请好友获得积分',
  DUPLICATE_CHECKIN: '今日已签到，明天再来吧',
  INVALID_INVITE: '邀请码无效或已过期',
  VTON_UNAVAILABLE: 'AI 合成服务暂时繁忙，已为你展示平铺拼图',
  INVALID_PARAM: '填写的信息有误，请检查后重试',
  FUNCTIONS_TIME_LIMIT_EXCEEDED: '生成耗时超时，请稍后重试（未扣次数）',
}

/** 所有业务写入与敏感读取统一走云函数，前端不直接写积分/流水/用户集合 */
export async function callFn<T = any>(name: string, data: Record<string, unknown> = {}): Promise<T> {
  // 旧 login 函数存在多版本流量残留，改用新函数名确保上传即 100% 生效
  const fnName = name === 'login' ? 'mwLogin' : name
  // V2 云函数运行时不保证向应用层注入调用者身份，随请求附带平台签发的 accessToken，
  // 由云函数向 CloudBase 网关校验后取可信 uid（前端明文 uid 一律不传、不采信）
  // 注意：v4 SDK 的 getAccessToken() 在没有登录态时会回退返回 Publishable Key，
  // 绝不能把它当作用户 JWT 透传，否则云函数网关验签会失败并报 UNAUTHORIZED
  const publishableKey = String(import.meta.env.VITE_CLOUDBASE_ACCESS_KEY || '')
  let accessToken = ''
  try {
    const t: any = await cloudAuth.getAccessToken()
    accessToken = String(t?.accessToken || '')
  } catch { /* 兼容模式回退到 getLoginState */ }
  if (!accessToken || accessToken === publishableKey) {
    try {
      const s: any = await cloudAuth.getLoginState()
      accessToken = String(s?.session?.access_token || s?.accessToken || s?.access_token || '')
    } catch { /* 未登录时继续，交由云函数返回 UNAUTHORIZED */ }
  }
  if (accessToken === publishableKey) accessToken = ''

  let res: any
  try {
    res = await cloudApp.callFunction({
      name: fnName,
      data: accessToken ? { ...data, _accessToken: accessToken } : data,
    })
  } catch (err: any) {
    const code = String(err?.code || err?.message || 'NETWORK')
    throw new ApiError(code, '网络或服务暂时不可用，请稍后重试')
  }
  const result = res?.result
  if (!result || result.ok !== true) {
    const code = String(result?.code || 'UNKNOWN')
    // 优先展示云函数返回的原始 message（含诊断字段），便于定位；仅无 message 时用本地兜底文案
    const detail = result?.message ? String(result.message) : (MESSAGE[code] || '操作失败，请重试')
    throw new ApiError(code, detail)
  }
  return result.data as T
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : '操作失败，请重试'
}

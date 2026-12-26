import { cloudAuth } from './cloudbase'
import { callFn } from './api'
import type { UserProfile } from '../types'

/**
 * 登录方式决策（个人主体无短信实名资质）：
 * - 注册：邮箱 + 密码 + 邮箱验证码（CloudBase 智能注册：signUp 发码 → verifyOtp 校验并建档登录）
 * - 登录：邮箱 + 密码（控制台「邮箱登录 / 用户名密码登录」需开启）
 */

export type SignUpOtpCallback = (params: { token: string }) => Promise<any>

/** 第一步：发起邮箱注册，成功后返回 verifyOtp 回调 */
export function startEmailSignUp(email: string, password: string) {
  return cloudAuth.signUp({ email, password }) as Promise<{
    data?: { verifyOtp?: SignUpOtpCallback; user?: any; session?: any }
    error?: any
  }>
}

/** 第二步：用邮箱验证码完成注册并登录 */
export function verifyEmailSignUpOtp(verifyOtp: SignUpOtpCallback, token: string) {
  return verifyOtp({ token })
}

/** 邮箱 + 密码登录 */
export function signInWithPassword(account: string, password: string) {
  return cloudAuth.signInWithPassword({ email: account.trim(), password })
}

/** 登录成功后初始化用户档案（新用户 +100、一级邀请 +50 待解锁，全部由云函数幂等处理） */
export function bootstrapUser(inviteCode?: string) {
  return callFn<UserProfile>('login', { inviteCode: inviteCode || '' })
}

/** 从平台签发的 JWT payload 解析 user_id，作为 getLoginState 无 uid 时的兜底 */
function decodeJwtUid(token: string): string {
  try {
    const seg = String(token || '').split('.')[1]
    if (!seg) return ''
    const b64 = seg.replace(/-/g, '+').replace(/_/g, '/')
    const padded = b64 + (b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '')
    const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0))
    const claims = JSON.parse(new TextDecoder().decode(bytes))
    return String(claims.user_id || claims.sub || claims.uid || '')
  } catch {
    return ''
  }
}

export async function currentUid(): Promise<string> {
  try {
    const state: any = await cloudAuth.getLoginState()
    const uid = String(state?.user?.uid || state?.uid || '')
    if (uid) return uid
  } catch { /* 继续用 accessToken 兜底 */ }
  try {
    const t: any = await cloudAuth.getAccessToken()
    return decodeJwtUid(String(t?.accessToken || ''))
  } catch {
    return ''
  }
}

export function signOut() {
  return cloudAuth.signOut()
}

const { AsyncLocalStorage } = require('node:async_hooks')
const cloud = require('@cloudbase/node-sdk')

// V2 云函数单实例多并发：用 AsyncLocalStorage 隔离每次调用的上下文，避免并发串号
const callStore = new AsyncLocalStorage()

// 云函数内使用当前环境；V2 运行时通过「API Key 设置」注入 CLOUDBASE_APIKEY
// 所有业务查询必须显式带 uid 约束
const app = cloud.init({
  env: process.env.TCB_ENV || cloud.SYMBOL_CURRENT_ENV || cloud.SYMBOL_DEFAULT_ENV,
  ...(process.env.CLOUDBASE_APIKEY ? { accessKey: process.env.CLOUDBASE_APIKEY } : {}),
})
const db = app.database()
const _ = db.command

class BizError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

/** 从平台注入的 accessToken 解析 uid（仅用于 context，绝不读客户端传来的 uid） */
function uidFromAccessToken(token) {
  try {
    const parts = String(token || '').split('.')
    if (parts.length < 2) return ''
    const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'))
    if (payload.role === 'anon' || payload.role === 'service_role') return ''
    return String(payload.sub || payload.user_id || '')
  } catch (e) {
    return ''
  }
}

/**
 * 从 CloudBase 调用上下文取可信身份；前端传入的 uid / event.user 一律不可信。
 * 依次尝试：V1 getUserInfo → V2 context.extendedContext.userId → 平台注入的 accessToken.sub
 */
async function requireUid() {
  const ctx = callStore.getStore() || {}
  const ext = (ctx.context && (ctx.context.extendedContext || ctx.context.extended_context)) || {}
  let info = null
  try { info = app.auth().getUserInfo() } catch (e) { info = null }
  const tokenUid = uidFromAccessToken(ext.accessToken || ext.token)
  const uid = (info && (info.uid || info.customUserId)) || ext.userId || ext.uid || tokenUid || ''
  if (!uid) {
    console.error('[identity] 未取到用户身份', JSON.stringify({
      getUserInfo: info || null,
      extendedKeys: Object.keys(ext),
      hasAccessToken: Boolean(ext.accessToken || ext.token),
      authMethod: ext.authMethod || '',
      userType: ext.userType || '',
    }))
    throw new BizError('UNAUTHORIZED', '请先登录后再使用')
  }
  return String(uid)
}

/** pgdoc 下 .doc(id).get() 查不到会抛 Document not found；统一转为 null */
async function getDocOrNull(collectionName, id) {
  try {
    const r = await db.collection(collectionName).doc(String(id)).get()
    return (r && r.data) || null
  } catch (e) {
    const msg = String((e && e.message) || '')
    const code = String((e && e.code) || '')
    if (/not found/i.test(msg) || /NOT_FOUND/i.test(code)) return null
    throw e
  }
}

function ok(data) { return { ok: true, data: data === undefined ? null : data } }
function fail(code, message) { return { ok: false, code, message } }

function wrap(handler) {
  return (event, context) => callStore.run({ event: event || {}, context: context || {} }, async () => {
    try {
      return ok(await handler(event || {}, context || {}))
    } catch (e) {
      if (e instanceof BizError) return fail(e.code, e.message)
      console.error('[cloudfunction]', e && (e.stack || e.message), 'code=', e && e.code)
      return fail('INTERNAL', '服务暂时不可用：' + String((e && e.message) || 'UNKNOWN'))
    }
  })
}

/** 北京时间自然日 YYYY-MM-DD，签到/免费额度均按此口径 */
function todayBeijing() {
  const d = new Date(Date.now() + 8 * 3600 * 1000)
  return d.toISOString().slice(0, 10)
}

function dateKey(uid, date) { return `${uid}_${date}` }

function maskPhone(phone) {
  const s = String(phone || '')
  return s.length === 11 ? s.slice(0, 3) + '****' + s.slice(7) : s
}

function randomCode(len = 8) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let out = ''
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)]
  return out
}

module.exports = { cloud, app, db, _, BizError, requireUid, getDocOrNull, ok, fail, wrap, todayBeijing, dateKey, maskPhone, randomCode }

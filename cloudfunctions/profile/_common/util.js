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

// V2 云函数环境变量不一定注入 TCB_ENV，兜底使用当前环境 ID
const FALLBACK_ENV = 'busy-jellyfish-d0g6adetbdb94f34b'

/**
 * 向 CloudBase 网关校验 accessToken 并取回可信 user_id。
 * 即使 token 由前端透传，也只有经过平台验签后才采信；前端明文 uid 永不采信。
 * 返回 { uid, detail }，detail 仅用于定位身份链路问题，不放进生产成功响应。
 */
async function verifyTokenUid(token) {
  if (!token) return { uid: '', detail: 'no-token' }
  const env = process.env.TCB_ENV || FALLBACK_ENV
  try {
    const r = await fetch(`https://${env}.api.tcloudbasegateway.com/auth/v1/me`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    })
    if (!r.ok) {
      console.error('[identity] token 校验未通过', r.status)
      return { uid: '', detail: `me-http-${r.status}` }
    }
    const j = await r.json()
    const uid = String(j.user_id || j.sub || j.id || '')
    return { uid, detail: uid ? 'me-ok' : 'me-no-uid' }
  } catch (e) {
    console.error('[identity] token 校验异常', e && e.message)
    return { uid: '', detail: `me-error-${(e && e.message) || 'unknown'}` }
  }
}

/**
 * 从 CloudBase 调用上下文取可信身份；前端传入的 uid / event.user 一律不可信。
 * 依次尝试：getUserInfo → context.extendedContext.userId → 平台校验 accessToken
 * （accessToken 优先取平台注入的，其次取前端随请求透传的 _accessToken，均需平台验签）
 */
async function requireUid() {
  const ctx = callStore.getStore() || {}
  const event = ctx.event || {}
  const ext = (ctx.context && (ctx.context.extendedContext || ctx.context.extended_context)) || {}
  let info = null
  try { info = app.auth().getUserInfo() } catch (e) { info = null }
  let uid = (info && (info.uid || info.customUserId)) || ext.userId || ext.uid || ''
  let meDetail = 'skipped'
  if (!uid) {
    const token = ext.accessToken || event._accessToken || ''
    const verified = await verifyTokenUid(token)
    uid = verified.uid
    meDetail = verified.detail
  }
  if (!uid) {
    const diag = {
      env: process.env.TCB_ENV || FALLBACK_ENV,
      hasEnvTCB: Boolean(process.env.TCB_ENV),
      hasApiKey: Boolean(process.env.CLOUDBASE_APIKEY),
      getUserInfo: Boolean(info),
      extKeys: Object.keys(ext),
      ctxKeys: Object.keys(ctx.context || {}),
      hasEventToken: Boolean(event._accessToken),
      eventTokenLen: String(event._accessToken || '').length,
      me: meDetail,
    }
    console.error('[identity] 未取到用户身份', JSON.stringify(diag))
    throw new BizError('AUTH_DIAG', `身份校验未通过（${diag.me}，tokenLen=${diag.eventTokenLen}，env=${diag.env}，ext=[${diag.extKeys.join(',')}]）`)
  }
  return String(uid)
}

/** pgdoc 下 .doc(id).get() 查不到会抛 Document not found；统一转为 null */
async function getDocOrNull(collectionName, id) {
  try {
    const r = await db.collection(collectionName).doc(String(id)).get()
    let doc = (r && r.data) || null
    if (!doc) return null
    // pgdoc 在部分集合下会返回 [{ _id, data: { ...业务字段 } }]（数组 + data 双层包装），
    // 逐层解包，始终向上层返回平铺的业务文档
    for (let i = 0; i < 3; i++) {
      if (Array.isArray(doc)) doc = doc[0] || null
      else if (doc && doc.data && typeof doc.data === 'object') {
        doc = { ...doc.data, _id: doc._id || doc.data._id }
      } else break
      if (!doc) return null
    }
    return doc
  } catch (e) {
    const msg = String((e && e.message) || '')
    const code = String((e && e.code) || '')
    if (/not found/i.test(msg) || /NOT_FOUND/i.test(code)) return null
    throw e
  }
}

// 部署版本号：在控制台「响应」里可直接核对云端是否跑到最新代码
const BUILD = '20261228-16'

function ok(data) { return { ok: true, data: data === undefined ? null : data, build: BUILD } }
function fail(code, message) { return { ok: false, code, message, build: BUILD } }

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

module.exports = { cloud, app, db, _, BizError, requireUid, getDocOrNull, ok, fail, wrap, todayBeijing, dateKey, maskPhone, randomCode, BUILD }

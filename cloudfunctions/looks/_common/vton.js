/**
 * 第三方虚拟试穿（VTON）统一适配层：入参/出参归一化、错误码映射、成本与耗时统计。
 * 密钥只从云函数环境变量读取，绝不下发前端。
 * 替换真实供应商时只需改本文件，业务函数无需改动。
 */
const PROVIDER = process.env.VTON_PROVIDER || 'mock'

async function submit(payload) {
  const started = Date.now()
  if (PROVIDER === 'mock') {
    return {
      provider: 'mock',
      status: 'fallback',
      errorCode: 'MOCK_PROVIDER',
      ms: Date.now() - started,
    }
  }
  const endpoint = String(process.env.VTON_ENDPOINT || '')
  const apiKey = String(process.env.VTON_API_KEY || '')
  if (!endpoint || !apiKey) return { provider: PROVIDER, status: 'fallback', errorCode: 'NOT_CONFIGURED', ms: 0 }
  try {
    const timeoutMs = Number(process.env.VTON_TIMEOUT_MS || 8000)
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return { provider: PROVIDER, status: 'fallback', errorCode: 'UPSTREAM_' + res.status, ms: Date.now() - started }
    const data = await res.json()
    return {
      provider: PROVIDER,
      status: data.fileID ? 'ready' : 'fallback',
      fileID: data.fileID || '',
      jobId: data.jobId || '',
      ms: Date.now() - started,
    }
  } catch (e) {
    return { provider: PROVIDER, status: 'fallback', errorCode: 'NETWORK', ms: Date.now() - started }
  }
}

/** 注销时清理第三方侧托管的人像与合成图（SLA 由供应商协议约定） */
async function deleteByUser(uid) {
  if (PROVIDER === 'mock') return { deleted: true }
  const endpoint = String(process.env.VTON_DELETE_ENDPOINT || '')
  const apiKey = String(process.env.VTON_API_KEY || '')
  if (!endpoint || !apiKey) return { deleted: false, reason: 'NOT_CONFIGURED' }
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ uid }),
      signal: AbortSignal.timeout(5000),
    })
    return { deleted: res.ok }
  } catch {
    return { deleted: false, reason: 'NETWORK' }
  }
}

module.exports = { submit, deleteByUser }

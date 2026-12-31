const { wrap, requireUid, db, _, BizError, getDocOrNull, unwrapDoc } = require('./_common/util')
const { C, getUser, updateUser } = require('./_common/db')

const DEFAULT_PREFERENCE = {
  style: { 简约: 0.82, 温柔: 0.68, 轻熟: 0.51 },
  color: ['低饱和大地色', '燕麦米', '浅杏'],
  silhouette: ['合身直筒', '柔和针织'],
  material: ['针织', '棉', '羊毛混纺'],
  occasion: { 通勤: 0.88, 约会: 0.62, 户外: 0.35 },
  blacklist: ['荧光色', '紧身亮片'],
  summary: '上传 3~10 张穿搭案例后，将按图像主色、饱和度与廓形生成你的专属 6 维画像。',
}

/** pgdoc 定点主键，规避 where 对数字字符串 uid 不可靠及 add() 忽略自定义 _id 的问题 */
function profileDocId(uid) { return `p_${uid}` }
function caseDocId(uid, fileID) {
  const key = String(fileID || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(-80)
  return `c_${uid}_${key}`
}

function sanitizePreference(p) {
  if (!p || typeof p !== 'object') return null
  const ok = p.style && typeof p.style === 'object' && !Array.isArray(p.style) && Object.keys(p.style).length
    && Array.isArray(p.color) && p.color.length
    && Array.isArray(p.silhouette)
    && Array.isArray(p.material)
    && p.occasion && typeof p.occasion === 'object' && !Array.isArray(p.occasion) && Object.keys(p.occasion).length
    && Array.isArray(p.blacklist)
  if (!ok) return null
  const cleanMap = (o) => {
    const out = {}
    for (const [k, v] of Object.entries(o).slice(0, 8)) {
      const key = String(k).slice(0, 24)
      const num = Number(v)
      if (key && Number.isFinite(num)) out[key] = Math.round(Math.min(1, Math.max(0, num)) * 100) / 100
    }
    return out
  }
  const cleanList = (a) => a.map((x) => String(x || '').slice(0, 40)).filter(Boolean).slice(0, 8)
  return {
    style: cleanMap(p.style),
    color: cleanList(p.color),
    silhouette: cleanList(p.silhouette),
    material: cleanList(p.material),
    occasion: cleanMap(p.occasion),
    blacklist: cleanList(p.blacklist),
    summary: String(p.summary || '').slice(0, 300),
  }
}

async function getProfile(uid) {
  const byId = await getDocOrNull(C.PROFILES, profileDocId(uid))
  if (byId) return byId
  try {
    const r = await db.collection(C.PROFILES).where({ uid }).limit(1).get()
    const rows = (r && r.data) || []
    const row = rows[0]
    if (row) return row.data && typeof row.data === 'object' ? { ...row.data, _id: row._id || row.data._id } : row
  } catch (e) {
    console.error('[profile] 兼容读取失败', e && e.message)
  }
  return null
}

/** 以档案中的 caseFileIDs 顺序为唯一权威，定点主键点查并返回从 1 开始的序号 */
async function listCases(uid, profile) {
  const ids = Array.isArray(profile && profile.caseFileIDs) ? profile.caseFileIDs : []
  const labels = (profile && profile.caseLabels) || {}
  const out = []
  for (let idx = 0; idx < ids.length; idx++) {
    const fileID = ids[idx]
    const id = caseDocId(uid, fileID)
    const doc = await getDocOrNull(C.CASES, id)
    if (doc && doc.fileID && !doc.deleted) {
      out.push({
        _id: doc._id || id,
        fileID: doc.fileID,
        createdAt: doc.createdAt || '',
        order: idx + 1,
        label: String(labels[fileID] || ''),
      })
    }
  }
  // 档案尚无 caseFileIDs 索引时，兼容读取旧版 where 写入的案例
  if (!ids.length) {
    try {
      const r = await db.collection(C.CASES).where({ uid }).limit(20).get()
      for (const row of (r && r.data) || []) {
        const doc = unwrapDoc(row)
        if (doc && doc.fileID && !doc.deleted && !out.some((x) => x.fileID === doc.fileID)) {
          out.push({
            _id: doc._id || '',
            fileID: doc.fileID,
            createdAt: doc.createdAt || '',
            order: out.length + 1,
            label: '',
          })
        }
      }
    } catch (e) {
      console.error('[profile] 兼容读取案例失败', e && e.message)
    }
  }
  return out
}

async function saveProfile(uid, profile, cases, analyzedBy, caseLabels) {
  const pid = profileDocId(uid)
  const data = {
    _id: pid,
    uid,
    preference: profile,
    caseFileIDs: cases.map((c) => c.fileID),
    caseLabels: caseLabels || {},
    caseCount: cases.length,
    analyzedBy,
    updatedAt: new Date().toISOString(),
  }
  await db.collection(C.PROFILES).doc(pid).set({ data })
  return data
}

/** 全身照、单独授权、穿搭案例、偏好画像、自定义场合 */
exports.main = wrap(async (event) => {
  const uid = await requireUid()
  const action = String(event.action || 'get')
  const now = new Date().toISOString()

  if (action === 'setConsent') {
    await updateUser(uid, { authorized: Boolean(event.authorized), updatedAt: now })
    return { authorized: Boolean(event.authorized) }
  }

  if (action === 'savePhoto') {
    const fileID = String(event.fileID || '')
    if (!fileID) throw new BizError('INVALID_PARAM', '缺少全身照文件')
    await updateUser(uid, { fullPhotoFileID: fileID, authorized: true, profileDone: true, updatedAt: now })
    return { fileID }
  }

  if (action === 'registerFile') {
    const fileID = String(event.fileID || '')
    // 服务端二次校验路径归属，防止伪造他人前缀
    if (!fileID.includes(`users/${uid}/`)) throw new BizError('FORBIDDEN', '文件路径与当前账号不匹配')
    await db.collection(C.FILES).add({
      data: { uid, fileID, dir: String(event.dir || ''), createdAt: now },
    })
    return { ok: true }
  }

  if (action === 'analyzePreference') {
    const rawIDs = Array.isArray(event.fileIDs) ? event.fileIDs : (event.fileID ? [event.fileID] : [])
    const fileIDs = Array.from(new Set(
      rawIDs.map((x) => String(x || '').trim()).filter((x) => x.includes(`users/${uid}/cases/`)),
    )).slice(0, 10)
    if (rawIDs.length && !fileIDs.length) throw new BizError('FORBIDDEN', '案例文件路径与当前账号不匹配')

    await Promise.all(fileIDs.map((fileID) => {
      const id = caseDocId(uid, fileID)
      return db.collection(C.CASES).doc(id).set({
        data: { _id: id, uid, fileID, createdAt: now, deleted: false },
      })
    }))
    const existing = await getProfile(uid)
    const merged = Array.from(new Set([
      ...(existing && Array.isArray(existing.caseFileIDs) ? existing.caseFileIDs : []),
      ...fileIDs,
    ])).slice(-30)
    const cases = await listCases(uid, { caseFileIDs: merged, caseLabels: existing && existing.caseLabels })
    const analyzed = sanitizePreference(event.preference)
    const preference = analyzed || (existing && existing.preference) || DEFAULT_PREFERENCE
    const analyzedBy = analyzed ? 'local-visual' : ((existing && existing.analyzedBy) || 'default')
    const saved = await saveProfile(uid, preference, cases, analyzedBy, existing && existing.caseLabels)
    return { count: saved.caseCount, cases, preference, analyzedBy: saved.analyzedBy }
  }

  if (action === 'listCases') {
    const p = await getProfile(uid)
    const cases = await listCases(uid, p)
    return {
      count: cases.length,
      cases,
      preference: (p && p.preference) || DEFAULT_PREFERENCE,
      analyzedBy: (p && p.analyzedBy) || 'default',
    }
  }

  if (action === 'updateCase') {
    const fileID = String(event.fileID || '')
    if (!fileID.includes(`users/${uid}/cases/`)) throw new BizError('FORBIDDEN', '案例文件路径与当前账号不匹配')
    const label = String(event.label || '').trim().slice(0, 40)
    const p = await getProfile(uid)
    const labels = Object.assign({}, (p && p.caseLabels) || {})
    if (label) labels[fileID] = label
    else delete labels[fileID]
    const cases = await listCases(uid, { caseFileIDs: p && p.caseFileIDs, caseLabels: labels })
    const saved = await saveProfile(uid, (p && p.preference) || DEFAULT_PREFERENCE, cases, (p && p.analyzedBy) || 'default', labels)
    return { count: saved.caseCount, cases, caseLabels: labels }
  }

  if (action === 'reorderCases') {
    const p = await getProfile(uid)
    const current = Array.isArray(p && p.caseFileIDs) ? p.caseFileIDs : []
    const raw = Array.isArray(event.fileIDs) ? event.fileIDs.map((x) => String(x || '')) : []
    // 必须是当前案例的一份完整排列，避免伪造或漏项导致序号错乱
    if (raw.length !== current.length || new Set(raw).size !== current.length || !raw.every((id) => current.includes(id))) {
      throw new BizError('INVALID_PARAM', '案例排序与现有案例不一致，请刷新后重试')
    }
    const ordered = await listCases(uid, { caseFileIDs: raw, caseLabels: p && p.caseLabels })
    const analyzed = sanitizePreference(event.preference)
    const preference = analyzed || (p && p.preference) || DEFAULT_PREFERENCE
    const analyzedBy = analyzed ? 'local-visual' : ((p && p.analyzedBy) || 'default')
    const saved = await saveProfile(uid, preference, ordered, analyzedBy, p && p.caseLabels)
    return { count: saved.caseCount, cases: ordered, preference, analyzedBy: saved.analyzedBy }
  }

  if (action === 'deleteCase') {
    const fileID = String(event.fileID || '')
    if (!fileID.includes(`users/${uid}/cases/`)) throw new BizError('FORBIDDEN', '案例文件路径与当前账号不匹配')
    const p = await getProfile(uid)
    const id = caseDocId(uid, fileID)
    // pgdoc 下 remove 不稳定，沿用软删除标记
    await db.collection(C.CASES).doc(id).update({ data: { deleted: true, updatedAt: now } }).catch(() => {})
    const remaining = casesOf(uid, p, fileID)
    const labels = Object.assign({}, (p && p.caseLabels) || {})
    delete labels[fileID]
    const cases = await listCases(uid, { caseFileIDs: remaining, caseLabels: labels })
    const preference = (p && p.preference) || DEFAULT_PREFERENCE
    const saved = await saveProfile(uid, preference, cases, (p && p.analyzedBy) || 'default', labels)
    return { count: saved.caseCount, cases, preference }
  }

  if (action === 'saveOccasion') {
    const name = String(event.occasion || '').trim().slice(0, 24)
    if (!name) throw new BizError('INVALID_PARAM', '请输入自定义场合')
    const exists = await db.collection(C.OCCASIONS).where({ uid, name }).limit(1).get()
    if (!(exists.data && exists.data.length)) {
      await db.collection(C.OCCASIONS).add({ data: { uid, name, createdAt: now } })
    }
    return { name }
  }

  const user = await getUser(uid)
  const p = await getProfile(uid)
  const cases = await listCases(uid, p)
  return {
    authorized: Boolean(user && user.authorized),
    fullPhotoFileID: user && user.fullPhotoFileID,
    preference: (p && p.preference) || DEFAULT_PREFERENCE,
    caseCount: cases.length,
    cases,
    analyzedBy: (p && p.analyzedBy) || 'default',
  }
})

function casesOf(uid, profile, excludeFileID) {
  const ids = profile && Array.isArray(profile.caseFileIDs) ? profile.caseFileIDs : []
  return ids.filter((id) => id !== excludeFileID)
}

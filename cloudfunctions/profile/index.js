const { wrap, requireUid, db, _, BizError } = require('./_common/util')
const { C, getUser } = require('./_common/db')

const DEFAULT_PREFERENCE = {
  style: { 简约: 0.82, 温柔: 0.68, 轻熟: 0.51 },
  color: ['低饱和大地色', '燕麦米', '浅杏'],
  silhouette: ['合身直筒', '柔和针织'],
  material: ['针织', '棉', '羊毛混纺'],
  occasion: { 通勤: 0.88, 约会: 0.62, 户外: 0.35 },
  blacklist: ['荧光色', '紧身亮片'],
  summary: '偏爱柔和浅色与利落线条，不穿高饱和亮色。',
}

/** 全身照、单独授权、穿搭案例、偏好画像、自定义场合 */
exports.main = wrap(async (event) => {
  const uid = await requireUid()
  const action = String(event.action || 'get')
  const now = new Date().toISOString()

  if (action === 'setConsent') {
    await db.collection(C.USERS).doc(uid).update({ data: { authorized: Boolean(event.authorized), updatedAt: now } })
    return { authorized: Boolean(event.authorized) }
  }

  if (action === 'savePhoto') {
    const fileID = String(event.fileID || '')
    if (!fileID) throw new BizError('INVALID_PARAM', '缺少全身照文件')
    await db.collection(C.USERS).doc(uid).update({
      data: { fullPhotoFileID: fileID, authorized: true, profileDone: true, updatedAt: now },
    })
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
    const fileID = String(event.fileID || '')
    if (fileID) {
      await db.collection(C.CASES).add({ data: { uid, fileID, createdAt: now } })
    }
    const cases = await db.collection(C.CASES).where({ uid }).get()
    // TODO: 接入 AI 偏好分析服务，按 6 维度输出画像与权重
    await db.collection(C.PROFILES).where({ uid }).limit(1).get().then(async (r) => {
      if (r.data && r.data.length) {
        await db.collection(C.PROFILES).doc(r.data[0]._id).update({
          data: { preference: DEFAULT_PREFERENCE, caseCount: cases.data.length, updatedAt: now },
        })
      } else {
        await db.collection(C.PROFILES).add({
          data: { uid, preference: DEFAULT_PREFERENCE, caseCount: cases.data.length, updatedAt: now },
        })
      }
    })
    return { count: cases.data.length, preference: DEFAULT_PREFERENCE }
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
  const profile = await db.collection(C.PROFILES).where({ uid }).limit(1).get()
  return {
    authorized: Boolean(user && user.authorized),
    fullPhotoFileID: user && user.fullPhotoFileID,
    preference: profile.data && profile.data[0] ? profile.data[0].preference : DEFAULT_PREFERENCE,
  }
})

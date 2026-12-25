const { db, _, todayBeijing, randomCode, maskPhone, getDocOrNull } = require('./util')

const C = {
  USERS: 'users',
  FILES: 'files',
  PROFILES: 'user_profiles',
  WARDROBE: 'wardrobe_items',
  CASES: 'style_cases',
  OCCASIONS: 'custom_occasions',
  LOOKS: 'daily_looks',
  LEDGER: 'points_ledger',
  INVITES: 'invite_records',
  CHECKIN: 'checkin_records',
  USAGE: 'usage_logs',
  VTON_JOBS: 'vton_jobs',
}

async function getUser(uid) {
  const r = await db.collection(C.USERS).where({ uid }).limit(1).get()
  return (r && r.data && r.data[0]) || null
}

/** 用 uid 字段更新用户档案，避开 pgdoc 下 _id 字符串/数字类型差异 */
async function updateUser(uid, data) {
  const r = await db.collection(C.USERS).where({ uid }).update({ data })
  if ((r && r.updated) || 0) return r
  return db.collection(C.USERS).doc(String(uid)).update({ data })
}

function defaultUser(uid, phone = '', inviteCode = '', invitedBy = '') {
  const now = new Date().toISOString()
  return {
    _id: uid,
    uid,
    phone,
    phoneMask: maskPhone(phone),
    points: 100,
    streak: 0,
    lastCheckDate: '',
    todayChecked: false,
    freeUsed: 0,
    freeDate: todayBeijing(),
    extraCredits: 0,
    hdCredits: 0,
    profileDone: false,
    fullPhotoFileID: '',
    authorized: false,
    inviteCode: inviteCode || randomCode(8),
    invitedBy,
    inviteRewardStatus: invitedBy ? '待解锁' : '',
    createdAt: now,
    updatedAt: now,
  }
}

async function ensureUser(uid, phone = '', inviteCode = '', invitedBy = '') {
  const existing = await getUser(uid)
  if (existing) return existing
  const user = defaultUser(uid, phone, inviteCode, invitedBy)
  try {
    await db.collection(C.USERS).add({ data: user })
    return user
  } catch (e) {
    // 并发首次注册时可能已被另一请求写入，回读即可
    return getUser(uid)
  }
}

/** 幂等取档案；若缺失则补建并发放新用户 100 积分，避免被误判为未登录 */
async function ensureUserWithWelcome(uid) {
  const existing = await getUser(uid)
  if (existing) return existing
  const user = await ensureUser(uid)
  if (user) {
    await db.collection(C.LEDGER).add({
      data: { uid, title: '新用户注册', delta: 100, status: '已到账', createdAt: new Date().toISOString() },
    })
  }
  return user
}

/**
 * 积分变更 + 流水：pgdoc 对 _.inc 支持不稳定，改用「带旧值条件的乐观锁更新」，
 * 避免并发覆盖，同时不依赖 _id 类型。
 */
async function addPoints(uid, delta, title, status = '已到账') {
  const now = new Date().toISOString()
  const u = await getUser(uid)
  if (!u) throw new Error('USER_NOT_FOUND')
  const cur = Number(u.points || 0)
  const next = cur + Number(delta)
  let r = await db.collection(C.USERS).where({ uid, points: cur }).update({
    data: { points: next, updatedAt: now },
  })
  if (!(r && r.updated)) {
    const fresh = await getUser(uid)
    const freshCur = Number(fresh && fresh.points || 0)
    r = await db.collection(C.USERS).where({ uid, points: freshCur }).update({
      data: { points: freshCur + Number(delta), updatedAt: now },
    })
    if (!(r && r.updated)) throw new Error('POINTS_UPDATE_CONFLICT')
  }
  await db.collection(C.LEDGER).add({
    data: { uid, title, delta, status, createdAt: now },
  })
}

function publicUser(u) {
  const today = todayBeijing()
  return {
    uid: u.uid,
    phone: u.phoneMask || u.phone || '',
    points: u.points,
    streak: u.streak,
    todayChecked: u.lastCheckDate === today,
    freeRemain: Math.max(0, 3 - (u.freeDate === today ? (u.freeUsed || 0) : 0)),
    extraCredits: u.extraCredits || 0,
    hdCredits: u.hdCredits || 0,
    profileDone: Boolean(u.profileDone),
    fullPhotoFileID: u.fullPhotoFileID || '',
    authorized: Boolean(u.authorized),
    inviteCode: u.inviteCode,
  }
}

module.exports = { C, getUser, updateUser, ensureUser, ensureUserWithWelcome, addPoints, publicUser }

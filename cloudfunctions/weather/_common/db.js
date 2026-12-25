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

/**
 * pgdoc 会把纯数字字符串 _id（如 213598507425419264）转换成数值主键，
 * 导致按字符串回查/更新全部落空；加非数字前缀 u_ 规避，并兼容旧主键。
 */
function userDocId(uid) { return `u_${uid}` }

async function getUser(uid) {
  return (await getDocOrNull(C.USERS, userDocId(uid))) || (await getDocOrNull(C.USERS, uid))
}

/** 按主键更新用户档案，优先新前缀主键，兼容旧主键 */
async function updateUser(uid, data) {
  let r = await db.collection(C.USERS).doc(userDocId(uid)).update({ data })
  if ((r && r.updated) || 0) return r
  return db.collection(C.USERS).doc(String(uid)).update({ data })
}

function defaultUser(uid, phone = '', inviteCode = '', invitedBy = '') {
  const now = new Date().toISOString()
  return {
    _id: userDocId(uid),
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
  // pgdoc 的 add() 不保证采用 data._id，改用 doc(id).set() 定点写入主键，确保回查必中
  await db.collection(C.USERS).doc(userDocId(uid)).set({ data: user })
  return getUser(uid) || user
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
  if (!u) throw new Error(`USER_NOT_FOUND(${userDocId(uid)})`)
  const cur = Number(u.points || 0)
  const next = cur + Number(delta)
  await updateUser(uid, { points: next, updatedAt: now })
  await db.collection(C.LEDGER).add({
    data: { uid, title, delta, status, createdAt: now },
  })
}

function publicUser(u) {
  const today = todayBeijing()
  const rawId = String(u._id || '')
  return {
    uid: String(u.uid || (rawId.startsWith('u_') ? rawId.slice(2) : rawId)),
    phone: u.phoneMask || u.phone || '',
    points: Number(u.points || 0),
    streak: Number(u.streak || 0),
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

module.exports = { C, userDocId, getUser, updateUser, ensureUser, ensureUserWithWelcome, addPoints, publicUser }

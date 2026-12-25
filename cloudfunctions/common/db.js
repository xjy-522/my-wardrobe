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
  return getDocOrNull(C.USERS, uid)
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

/** 积分原子变更 + 流水，禁止先读后写覆盖余额 */
async function addPoints(uid, delta, title, status = '已到账') {
  await db.collection(C.USERS).doc(uid).update({
    data: { points: _.inc(delta), updatedAt: new Date().toISOString() },
  })
  await db.collection(C.LEDGER).add({
    data: {
      uid, title, delta, status,
      createdAt: new Date().toISOString(),
    },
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

module.exports = { C, getUser, ensureUser, ensureUserWithWelcome, addPoints, publicUser }

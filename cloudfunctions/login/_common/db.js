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
/** 流水定点写主键：pgdoc 下 add() 可能不保留自定义 _id，且 where 查询不可靠 */
async function addLedger(uid, title, delta, status = '已到账') {
  const now = new Date().toISOString()
  const id = `p_${uid}_${Date.now()}_${randomCode(6)}`
  await db.collection(C.LEDGER).doc(id).set({
    data: { _id: id, uid, title, delta, status, createdAt: now },
  })
  return id
}

async function ensureUserWithWelcome(uid) {
  const existing = await getUser(uid)
  if (existing) return existing
  const user = await ensureUser(uid)
  if (user) await addLedger(uid, '新用户注册', 100, '已到账')
  return user
}

/**
 * 积分变更 + 流水：pgdoc 对 _.inc 支持不稳定，改用读改写并回读校验，
 * 写入未生效时明确报错，避免「接口成功但刷新归零」。
 */
async function addPoints(uid, delta, title, status = '已到账') {
  const now = new Date().toISOString()
  const u = await getUser(uid)
  if (!u) throw new Error(`USER_NOT_FOUND(${userDocId(uid)})`)
  const cur = Number(u.points || 0)
  const next = cur + Number(delta)
  await updateUser(uid, { points: next, updatedAt: now })
  const after = await getUser(uid)
  if (!after || Number(after.points || 0) !== next) {
    throw new Error(`POINTS_WRITE_FAILED(${userDocId(uid)}): expect=${next}, got=${after && after.points}`)
  }
  await addLedger(uid, title, delta, status)
  return next
}

/** 单品主键：与 wardrobe 函数保持一致 w_<uid>_0000... */
function itemId(uid, n) { return `w_${uid}_${String(n).padStart(4, '0')}` }

/**
 * 并发批量点查单品（供 generateLooks 等读多场景使用）：
 * 避开 pgdoc where 对数字字符串 uid 不可靠的问题，同时把串行 RTT 降为按批并发。
 */
async function scanItemsParallel(uid, maxItems = 120, batchSize = 16) {
  const docs = []
  for (let start = 0; start < maxItems; start += batchSize) {
    const nums = Array.from({ length: Math.min(batchSize, maxItems - start) }, (_, k) => start + k)
    const rows = await Promise.all(nums.map(async (n) => {
      const id = itemId(uid, n)
      const d = await getDocOrNull(C.WARDROBE, id).catch(() => null)
      return { id, d }
    }))
    let hitEmpty = false
    for (const { id, d } of rows) {
      if (!d) { hitEmpty = true; break }
      if (d.category !== '已删除') docs.push({ ...d, _id: id })
    }
    if (hitEmpty) break
  }
  return docs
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

module.exports = { C, userDocId, getUser, updateUser, ensureUser, ensureUserWithWelcome, addPoints, addLedger, itemId, scanItemsParallel, publicUser }

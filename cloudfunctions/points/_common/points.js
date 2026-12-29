const { wrap, requireUid, db, _, BizError, todayBeijing, dateKey, unwrapDoc, getDocOrNull } = require('./util')
const { C, userDocId, getUser, updateUser, ensureUserWithWelcome, addPoints, addLedger } = require('./db')

/** 签到风控骨架：正式上线前接入设备指纹与 IP 统计表后启用冻结 */
async function riskCheck(uid, context) {
  const ip = String((context && (context.clientIP || context.sourceIp)) || '')
  const deviceId = String((context && context.deviceId) || '')
  // TODO: 统计同设备 30 天内 ≥3 账号同时连续签到 / 同 IP 单日 ≥10 账号集中签到
  void ip; void deviceId; void uid
  return { blocked: false, reason: '' }
}

function yesterdayBeijing() {
  const d = new Date(Date.now() + 8 * 3600 * 1000 - 24 * 3600 * 1000)
  return d.toISOString().slice(0, 10)
}

const checkIn = wrap(async (event, context) => {
  const uid = await requireUid()
  const today = todayBeijing()
  const key = dateKey(uid, today)

  const user = await getUser(uid) || await ensureUserWithWelcome(uid)
  if (!user) throw new BizError('INTERNAL', '用户档案初始化失败，请重试')

  const dup = await getDocOrNull(C.CHECKIN, key)
  // 若历史签到记录存在但用户档案未同步（例如上次写入中途失败），清理残留后允许补签
  if (dup && user.lastCheckDate === today) {
    throw new BizError('DUPLICATE_CHECKIN', '今日已签到，明天再来吧')
  }
  if (dup) {
    await db.collection(C.CHECKIN).doc(key).remove().catch(() => {})
  }

  const risk = await riskCheck(uid, context)
  if (risk.blocked) throw new BizError('RISK_FROZEN', '签到存在异常，已暂时冻结，请联系客服申诉')

  const streak = user.lastCheckDate === yesterdayBeijing() ? (user.streak || 0) + 1 : 1
  const cycle = Math.floor(streak / 7)
  const bonus = streak % 7 === 0 ? Math.min(10 + 5 * (cycle - 1), 30) : 0
  const total = 2 + bonus
  const now = new Date().toISOString()
  const nextPoints = Number(user.points || 0) + total
  // 积分与签到状态一次性写入，避免多次 update 在 pgdoc 下互相覆盖
  await updateUser(uid, {
    points: nextPoints, streak, lastCheckDate: today, todayChecked: true, updatedAt: now,
  })
  const after = await getUser(uid)
  if (!after || Number(after.points || 0) !== nextPoints || after.lastCheckDate !== today) {
    throw new Error(`CHECKIN_WRITE_FAILED(${userDocId(uid)}): expect=${nextPoints}, got=${after && after.points}, date=${after && after.lastCheckDate}`)
  }
  await addLedger(uid, '每日签到', 2, '已到账')
  if (bonus > 0) await addLedger(uid, `连续签到 ${streak} 天奖励`, bonus, '已到账')
  await db.collection(C.CHECKIN).doc(key).set({
    data: { _id: key, uid, date: today, base: 2, bonus, streak, createdAt: now },
  })
  return { streak, base: 2, bonus, total, points: nextPoints }
})

const redeem = wrap(async (event) => {
  const uid = await requireUid()
  const kind = String(event.kind || '')
  const cost = kind === 'pack' ? 30 : kind === 'hd' ? 20 : 0
  if (!cost) throw new BizError('INVALID_PARAM', '未知权益类型')

  const before = await getUser(uid)
  if (!before || Number(before.points || 0) < cost) {
    throw new BizError('POINTS_NOT_ENOUGH', '积分不足，可邀请好友获得积分')
  }
  if (kind === 'pack') {
    await addPoints(uid, -cost, '兑换额外 3 次合成', '兑换消耗')
    await updateUser(uid, { extraCredits: Number(before.extraCredits || 0) + 3, updatedAt: new Date().toISOString() })
  } else {
    await addPoints(uid, -cost, '兑换高清效果图输出', '兑换消耗')
    await updateUser(uid, { hdCredits: Number(before.hdCredits || 0) + 1, updatedAt: new Date().toISOString() })
  }
  const user = await getUser(uid)
  return { extraCredits: user && user.extraCredits, hdCredits: user && user.hdCredits, points: user && user.points }
})

/** pgdoc 下 where 条件查询不可靠，改为全量读取后在云函数内按归属主键过滤 */
const ledger = wrap(async () => {
  const uid = await requireUid()
  const prefix = `p_${uid}_`
  const r = await db.collection(C.LEDGER).limit(300).get()
  const rows = Array.isArray(r && r.data) ? r.data : []
  const list = rows.map(unwrapDoc).filter(Boolean)
    .filter((d) => String(d._id || '').startsWith(prefix) || String(d.uid) === String(uid))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .slice(0, 100)
  return { ledger: list, _diag: { scanned: rows.length, matched: list.length } }
})

const inviteRecords = wrap(async () => {
  const uid = await requireUid()
  const r = await db.collection(C.INVITES).limit(300).get()
  const rows = Array.isArray(r && r.data) ? r.data : []
  const list = rows.map(unwrapDoc).filter(Boolean)
    .filter((d) => String(d.uid) === String(uid) || String(d._id || '').startsWith(`i_${uid}_`))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .slice(0, 100)
  return { records: list }
})

function handle(action, event, context) {
  if (action === 'checkIn') return checkIn(event, context)
  if (action === 'redeem') return redeem(event, context)
  if (action === 'ledger') return ledger(event, context)
  if (action === 'inviteRecords') return inviteRecords(event, context)
  return { ok: false, code: 'INVALID_PARAM', message: '未知操作' }
}

module.exports = { checkIn, redeem, ledger, inviteRecords, handle }

const { wrap, requireUid, db, _, BizError, todayBeijing, dateKey, getDocOrNull } = require('./util')
const { C, getUser, ensureUserWithWelcome, addPoints } = require('./db')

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

  const dup = await getDocOrNull(C.CHECKIN, key)
  if (dup) throw new BizError('DUPLICATE_CHECKIN', '今日已签到，明天再来吧')

  const risk = await riskCheck(uid, context)
  if (risk.blocked) throw new BizError('RISK_FROZEN', '签到存在异常，已暂时冻结，请联系客服申诉')

  const user = await getUser(uid) || await ensureUserWithWelcome(uid)
  if (!user) throw new BizError('INTERNAL', '用户档案初始化失败，请重试')

  const streak = user.lastCheckDate === yesterdayBeijing() ? (user.streak || 0) + 1 : 1
  const cycle = Math.floor(streak / 7)
  const bonus = streak % 7 === 0 ? Math.min(10 + 5 * (cycle - 1), 30) : 0

  await db.collection(C.CHECKIN).doc(key).set({
    data: { _id: key, uid, date: today, base: 2, bonus, streak, createdAt: new Date().toISOString() },
  })
  await addPoints(uid, 2, '每日签到', '已到账')
  if (bonus > 0) await addPoints(uid, bonus, `连续签到 ${streak} 天奖励`, '已到账')
  await db.collection(C.USERS).doc(uid).update({
    data: { streak, lastCheckDate: today, todayChecked: true, updatedAt: new Date().toISOString() },
  })
  return { streak, base: 2, bonus, total: 2 + bonus }
})

const redeem = wrap(async (event) => {
  const uid = await requireUid()
  const kind = String(event.kind || '')
  const cost = kind === 'pack' ? 30 : kind === 'hd' ? 20 : 0
  if (!cost) throw new BizError('INVALID_PARAM', '未知权益类型')

  const r = await db.collection(C.USERS).where({ uid, points: _.gte(cost) }).update({
    data: { points: _.inc(-cost), updatedAt: new Date().toISOString() },
  })
  if (!(r.updated || 0)) throw new BizError('POINTS_NOT_ENOUGH', '积分不足，可邀请好友获得积分')

  if (kind === 'pack') {
    await db.collection(C.USERS).doc(uid).update({ data: { extraCredits: _.inc(3) } })
    await addPoints(uid, -cost, '兑换额外 3 次合成', '兑换消耗')
  } else {
    await db.collection(C.USERS).doc(uid).update({ data: { hdCredits: _.inc(1) } })
    await addPoints(uid, -cost, '兑换高清效果图输出', '兑换消耗')
  }
  const user = await getUser(uid)
  return { extraCredits: user.extraCredits, hdCredits: user.hdCredits, points: user.points }
})

const ledger = wrap(async () => {
  const uid = await requireUid()
  const r = await db.collection(C.LEDGER).where({ uid }).orderBy('createdAt', 'desc').limit(100).get()
  return { ledger: r.data || [] }
})

const inviteRecords = wrap(async () => {
  const uid = await requireUid()
  const r = await db.collection(C.INVITES).where({ uid }).orderBy('createdAt', 'desc').limit(100).get()
  return { records: r.data || [] }
})

function handle(action, event, context) {
  if (action === 'checkIn') return checkIn(event, context)
  if (action === 'redeem') return redeem(event, context)
  if (action === 'ledger') return ledger(event, context)
  if (action === 'inviteRecords') return inviteRecords(event, context)
  return { ok: false, code: 'INVALID_PARAM', message: '未知操作' }
}

module.exports = { checkIn, redeem, ledger, inviteRecords, handle }

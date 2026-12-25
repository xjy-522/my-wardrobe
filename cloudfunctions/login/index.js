const { wrap, requireUid, app, db, _, todayBeijing, maskPhone } = require('./_common/util')
const { C, getUser, ensureUser, addPoints, publicUser } = require('./_common/db')
const pointsActions = require('./_common/points')

const POINTS_ACTIONS = ['checkIn', 'redeem', 'ledger', 'inviteRecords']

/**
 * 登录 / 注册后初始化：幂等发放新用户 100 积分、绑定一级邀请关系与奖励解锁。
 * 同时承载签到/兑换/积分流水/邀请记录（已验证本函数身份链路可用，避免多函数版本差异）。
 */
const initUser = wrap(async (event) => {
  const uid = await requireUid()
  const info = await app.auth().getUserInfo()
  const phone = String(info && (info.phoneNumber || info.phone) || '')
  const now = new Date().toISOString()
  const today = todayBeijing()

  let user = await getUser(uid)
  if (!user) {
    let invitedBy = ''
    const inviteCode = String(event.inviteCode || '').trim()
    if (inviteCode) {
      const found = await db.collection(C.USERS).where({ inviteCode }).limit(1).get()
      const inviter = found.data && found.data[0]
      if (inviter && inviter.uid !== uid) {
        invitedBy = inviter.uid
        await db.collection(C.INVITES).add({
          data: { uid: invitedBy, inviteeUid: uid, phoneMask: maskPhone(phone), status: '待解锁', createdAt: now },
        })
      }
    }
    user = await ensureUser(uid, phone, '', invitedBy)
    await db.collection(C.LEDGER).add({
      data: { uid, title: '新用户注册', delta: 100, status: '已到账', createdAt: now },
    })
  }

  // 每日免费额度按北京时间自然日重置
  if (user.freeDate !== today) {
    await db.collection(C.USERS).doc(uid).update({ data: { freeDate: today, freeUsed: 0, updatedAt: now } })
    user.freeDate = today
    user.freeUsed = 0
  }

  // 一级邀请奖励解锁：好友完成首个有效动作（授权人像或生成过搭配），邮箱/手机用户均适用
  if (user.invitedBy && user.inviteRewardStatus === '待解锁') {
    const hasLook = await db.collection(C.LOOKS).where({ uid }).limit(1).get()
    if (user.authorized || (hasLook.data && hasLook.data.length)) {
      await db.collection(C.USERS).doc(user.invitedBy).update({
        data: { points: _.inc(50), updatedAt: now },
      })
      await db.collection(C.LEDGER).add({
        data: { uid: user.invitedBy, title: '邀请好友注册并完成验证', delta: 50, status: '已到账', createdAt: now },
      })
      await db.collection(C.INVITES).where({ uid: user.invitedBy, inviteeUid: uid }).update({
        data: { status: '已到账', updatedAt: now },
      })
      await db.collection(C.USERS).doc(uid).update({ data: { inviteRewardStatus: '已到账' } })
      user.inviteRewardStatus = '已到账'
    }
  }

  return publicUser(user)
})

exports.main = async (event, context) => {
  const action = String((event || {}).action || '')
  if (POINTS_ACTIONS.includes(action)) return pointsActions.handle(action, event || {}, context || {})
  return initUser(event, context)
}

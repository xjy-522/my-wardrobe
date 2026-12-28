const { wrap, requireUid, db, _, BizError, todayBeijing, dateKey } = require('./_common/util')
const { C, getUser, updateUser, ensureUserWithWelcome } = require('./_common/db')
const vton = require('./_common/vton')
const { getWeather } = require('./_common/weather')

const OCCASION_FORMAL = { 日常通勤: 2, 客户拜访: 3, 周末休闲: 1, 约会: 2 }

/** MVP 规则搭配：真实衣橱 + 天气温度档 + 场合正式度 + A/B/C 差异化；后续替换为 PRD 加权打分 */
function composeLooks(items, weather, occasion, profile) {
  const formal = OCCASION_FORMAL[occasion] || 2
  const warmTarget = weather.low >= 23 ? 1 : weather.low >= 15 ? 2 : weather.low >= 7 ? 3 : 4
  const tops = items.filter((x) => ['上装', '外套'].includes(x.category))
  const bottoms = items.filter((x) => x.category === '下装')
  const shoes = items.filter((x) => x.category === '鞋子')
  const accs = items.filter((x) => ['首饰', '配饰'].includes(x.category))
  const dresses = items.filter((x) => x.category === '连身装')
  if ((!tops.length && !dresses.length) || !bottoms.length || !shoes.length) {
    throw new BizError('INVALID_PARAM', '衣橱还缺少核心品类（上装/下装/鞋子），请先上传真实单品')
  }
  const pick = (arr, i) => arr[i % arr.length]
  const tagsOf = (v) => Array.isArray(v) ? v : String(v || '').split('|').filter(Boolean)
  const byWarm = (arr) => arr.slice().sort((a, b) => Math.abs((a.warmLevel || 2) - warmTarget) - Math.abs((b.warmLevel || 2) - warmTarget))
  const byOccasion = (arr) => arr.slice().sort((a, b) => Number(tagsOf(b.occasions).includes(occasion)) - Number(tagsOf(a.occasions).includes(occasion)))
  const strategies = [
    { key: 'A', strategy: '偏好优先' },
    { key: 'B', strategy: '天气最优' },
    { key: 'C', strategy: '新鲜感' },
  ]
  return strategies.map((s, i) => {
    const topPool = s.key === 'A' ? byOccasion(tops) : s.key === 'B' ? byWarm(tops) : tops
    const bottomPool = s.key === 'A' ? byOccasion(bottoms) : s.key === 'B' ? byWarm(bottoms) : bottoms
    const top = pick(topPool, s.key === 'B' ? 0 : i)
    const bottom = pick(bottomPool, s.key === 'B' ? 0 : i)
    const shoe = pick(byWarm(shoes), i)
    const acc = accs.length ? pick(accs, i) : null
    const chosen = [top, bottom, shoe, acc].filter(Boolean)
    return {
      key: s.key,
      strategy: s.strategy,
      score: 92 - i * 3,
      headline: `${s.strategy} · ${occasion}`,
      weatherNote: `${weather.low}~${weather.high}℃ ${weather.phenomenon}：推荐保暖等级约 ${warmTarget}；${weather.tip}`,
      occasionNote: `${occasion}（正式度 ${formal}/3）：廓形与配色按场合筛选`,
      highlight: '全部单品来自你的真实衣橱，核心单品本套内不重复',
      items: chosen.map((x) => ({
        id: x._id, name: x.name, category: x.category, color: x.color, fileID: x.fileID,
        reason: `适配${occasion}与当日天气，风格标签 ${tagsOf(x.styles).join('/') || '待补充'}`,
      })),
      tryonStatus: 'processing',
      fallbackFlatLay: chosen.map((x) => x.fileID).filter(Boolean),
    }
  })
}

exports.main = wrap(async (event) => {
  const uid = await requireUid()
  const now = new Date().toISOString()
  const today = todayBeijing()
  const key = dateKey(uid, today)
  const occasion = String(event.occasion || '日常通勤').trim().slice(0, 24)
  const city = String(event.city || '常州').trim()

  const user = await ensureUserWithWelcome(uid)
  if (!user) throw new BizError('INTERNAL', '用户档案初始化失败，请重试')

  const freeRemain = Math.max(0, 3 - (user.freeDate === today ? (user.freeUsed || 0) : 0))
  const extraCredits = user.extraCredits || 0
  if (freeRemain + extraCredits < 3) throw new BizError('QUOTA_EXHAUSTED', '今日合成次数已用完，可用积分兑换更多次数')

  const items = (await db.collection(C.WARDROBE).where({ uid }).limit(500).get()).data || []
  const weather = await getWeather(city)
  const profileDoc = await db.collection(C.PROFILES).where({ uid }).limit(1).get()
  const looks = composeLooks(items, weather, occasion, profileDoc.data && profileDoc.data[0])

  // 扣 3 次：优先免费额度，再扣兑换额度
  const useFree = Math.min(freeRemain, 3)
  const useExtra = 3 - useFree
  await updateUser(uid, {
    freeDate: today,
    freeUsed: (user.freeDate === today ? (user.freeUsed || 0) : 0) + useFree,
    extraCredits: Math.max(0, Number(user.extraCredits || 0) - useExtra),
    updatedAt: now,
  })

  // 第三方合成：失败降级为平铺拼图，并退还失败套数对应的次数（第三方失败不扣次数）
  let charged = 3
  for (const look of looks) {
    const res = await vton.submit({ uid, lookKey: look.key, personFileID: user.fullPhotoFileID, items: look.items })
    if (res.status === 'ready' && res.fileID) {
      look.tryonStatus = 'ready'
      look.tryonFileID = res.fileID
      await db.collection(C.VTON_JOBS).add({
        data: { uid, provider: res.provider, jobId: res.jobId || '', outputFileID: res.fileID, status: 'ready', ms: res.ms || 0, createdAt: now },
      })
    } else {
      look.tryonStatus = 'fallback'
      look.errorCode = res.errorCode || 'VTON_UNAVAILABLE'
      charged -= 1
      await db.collection(C.VTON_JOBS).add({
        data: { uid, provider: res.provider, status: 'fallback', errorCode: look.errorCode, ms: res.ms || 0, createdAt: now },
      })
    }
  }
  if (charged < 3) {
    // 退还失败部分：按免费优先回补，再补回兑换额度
    const refundFree = Math.min(useFree, 3 - charged)
    const refundExtra = (3 - charged) - refundFree
    const after = await getUser(uid)
    await updateUser(uid, {
      freeUsed: Math.max(0, Number(after && after.freeUsed || 0) - refundFree),
      extraCredits: Number(after && after.extraCredits || 0) + refundExtra,
    })
  }

  await db.collection(C.USAGE).add({
    data: { uid, action: 'generateLooks', charged, city, occasion, createdAt: now },
  })
  await db.collection(C.LOOKS).doc(key).set({
    data: { _id: key, uid, date: today, city, occasion, weather, looks, favorites: [], woreKey: '', createdAt: now },
  })
  const after = await getUser(uid)
  return {
    date: today,
    freeRemain: Math.max(0, 3 - (after.freeDate === today ? (after.freeUsed || 0) : 0)),
    looks,
  }
})

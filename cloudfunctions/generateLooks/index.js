const { wrap, requireUid, db, BizError, todayBeijing, dateKey } = require('./_common/util')
const { C, updateUser, ensureUserWithWelcome, scanItemsParallel } = require('./_common/db')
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

  // 与 wardrobe 共用主键 w_<uid>_0000... 并发点查，规避 pgdoc where 不可靠并压缩耗时
  const items = await scanItemsParallel(uid)
  const weather = await getWeather(city, 3000)
  const looks = composeLooks(items, weather, occasion, null)

  // 3 套并发提交第三方合成（单次 fetch 有超时上限），避免串行累计超过云函数 30s 时限
  const results = await Promise.all(looks.map((look) =>
    vton.submit({ uid, lookKey: look.key, personFileID: user.fullPhotoFileID, items: look.items }),
  ))
  let charged = 0
  const jobLogs = []
  looks.forEach((look, i) => {
    const res = results[i]
    if (res.status === 'ready' && res.fileID) {
      charged++
      look.tryonStatus = 'ready'
      look.tryonFileID = res.fileID
      jobLogs.push({
        data: { uid, provider: res.provider, jobId: res.jobId || '', outputFileID: res.fileID, status: 'ready', ms: res.ms || 0, createdAt: now },
      })
    } else {
      look.tryonStatus = 'fallback'
      look.errorCode = res.errorCode || 'VTON_UNAVAILABLE'
      jobLogs.push({
        data: { uid, provider: res.provider, status: 'fallback', errorCode: look.errorCode, ms: res.ms || 0, createdAt: now },
      })
    }
  })

  // 先合成后扣费：第三方失败或函数超时都不会误扣免费次数
  const useFree = Math.min(freeRemain, charged)
  const useExtra = charged - useFree
  const freeUsedNow = (user.freeDate === today ? (user.freeUsed || 0) : 0) + useFree
  const extraNow = Math.max(0, Number(user.extraCredits || 0) - useExtra)
  await Promise.all([
    charged ? updateUser(uid, { freeDate: today, freeUsed: freeUsedNow, extraCredits: extraNow, updatedAt: now }) : Promise.resolve(),
    ...jobLogs.map((log) => db.collection(C.VTON_JOBS).add({ data: log.data })),
    db.collection(C.USAGE).add({ data: { uid, action: 'generateLooks', charged, city, occasion, createdAt: now } }),
    db.collection(C.LOOKS).doc(key).set({
      data: { _id: key, uid, date: today, city, occasion, weather, looks, favorites: [], woreKey: '', createdAt: now },
    }),
  ])
  return {
    date: today,
    freeRemain: Math.max(0, 3 - freeUsedNow),
    looks,
  }
})

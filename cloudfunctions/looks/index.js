const { wrap, requireUid, db, _, BizError, todayBeijing, dateKey, getDocOrNull } = require('./_common/util')
const { C } = require('./_common/db')

/** 当日方案读取、按 A/B/C 单套收藏、按单套记录穿着（不串联其他两套） */
exports.main = wrap(async (event) => {
  const uid = await requireUid()
  const action = String(event.action || 'today')
  const key = dateKey(uid, todayBeijing())
  const doc = await getDocOrNull(C.LOOKS, key)

  if (action === 'today') {
    return {
      looks: doc ? doc.looks : [],
      favorites: doc && doc.favorites ? doc.favorites : [],
      woreKey: doc && doc.woreKey ? doc.woreKey : '',
    }
  }

  if (!doc) throw new BizError('INVALID_PARAM', '今日还没有生成方案')

  if (action === 'favorite') {
    const k = String(event.key || '').toUpperCase()
    if (!['A', 'B', 'C'].includes(k)) throw new BizError('INVALID_PARAM', '无效的套系标识')
    const favs = doc.favorites || []
    const next = favs.includes(k) ? favs.filter((x) => x !== k) : favs.concat(k)
    await db.collection(C.LOOKS).doc(key).update({ data: { favorites: next } })
    return { favorites: next }
  }

  if (action === 'wear') {
    const k = String(event.key || '').toUpperCase()
    const look = (doc.looks || []).find((x) => x.key === k)
    if (!look) throw new BizError('INVALID_PARAM', '未找到该套方案')
    await db.collection(C.LOOKS).doc(key).update({ data: { woreKey: k } })
    const ids = (look.items || []).map((x) => x.id).filter(Boolean)
    if (ids.length) {
      const items = (await db.collection(C.WARDROBE).where({ uid, _id: _.in(ids) }).get()).data || []
      for (const it of items) {
        await db.collection(C.WARDROBE).doc(it._id).update({
          data: { wearCount: Number(it.wearCount || 0) + 1 },
        })
      }
    }
    return { woreKey: k }
  }

  throw new BizError('INVALID_PARAM', '未知操作')
})

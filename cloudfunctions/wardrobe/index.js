const { wrap, requireUid, db, _, BizError, getDocOrNull, randomCode } = require('./_common/util')
const { C, userDocId } = require('./_common/db')

const EDITABLE = ['name', 'category', 'subCategory', 'color', 'warmLevel', 'seasons', 'occasions', 'styles', 'fileID']
const VALID_CATEGORIES = ['上装', '下装', '外套', '连身装', '鞋子', '首饰', '配饰', '待分类']

function itemDocId(uid) {
  return `w_${uid}_${Date.now().toString(36)}_${randomCode(6)}`
}

async function assertOwn(uid, id) {
  const doc = await getDocOrNull(C.WARDROBE, id)
  if (!doc || (String(doc.uid) !== String(uid) && doc.ownerKey !== userDocId(uid))) {
    throw new BizError('FORBIDDEN', '没有权限操作该单品')
  }
  return doc
}

/** 衣橱单品 CRUD；所有读写强制按 uid 隔离 */
exports.main = wrap(async (event) => {
  const uid = await requireUid()
  const action = String(event.action || 'list')
  const now = new Date().toISOString()
  const ownerKey = userDocId(uid)

  if (action === 'list') {
    // pgdoc 对纯数字字符串 uid 的 where 条件匹配不可靠，新增非数字 ownerKey 做主查询，
    // 同时兼容历史无 ownerKey 的数据，合并去重后按创建时间倒序返回
    const merged = new Map()
    try {
      const r = await db.collection(C.WARDROBE).where({ ownerKey }).orderBy('createdAt', 'desc').limit(500).get()
      for (const d of (r.data || [])) merged.set(String(d._id), d)
    } catch (e) {
      console.error('[wardrobe] ownerKey 查询失败', e && e.message)
    }
    try {
      const r2 = await db.collection(C.WARDROBE).where({ uid }).orderBy('createdAt', 'desc').limit(500).get()
      for (const d of (r2.data || [])) merged.set(String(d._id), d)
    } catch (e) {
      console.error('[wardrobe] uid 兼容查询失败', e && e.message)
    }
    const items = [...merged.values()].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    return { items }
  }

  if (action === 'create') {
    const category = VALID_CATEGORIES.includes(event.category) ? event.category : '待分类'
    const _id = itemDocId(uid)
    const data = {
      _id,
      uid,
      ownerKey,
      name: String(event.name || '未命名单品').trim().slice(0, 60),
      category,
      subCategory: String(event.subCategory || ''),
      color: String(event.color || ''),
      warmLevel: Number(event.warmLevel || 2),
      seasons: Array.isArray(event.seasons) ? event.seasons : [],
      occasions: Array.isArray(event.occasions) ? event.occasions : [],
      styles: Array.isArray(event.styles) ? event.styles : [],
      fileID: String(event.fileID || ''),
      wearCount: 0,
      createdAt: now,
      updatedAt: now,
    }
    // 定点写主键，确保创建后立刻可按 _id 回查
    await db.collection(C.WARDROBE).doc(_id).set({ data })
    return { item: data }
  }

  if (action === 'update') {
    const doc = await assertOwn(uid, event.id)
    const patch = {}
    for (const k of EDITABLE) if (event[k] !== undefined) {
      patch[k] = k === 'category' && !VALID_CATEGORIES.includes(event[k]) ? doc.category || '待分类' : event[k]
    }
    patch.updatedAt = now
    await db.collection(C.WARDROBE).doc(doc._id).update({ data: patch })
    return { ok: true }
  }

  if (action === 'delete') {
    const doc = await assertOwn(uid, event.id)
    await db.collection(C.WARDROBE).doc(doc._id).remove()
    return { ok: true }
  }

  throw new BizError('INVALID_PARAM', '未知操作')
})

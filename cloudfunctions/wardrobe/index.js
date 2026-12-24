const { wrap, requireUid, db, _, BizError, getDocOrNull } = require('./_common/util')
const { C } = require('./_common/db')

const EDITABLE = ['name', 'category', 'subCategory', 'color', 'warmLevel', 'seasons', 'occasions', 'styles', 'fileID']

async function assertOwn(uid, id) {
  const doc = await getDocOrNull(C.WARDROBE, id)
  if (!doc || doc.uid !== uid) throw new BizError('FORBIDDEN', '没有权限操作该单品')
  return doc
}

/** 衣橱单品 CRUD；所有读写强制按 uid 隔离 */
exports.main = wrap(async (event) => {
  const uid = await requireUid()
  const action = String(event.action || 'list')
  const now = new Date().toISOString()

  if (action === 'list') {
    const r = await db.collection(C.WARDROBE).where({ uid }).orderBy('createdAt', 'desc').limit(500).get()
    return { items: r.data || [] }
  }

  if (action === 'create') {
    const data = {
      uid,
      name: String(event.name || '未命名单品').trim().slice(0, 60),
      category: String(event.category || '待分类'),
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
    const r = await db.collection(C.WARDROBE).add({ data })
    return { item: { _id: r.id, ...data } }
  }

  if (action === 'update') {
    const doc = await assertOwn(uid, event.id)
    const patch = {}
    for (const k of EDITABLE) if (event[k] !== undefined) patch[k] = event[k]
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

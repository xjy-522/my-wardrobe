const { wrap, requireUid, db, _, BizError, getDocOrNull, randomCode } = require('./_common/util')
const { C, userDocId, getUser } = require('./_common/db')

const EDITABLE = ['name', 'category', 'subCategory', 'color', 'warmLevel', 'seasons', 'occasions', 'styles', 'fileID']
const VALID_CATEGORIES = ['上装', '下装', '外套', '连身装', '鞋子', '首饰', '配饰', '待分类']

function itemDocId(uid) {
  return `w_${uid}_${Date.now().toString(36)}_${randomCode(6)}`
}
function indexDocId(uid) {
  return `widx_${uid}`
}

/** pgdoc 下仅 .doc(id).set() / .get() 稳定可靠，where 与 _.inc 均不可用 */
async function putDoc(collection, id, data) {
  try {
    await db.collection(collection).doc(String(id)).set({ data })
  } catch (e) {
    await db.collection(collection).doc(String(id)).update({ data })
  }
}

async function readIndex(uid) {
  const idx = await getDocOrNull(C.WARDROBE, indexDocId(uid)).catch(() => null)
  const u = await getUser(uid).catch(() => null)
  const ids = new Set()
  if (idx && Array.isArray(idx.ids)) idx.ids.forEach((x) => ids.add(String(x)))
  if (u && Array.isArray(u.wardrobeIds)) u.wardrobeIds.forEach((x) => ids.add(String(x)))
  return { ids: [...ids], hasWidx: Boolean(idx), hasUserIds: Boolean(u && Array.isArray(u.wardrobeIds)) }
}

/** 双写索引：wardrobe_items 内的 widx_ 文档 + users 主档 wardrobeIds，互为兜底 */
async function saveIndex(uid, ids) {
  const clean = [...new Set(ids)]
  const now = new Date().toISOString()
  await putDoc(C.WARDROBE, indexDocId(uid), {
    _id: indexDocId(uid), uid, ownerKey: userDocId(uid), ids: clean, updatedAt: now,
  })
  const u = await getUser(uid)
  if (u) {
    const userKey = String(u._id || userDocId(uid))
    try {
      await db.collection(C.USERS).doc(userKey).set({ data: { ...u, wardrobeIds: clean, updatedAt: now } })
    } catch (e) {
      await db.collection(C.USERS).doc(userKey).update({ data: { wardrobeIds: clean, updatedAt: now } })
    }
  }
}

async function assertOwn(uid, id) {
  const doc = await getDocOrNull(C.WARDROBE, id)
  if (!doc || (String(doc.uid) !== String(uid) && doc.ownerKey !== userDocId(uid))) {
    throw new BizError('FORBIDDEN', '没有权限操作该单品')
  }
  return doc
}

/** 衣橱单品 CRUD；全部使用主键点查/定点写，彻底绕开 pgdoc 的 where 限制 */
exports.main = wrap(async (event) => {
  const uid = await requireUid()
  const action = String(event.action || 'list')
  const now = new Date().toISOString()
  const ownerKey = userDocId(uid)

  if (action === 'list') {
    const { ids, hasWidx, hasUserIds } = await readIndex(uid)
    const docs = await Promise.all(ids.map((id) => getDocOrNull(C.WARDROBE, id).catch(() => null)))
    const items = docs.filter(Boolean).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    return {
      items,
      _diag: { widx: hasWidx, userIds: hasUserIds, indexed: ids.length, found: items.length },
    }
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
    await putDoc(C.WARDROBE, _id, data)
    const { ids } = await readIndex(uid)
    await saveIndex(uid, [...ids, _id])
    return { item: data }
  }

  if (action === 'update') {
    const doc = await assertOwn(uid, event.id)
    const patch = {}
    for (const k of EDITABLE) if (event[k] !== undefined) {
      patch[k] = k === 'category' && !VALID_CATEGORIES.includes(event[k]) ? doc.category || '待分类' : event[k]
    }
    await putDoc(C.WARDROBE, doc._id, { ...doc, ...patch, updatedAt: now })
    return { ok: true }
  }

  if (action === 'delete') {
    const doc = await assertOwn(uid, event.id)
    await db.collection(C.WARDROBE).doc(doc._id).remove()
    const { ids } = await readIndex(uid)
    await saveIndex(uid, ids.filter((id) => id !== doc._id))
    return { ok: true }
  }

  throw new BizError('INVALID_PARAM', '未知操作')
})

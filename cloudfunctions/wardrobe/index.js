const { wrap, requireUid, db, _, BizError, getDocOrNull, randomCode } = require('./_common/util')
const { C, userDocId, getUser, updateUser } = require('./_common/db')

const EDITABLE = ['name', 'category', 'subCategory', 'color', 'warmLevel', 'seasons', 'occasions', 'styles', 'fileID']
const VALID_CATEGORIES = ['上装', '下装', '外套', '连身装', '鞋子', '首饰', '配饰', '待分类']

function itemDocId(uid) {
  return `w_${uid}_${Date.now().toString(36)}_${randomCode(6)}`
}

/**
 * pgdoc 实测：where、_.inc、数组字段写入、对不存在文档的点查均不可靠或很慢；
 * 已验证可靠的是「已存在文档的点查」与「标量字段更新」。
 * 因此把单品 id 列表以 '|' 分隔的字符串存在用户主档（必然存在）的 wardrobeIds 标量字段中，
 * 全程零 where、零数组、零 not-found 探测。
 */
async function getIds(uid) {
  const u = await getUser(uid)
  const raw = String((u && u.wardrobeIds) || '')
  return raw ? raw.split('|').filter(Boolean) : []
}
async function saveIds(uid, ids) {
  const raw = [...new Set(ids)].join('|')
  const now = new Date().toISOString()
  await updateUser(uid, { wardrobeIds: raw, updatedAt: now })
  const u = await getUser(uid)
  if (String((u && u.wardrobeIds) || '') !== raw) {
    const key = String((u && u._id) || userDocId(uid))
    await db.collection(C.USERS).doc(key).set({ data: { ...(u || {}), wardrobeIds: raw, updatedAt: now } })
  }
  return raw
}

async function assertOwn(uid, id) {
  const doc = await getDocOrNull(C.WARDROBE, id)
  if (!doc || (String(doc.uid) !== String(uid) && doc.ownerKey !== userDocId(uid))) {
    throw new BizError('FORBIDDEN', '没有权限操作该单品')
  }
  return doc
}

/** 衣橱单品 CRUD：用户主档字符串索引 + 单品主键定点写读 */
exports.main = wrap(async (event) => {
  const uid = await requireUid()
  const action = String(event.action || 'list')
  const now = new Date().toISOString()
  const ownerKey = userDocId(uid)

  if (action === 'list') {
    const ids = await getIds(uid)
    const docs = await Promise.all(ids.map((id) => getDocOrNull(C.WARDROBE, id).catch(() => null)))
    const items = docs.filter(Boolean).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    return { items, _diag: { indexed: ids.length, found: items.length } }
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
    await db.collection(C.WARDROBE).doc(_id).set({ data })
    const ids = await getIds(uid)
    await saveIds(uid, [...ids, _id])
    const check = await getIds(uid)
    if (!check.includes(_id)) throw new BizError('INTERNAL', '单品索引写入失败，请重试')
    return { item: data, _count: check.length }
  }

  if (action === 'update') {
    const doc = await assertOwn(uid, event.id)
    const patch = {}
    for (const k of EDITABLE) if (event[k] !== undefined) {
      patch[k] = k === 'category' && !VALID_CATEGORIES.includes(event[k]) ? doc.category || '待分类' : event[k]
    }
    await db.collection(C.WARDROBE).doc(doc._id).update({ data: { ...patch, updatedAt: now } })
    return { ok: true }
  }

  if (action === 'delete') {
    const doc = await assertOwn(uid, event.id)
    await db.collection(C.WARDROBE).doc(doc._id).remove()
    await saveIds(uid, (await getIds(uid)).filter((id) => id !== doc._id))
    return { ok: true }
  }

  throw new BizError('INVALID_PARAM', '未知操作')
})

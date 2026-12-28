const { wrap, requireUid, db, _, BizError, getDocOrNull, randomCode } = require('./_common/util')
const { C, userDocId } = require('./_common/db')

const EDITABLE = ['name', 'category', 'subCategory', 'color', 'warmLevel', 'seasons', 'occasions', 'styles', 'fileID']
const VALID_CATEGORIES = ['上装', '下装', '外套', '连身装', '鞋子', '首饰', '配饰', '待分类']
const MAX_SNAPS = 120

function itemDocId(uid) {
  return `w_${uid}_${Date.now().toString(36)}_${randomCode(6)}`
}
function snapId(uid, n) {
  return `wid_${uid}_${String(n).padStart(4, '0')}`
}

/**
 * pgdoc 实测约束：where、_.inc、数组字段、以及「更新已存在文档（含新增字段）」均不可用；
 * 唯一稳定的是「新文档 .doc(id).set() + 已存在文档 .doc(id).get()」。
 * 因此用只追加、不修改的快照文档 wid_<uid>_0000... 保存 id 列表（'|' 分隔的字符串标量）：
 * 每次 create/delete 追加一份新快照，list 顺序点查到末尾取最新快照。
 */
async function readLatestSnapshot(uid) {
  let ids = []
  let n = 0
  while (n < MAX_SNAPS) {
    const d = await getDocOrNull(C.WARDROBE, snapId(uid, n)).catch(() => null)
    if (!d || typeof d.ids !== 'string') break
    ids = d.ids ? d.ids.split('|').filter(Boolean) : []
    n++
  }
  return { ids, next: n }
}

async function appendSnapshot(uid, ids, next) {
  const id = snapId(uid, next)
  const now = new Date().toISOString()
  const value = [...new Set(ids)].join('|')
  await db.collection(C.WARDROBE).doc(id).set({
    data: { _id: id, uid, ownerKey: userDocId(uid), ids: value, createdAt: now },
  })
  const check = await getDocOrNull(C.WARDROBE, id).catch(() => null)
  if (!check || check.ids !== value) {
    throw new BizError('INTERNAL', '单品索引写入失败，请重试')
  }
  return next
}

async function assertOwn(uid, id) {
  const doc = await getDocOrNull(C.WARDROBE, id)
  if (!doc || (String(doc.uid) !== String(uid) && doc.ownerKey !== userDocId(uid))) {
    throw new BizError('FORBIDDEN', '没有权限操作该单品')
  }
  return doc
}

/** 衣橱单品 CRUD：只追加快照索引 + 单品主键定点写读 */
exports.main = wrap(async (event) => {
  const uid = await requireUid()
  const action = String(event.action || 'list')
  const now = new Date().toISOString()
  const ownerKey = userDocId(uid)

  if (action === 'list') {
    const { ids, next } = await readLatestSnapshot(uid)
    const docs = await Promise.all(ids.map((id) => getDocOrNull(C.WARDROBE, id).catch(() => null)))
    const items = docs.filter(Boolean).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    return { items, _diag: { indexed: ids.length, found: items.length, snaps: next } }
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
    const state = await readLatestSnapshot(uid)
    const snap = await appendSnapshot(uid, [...state.ids, _id], state.next)
    return { item: data, _snap: snap }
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
    const state = await readLatestSnapshot(uid)
    await appendSnapshot(uid, state.ids.filter((id) => id !== doc._id), state.next)
    return { ok: true }
  }

  throw new BizError('INVALID_PARAM', '未知操作')
})

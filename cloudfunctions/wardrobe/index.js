const { wrap, requireUid, db, _, BizError, getDocOrNull, randomCode } = require('./_common/util')
const { C, userDocId } = require('./_common/db')

const EDITABLE = ['name', 'category', 'subCategory', 'color', 'warmLevel', 'seasons', 'occasions', 'styles', 'fileID']
const VALID_CATEGORIES = ['上装', '下装', '外套', '连身装', '鞋子', '首饰', '配饰', '待分类']
const BATCH = 16
const MAX_SLOTS = 480

function itemDocId(uid) {
  return `w_${uid}_${Date.now().toString(36)}_${randomCode(6)}`
}
function slotId(uid, n) {
  return `wi_${uid}_${String(n).padStart(4, '0')}`
}

/** 只做新文档定点写入；pgdoc 下 .set() 写新文档 + .doc(id).get() 点查已验证稳定 */
async function putNewDoc(id, data) {
  try {
    await db.collection(C.WARDROBE).doc(String(id)).set({ data })
  } catch (e) {
    const rest = { ...data }
    delete rest._id
    await db.collection(C.WARDROBE).doc(String(id)).update({ data: rest })
  }
}

async function probeSlots(uid, start, count) {
  const arr = Array.from({ length: count }, (_, i) => start + i)
  return Promise.all(arr.map(async (n) => {
    const d = await getDocOrNull(C.WARDROBE, slotId(uid, n)).catch(() => null)
    return { n, doc: d }
  }))
}

/** 找第一个空槽位，写入单品指针；不使用 where / 数组字段 / 已存在文档覆盖 */
async function claimSlot(uid, itemId) {
  for (let start = 0; start < MAX_SLOTS; start += BATCH) {
    const probes = await probeSlots(uid, start, BATCH)
    for (const p of probes) {
      if (!p.doc || !p.doc.itemId) {
        const id = slotId(uid, p.n)
        const now = new Date().toISOString()
        await putNewDoc(id, { _id: id, uid, ownerKey: userDocId(uid), itemId, createdAt: now })
        const check = await getDocOrNull(C.WARDROBE, id).catch(() => null)
        if (check && check.itemId === itemId) return { n: p.n, ok: true }
      }
    }
  }
  return { n: -1, ok: false }
}

async function collectItemIds(uid) {
  const ids = []
  for (let start = 0; start < MAX_SLOTS; start += BATCH) {
    const probes = await probeSlots(uid, start, BATCH)
    let any = false
    for (const p of probes) {
      if (p.doc && p.doc.itemId) { ids.push(String(p.doc.itemId)); any = true }
    }
    if (!any) break
  }
  return ids
}

async function assertOwn(uid, id) {
  const doc = await getDocOrNull(C.WARDROBE, id)
  if (!doc || (String(doc.uid) !== String(uid) && doc.ownerKey !== userDocId(uid))) {
    throw new BizError('FORBIDDEN', '没有权限操作该单品')
  }
  return doc
}

/** 衣橱单品 CRUD；纯主键点查/定点写，绕开 pgdoc 的 where、_.inc 与数组字段更新限制 */
exports.main = wrap(async (event) => {
  const uid = await requireUid()
  const action = String(event.action || 'list')
  const now = new Date().toISOString()
  const ownerKey = userDocId(uid)

  if (action === 'list') {
    const ids = await collectItemIds(uid)
    const docs = await Promise.all(ids.map((id) => getDocOrNull(C.WARDROBE, id).catch(() => null)))
    const items = docs.filter(Boolean).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    return {
      items,
      _diag: { indexed: ids.length, found: items.length },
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
    await putNewDoc(_id, data)
    const slot = await claimSlot(uid, _id)
    if (!slot.ok) throw new BizError('INTERNAL', '索引写入失败，请重试')
    return { item: data, _slot: slot.n }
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
    for (let start = 0; start < MAX_SLOTS; start += BATCH) {
      const probes = await probeSlots(uid, start, BATCH)
      for (const p of probes) {
        if (p.doc && p.doc.itemId === doc._id) {
          await db.collection(C.WARDROBE).doc(slotId(uid, p.n)).remove()
        }
      }
      if (!probes.some((p) => p.doc)) break
    }
    return { ok: true }
  }

  throw new BizError('INVALID_PARAM', '未知操作')
})

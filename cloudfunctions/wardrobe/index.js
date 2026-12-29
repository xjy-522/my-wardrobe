const { wrap, requireUid, db, _, BizError, getDocOrNull } = require('./_common/util')
const { C, userDocId } = require('./_common/db')

const EDITABLE = ['name', 'category', 'subCategory', 'color', 'warmLevel', 'seasons', 'occasions', 'styles', 'fileID']
const VALID_CATEGORIES = ['上装', '下装', '外套', '连身装', '鞋子', '首饰', '配饰', '待分类']
const MAX_ITEMS = 120

/** 单品主键自带连续序号，无需任何额外索引文档 */
function itemId(uid, n) {
  return `w_${uid}_${String(n).padStart(4, '0')}`
}

/**
 * pgdoc 实测：仅「新文档 set」「已存在文档点查」「已存在标量字段 update」稳定；
 * where / _.inc / 数组字段 / 已存在文档新增字段 / 额外索引文档均不可靠。
 * 因此直接以 w_<uid>_0000... 作为单品主键，顺序点查至首个空位即为列表与下一位序号；
 * 删除采用占位文档（category='已删除'），避免空洞导致后续单品不可见。
 */
async function scanItems(uid) {
  const docs = []
  for (let n = 0; n < MAX_ITEMS; n++) {
    const id = itemId(uid, n)
    const d = await getDocOrNull(C.WARDROBE, id).catch(() => null)
    if (!d) break
    if (d.category !== '已删除') docs.push({ ...d, _id: id })
  }
  return docs
}

/**
 * 归属校验以主键前缀为准：pgdoc 会把 18 位纯数字 uid 字段转成数值并丢失精度，
 * 而主键 w_<uid>_0000 始终是非数字字符串，是最可靠的归属依据。
 */
async function assertOwn(uid, id) {
  const doc = await getDocOrNull(C.WARDROBE, id)
  const belongsToId = String(id || '').startsWith(`w_${uid}_`)
  const ownerOk = doc && (String(doc.uid) === String(uid) || doc.ownerKey === userDocId(uid))
  if (!doc || (!belongsToId && !ownerOk)) {
    throw new BizError('FORBIDDEN', '没有权限操作该单品：' + JSON.stringify({
      reqUid: String(uid),
      reqId: String(id || ''),
      prefix: `w_${uid}_`,
      belongsToId,
      ownerOk: Boolean(ownerOk),
      docFound: Boolean(doc),
      docUid: doc && doc.uid,
      docOwnerKey: doc && doc.ownerKey,
    }))
  }
  // 控制台新建的 pgdoc 集合点查结果可能不含 _id 字段，始终以点查使用的主键为准补齐
  return { ...doc, _id: String(targetId || doc._id || '') }
}

/** 衣橱单品 CRUD：无索引文档，连续主键点查 */
exports.main = wrap(async (event) => {
  const uid = await requireUid()
  const action = String(event.action || 'list')
  const now = new Date().toISOString()
  const ownerKey = userDocId(uid)

  if (action === 'list') {
    const items = (await scanItems(uid)).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    return { items, _diag: { found: items.length } }
  }

  if (action === 'create') {
    // 一次顺序点查：记录首个可复用序号（空位或占位删除），遇到首个不存在即停止
    let next = -1
    for (let n = 0; n < MAX_ITEMS; n++) {
      const d = await getDocOrNull(C.WARDROBE, itemId(uid, n)).catch(() => null)
      if (!d) { next = n; break }
      if (d.category === '已删除' && next < 0) next = n
    }
    if (next < 0) throw new BizError('INVALID_PARAM', '衣橱单品已达上限')
    const _id = itemId(uid, next)
    const category = VALID_CATEGORIES.includes(event.category) ? event.category : '待分类'
    const data = {
      _id,
      uid,
      ownerKey,
      name: String(event.name || '未命名单品').trim().slice(0, 60),
      category,
      subCategory: String(event.subCategory || ''),
      color: String(event.color || ''),
      warmLevel: Number(event.warmLevel || 2),
      seasons: Array.isArray(event.seasons) ? event.seasons.join('|') : String(event.seasons || ''),
      occasions: Array.isArray(event.occasions) ? event.occasions.join('|') : String(event.occasions || ''),
      styles: Array.isArray(event.styles) ? event.styles.join('|') : String(event.styles || ''),
      fileID: String(event.fileID || ''),
      wearCount: 0,
      createdAt: now,
      updatedAt: now,
    }
    // 全标量字段写入（pgdoc 对数组字段写入不可靠）；把底层异常与回读结果直接回显，避免盲排
    let setErr = ''
    try {
      await db.collection(C.WARDROBE).doc(_id).set({ data })
    } catch (e) {
      setErr = String((e && e.message) || e)
    }
    if (setErr) throw new BizError('INTERNAL', '单品写入失败：' + setErr)
    const check = await getDocOrNull(C.WARDROBE, _id).catch((e) => ({ __err: String((e && e.message) || e) }))
    if (!check || check.__err) {
      throw new BizError('INTERNAL', '单品写入校验失败：' + JSON.stringify({
        id: _id,
        reason: !check ? 'READ_NULL' : ('READ_ERR:' + check.__err),
        keys: check && !check.__err ? Object.keys(check) : [],
      }))
    }
    // pgdoc 对部分标量字段会做规范化（如纯数字串转数值），只校验文档已落库，不强制 name 完全一致
    return { item: data, _index: next, _diag: { nameMatch: check.name === data.name, gotName: check.name } }
  }

  // 注意：CloudBase V2 运行时会占用 event.id，客户端业务主键统一用 itemId 传递
  const targetId = String(event.itemId || event.id || event._id || '')
  if ((action === 'update' || action === 'delete') && !targetId) {
    throw new BizError('INVALID_PARAM', '缺少单品编号：' + JSON.stringify({ eventKeys: Object.keys(event) }))
  }

  if (action === 'update') {
    const doc = await assertOwn(uid, targetId)
    const patch = {}
    for (const k of EDITABLE) if (event[k] !== undefined) {
      if (k === 'category' && !VALID_CATEGORIES.includes(event[k])) patch[k] = doc.category || '待分类'
      else if (k === 'seasons' || k === 'occasions' || k === 'styles') {
        patch[k] = Array.isArray(event[k]) ? event[k].join('|') : String(event[k] || '')
      } else patch[k] = event[k]
    }
    await db.collection(C.WARDROBE).doc(doc._id).update({ data: { ...patch, updatedAt: now } })
    return { ok: true }
  }

  if (action === 'delete') {
    const doc = await assertOwn(uid, targetId)
    await db.collection(C.WARDROBE).doc(doc._id).update({
      data: { category: '已删除', name: '', fileID: '', updatedAt: now },
    })
    return { ok: true }
  }

  throw new BizError('INVALID_PARAM', '未知操作')
})

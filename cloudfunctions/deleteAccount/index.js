const { wrap, requireUid, db, app } = require('./_common/util')
const { C, userDocId } = require('./_common/db')
const vton = require('./_common/vton')

/** 注销彻底删除：自有数据库集合 + COS 文件 + 第三方侧人像与合成图 */
exports.main = wrap(async () => {
  const uid = await requireUid()

  // 1. 读取需清理的云存储文件清单（含全身照登记）
  const files = (await db.collection(C.FILES).where({ uid }).limit(1000).get()).data || []
  const fileIDs = Array.from(new Set(files.map((f) => f.fileID).filter(Boolean)))

  // 2. 清理全部业务集合（云函数内按 uid 显式约束，不依赖客户端安全规则）
  const collections = [
    C.PROFILES, C.WARDROBE, C.CASES, C.OCCASIONS,
    C.LOOKS, C.LEDGER, C.INVITES, C.CHECKIN, C.USAGE, C.VTON_JOBS, C.FILES,
  ]
  for (const name of collections) {
    await db.collection(name).where({ uid }).remove()
  }

  // 3. 删除 CloudBase 云存储（COS）对象，单次最多 50 个
  for (let i = 0; i < fileIDs.length; i += 50) {
    const batch = fileIDs.slice(i, i + 50)
    try { await app.deleteFile({ fileList: batch }) } catch (e) { console.error('deleteFile', e && e.message) }
  }

  // 4. 清理第三方 VTON 侧托管图片
  const third = await vton.deleteByUser(uid)

  // 5. 最后删除用户主档，积分余额与流水随之清零
  await db.collection(C.USERS).doc(userDocId(uid)).remove().catch(() => {})
  await db.collection(C.USERS).doc(String(uid)).remove().catch(() => {})
  await db.collection(C.USERS).where({ uid }).remove().catch(() => {})

  return { deleted: true, filesRemoved: fileIDs.length, thirdPartyDeleted: third.deleted }
})

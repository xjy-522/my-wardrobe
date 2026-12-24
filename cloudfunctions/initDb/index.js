/**
 * 云端一次性初始化 12 个文档库集合。
 * 部署后在 CloudBase 控制台「云函数 → initDb → 测试」执行即可，
 * 需在函数配置中打开「API Key 设置」注入 CLOUDBASE_APIKEY（云函数 V2 运行时要求）。
 */
const cloud = require('@cloudbase/node-sdk')
const app = cloud.init({
  env: process.env.TCB_ENV || cloud.SYMBOL_CURRENT_ENV || cloud.SYMBOL_DEFAULT_ENV,
  ...(process.env.CLOUDBASE_APIKEY ? { accessKey: process.env.CLOUDBASE_APIKEY } : {}),
})
const db = app.database()

const NAMES = [
  'users',
  'files',
  'user_profiles',
  'wardrobe_items',
  'style_cases',
  'custom_occasions',
  'daily_looks',
  'points_ledger',
  'invite_records',
  'checkin_records',
  'usage_logs',
  'vton_jobs',
]

exports.main = async () => {
  const result = []
  for (const name of NAMES) {
    try {
      await db.createCollection(name)
      result.push(`${name}: created`)
    } catch (e) {
      const msg = String((e && e.message) || '')
      if (msg.includes('already exists') || String((e && e.code) || '').includes('ALREADY')) {
        result.push(`${name}: exists`)
      } else {
        throw e
      }
    }
  }
  return { ok: true, collections: result }
}

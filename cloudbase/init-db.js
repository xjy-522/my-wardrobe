/**
 * 一次性初始化文档库集合：
 *   npm i @cloudbase/node-sdk
 *   TCB_ENV=your-env-id node init-db.js
 * 索引与自定义安全规则按 collections.json / security-rules.json 在控制台配置。
 */
const fs = require('fs')
const path = require('path')
const cloud = require('@cloudbase/node-sdk')

const envId = process.env.TCB_ENV
if (!envId) throw new Error('请设置 TCB_ENV=你的环境ID')

const app = cloud.init({ env: envId })
const db = app.database()
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'collections.json'), 'utf8'))

async function main() {
  for (const c of cfg.collections) {
    try {
      await db.createCollection(c.name)
      console.log('created:', c.name)
    } catch (e) {
      if (String(e && e.message).includes('already exists') || String(e && e.code).includes('ALREADY')) {
        console.log('exists:', c.name)
      } else {
        throw e
      }
    }
  }
  console.log('done. 请按 collections.json 建索引，并按 security-rules.json 配置安全规则。')
}

main().catch((e) => { console.error(e); process.exit(1) })

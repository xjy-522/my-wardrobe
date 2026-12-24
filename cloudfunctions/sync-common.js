/**
 * CloudBase 部署单个云函数时只上传该函数目录，跨目录 require('../common') 会在云端失效。
 * 每次部署前执行本脚本，把 common/*.js 同步到每个函数目录的 _common/ 下。
 * 后续如启用「云函数层」，可改为绑定 Layer 并移除本脚本。
 */
const fs = require('fs')
const path = require('path')

const root = __dirname
const commonDir = path.join(root, 'common')
const files = fs.readdirSync(commonDir).filter((f) => f.endsWith('.js'))

for (const name of fs.readdirSync(root)) {
  const fnDir = path.join(root, name)
  if (!fs.statSync(fnDir).isDirectory() || name === 'common') continue
  if (!fs.existsSync(path.join(fnDir, 'index.js'))) continue
  const target = path.join(fnDir, '_common')
  fs.mkdirSync(target, { recursive: true })
  for (const f of files) {
    fs.copyFileSync(path.join(commonDir, f), path.join(target, f))
  }
  console.log('synced common ->', name)
}

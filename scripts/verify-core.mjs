import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const root = process.cwd()
const iconsDir = join(root, 'src/assets/icons')
const cloudDir = join(root, 'cloudfunctions')
const requiredCloudFunctions = ['family', 'records', 'reminders']
const requiredCollections = ['families', 'family_members', 'invites', 'records', 'reminder_settings', 'reminder_logs', 'user_preferences']

assert.ok(existsSync(iconsDir), '缺少图标目录 src/assets/icons')
const iconFiles = readdirSync(iconsDir).filter(file => /\.(webp|png|jpg|jpeg)$/i.test(file))
assert.ok(iconFiles.length >= 10, '图标数量不足，请确认已应用统一图标资源')

const iconBytes = iconFiles.reduce((total, file) => total + statSync(join(iconsDir, file)).size, 0)
assert.ok(iconBytes <= 200 * 1024, `图标总体积 ${(iconBytes / 1024).toFixed(1)}KB，超过 200KB`)

for (const functionName of requiredCloudFunctions) {
  assert.ok(existsSync(join(cloudDir, functionName, 'index.js')), `缺少云函数 ${functionName}/index.js`)
  assert.ok(existsSync(join(cloudDir, functionName, 'package.json')), `缺少云函数 ${functionName}/package.json`)
}

const deployReadme = readdirSync(cloudDir).includes('README.md')
assert.ok(deployReadme, '缺少 cloudfunctions/README.md 部署说明')
const readme = await import('node:fs').then(fs => fs.readFileSync(join(cloudDir, 'README.md'), 'utf8'))
for (const collection of requiredCollections) {
  assert.ok(readme.includes(collection), `部署说明缺少集合 ${collection}`)
}
assert.ok(readme.includes('TARO_APP_RECORD_REMINDER_TEMPLATE_ID'), '部署说明缺少订阅模板环境变量说明')
assert.ok(existsSync(join(cloudDir, 'reminders', 'config.json')), '缺少 reminders 定时触发器配置')

console.log(`核心校验通过：${iconFiles.length} 个图标，共 ${(iconBytes / 1024).toFixed(1)}KB`)

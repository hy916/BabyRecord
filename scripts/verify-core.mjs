import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

const root = process.cwd()
const iconsDir = join(root, 'src/assets/icons')
const cloudDir = join(root, 'cloudfunctions')
const requiredCloudFunctions = ['family', 'records', 'reminders', 'speech-to-text']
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
const readme = readFileSync(join(cloudDir, 'README.md'), 'utf8')
for (const collection of requiredCollections) {
  assert.ok(readme.includes(collection), `部署说明缺少集合 ${collection}`)
}
assert.ok(readme.includes('TARO_APP_RECORD_REMINDER_TEMPLATE_ID'), '部署说明缺少订阅模板环境变量说明')
assert.ok(existsSync(join(cloudDir, 'reminders', 'config.json')), '缺少 reminders 定时触发器配置')

const recordsSource = readFileSync(join(root, 'src/utils/records.ts'), 'utf8')
const reportSource = readFileSync(join(root, 'src/pages/report/index.tsx'), 'utf8')
const familySource = readFileSync(join(cloudDir, 'family', 'index.js'), 'utf8')
const speechSource = readFileSync(join(cloudDir, 'speech-to-text', 'index.js'), 'utf8')
for (const type of ['medicine', 'vaccine', 'illness']) {
  assert.ok(recordsSource.includes(`'${type}'`), `记录类型缺少 ${type}`)
  assert.ok(reportSource.includes(`key: '${type}'`), `统计报表缺少 ${type}`)
}
assert.ok(!recordsSource.includes("cloudDatabase"), '记录刷新不应绕过云函数直接读取集合')
assert.ok(familySource.includes('async function removeFamilyMember'), '缺少移出家庭成员流程')
assert.ok(familySource.includes('invites.where({ familyId: event.familyId }).remove()'), '移出成员后应废弃旧邀请')
assert.ok(familySource.includes('familyCode: await generateUniqueFamilyCode()'), '移出成员后应轮换家庭号')
assert.ok(speechSource.includes("event: 'speech_asr'"), '语音识别应记录无音频内容的诊断日志')

for (const functionName of requiredCloudFunctions) {
  execFileSync(process.execPath, ['--check', join(cloudDir, functionName, 'index.js')], { stdio: 'pipe' })
}

console.log(`核心校验通过：${iconFiles.length} 个图标，共 ${(iconBytes / 1024).toFixed(1)}KB；已覆盖家庭移出、云端读取与新增记录类型`)

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

const root = process.cwd()
const iconsDir = join(root, 'src/assets/icons')
const cloudDir = join(root, 'cloudfunctions')
const requiredCloudFunctions = ['family', 'records', 'reminders', 'speech-to-text']
const requiredCollections = ['families', 'family_members', 'invites', 'records', 'record_dedupes', 'reminder_settings', 'reminder_logs', 'user_preferences']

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
const indexSource = readFileSync(join(root, 'src/pages/index/index.tsx'), 'utf8')
const indexStyleSource = readFileSync(join(root, 'src/pages/index/index.scss'), 'utf8')
const familySource = readFileSync(join(cloudDir, 'family', 'index.js'), 'utf8')
const recordsFunctionSource = readFileSync(join(cloudDir, 'records', 'index.js'), 'utf8')
const remindersFunctionSource = readFileSync(join(cloudDir, 'reminders', 'index.js'), 'utf8')
const speechSource = readFileSync(join(cloudDir, 'speech-to-text', 'index.js'), 'utf8')
const speechParserSource = readFileSync(join(root, 'src/utils/speech-parser.ts'), 'utf8')
const reminderSource = readFileSync(join(root, 'src/utils/reminder.ts'), 'utf8')
const babySource = readFileSync(join(root, 'src/utils/baby.ts'), 'utf8')
const uiSource = readFileSync(join(root, 'src/components/ui.tsx'), 'utf8')
const foodSource = readFileSync(join(root, 'src/pages/food/index.tsx'), 'utf8')
for (const type of ['medicine', 'vaccine', 'illness']) {
  assert.ok(recordsSource.includes(`'${type}'`), `记录类型缺少 ${type}`)
  assert.ok(reportSource.includes(`key: '${type}'`), `统计报表缺少 ${type}`)
  assert.ok(indexSource.includes(`recordType: '${type}'`), `快捷记录缺少 ${type}`)
}
assert.ok(!recordsSource.includes("cloudDatabase"), '记录刷新不应绕过云函数直接读取集合')
assert.ok(recordsFunctionSource.includes("db.startTransaction()"), '并发记录应使用云端事务去重')
assert.ok(recordsFunctionSource.includes("record_dedupes"), '并发记录应使用幂等键锁')
assert.ok(recordsFunctionSource.includes('async function fetchAll'), '云端记录读取应分页，避免超过 100 条漏读')
assert.ok(recordsFunctionSource.includes('async function removeDedupeByFamily'), '云端清空记录应分页删除幂等锁')
assert.ok(recordsSource.includes('pendingRecordMutationsStorageKey'), '云端记录失败应进入本地待同步队列')
assert.ok(recordsSource.includes('syncPendingRecordMutations'), '读取云端记录前应重试待同步队列')
assert.ok(recordsSource.includes('getPendingRecordMutationCount'), '首页应能显示待同步记录数量')
assert.ok(!recordsSource.includes('.slice(0, 100)'), '本地记录缓存不应静默截断，避免备份丢失历史记录')
assert.ok(familySource.includes('async function removeFamilyMember'), '缺少移出家庭成员流程')
assert.ok(familySource.includes('removeCollectionItems(invites'), '移出成员后应分页废弃旧邀请')
assert.ok(familySource.includes('familyCode: await generateUniqueFamilyCode()'), '移出成员后应轮换家庭号')
assert.ok(familySource.includes('invite.used'), '邀请应检查一次性使用状态')
assert.ok(familySource.includes('usedAt'), '邀请使用后应标记已使用')
assert.ok(familySource.includes('function hasBabyProfile'), '家庭资料同步应避免空资料覆盖')
assert.ok(remindersFunctionSource.includes('recordTimeKey'), '提醒应按记录发生时间查找最近记录')
assert.ok(remindersFunctionSource.includes('allSettings'), '提醒设置读取应分页，避免超过 100 条漏提醒')
assert.ok(speechParserSource.includes('parseRelativeDateWord'), '语音解析应支持昨天、前天、明天等日期词')
assert.ok(speechParserSource.includes('(?:前天|昨天|今天|明天)?'), '语音日期词应与具体时间组合解析')
assert.ok(reminderSource.includes('diaper: false') && reminderSource.includes('sleep: false'), '默认提醒项应只开启已支持的提醒类型')
assert.ok(indexSource.includes('applyJoinedFamily(joined, \'\', role)'), '家庭号加入应应用选择的身份与宝宝资料')
assert.ok(indexStyleSource.includes('quick-panel--columns-4'), '快捷面板应支持四列布局')
assert.ok(indexStyleSource.includes('quick-config-trigger'), '快捷面板应提供底部配置入口')
assert.ok(indexSource.includes('quickActionTypesStorageKey'), '快捷面板应保存已选项目')
assert.ok(indexSource.includes('quickActionColumnsStorageKey'), '快捷面板应保存每行列数')
assert.ok(indexSource.includes('quickActionColumns'), '统计卡片应与快捷面板共用列数配置')
assert.ok(familySource.includes('quickActionTypes'), '快捷面板选择状态应同步到云端')
assert.ok(speechSource.includes("event: 'speech_asr'"), '语音识别应记录无音频内容的诊断日志')
assert.ok(uiSource.includes("mode='date'") && !uiSource.includes('recentDateOptions'), '记录时间应支持任意历史日期补录')
assert.ok(uiSource.includes("speechManager.off('stateChange')"), '离开页面时应清理语音状态监听')
assert.ok(babySource.includes("const requiredBabyFields: Array<keyof StoredBabyInfo> = [\n  'name',\n  'birthday'\n]"), '首次记录只应要求宝宝姓名和出生日期')
assert.ok(foodSource.includes("voiceParams.reaction || ''"), '辅食反应未选择时不应默认写为喜欢')
assert.ok(reportSource.includes('const recentRecords = periodRecords.slice(0, 20)'), '报表仅应截断最近记录列表，不应截断统计')
assert.ok(reportSource.includes('report-insights'), '报表应展示日均、极值和周期对比')
assert.ok(indexSource.includes('stats-action--sync'), '首页应在统计报表行展示记录同步状态')
assert.ok(indexSource.includes("itemList: ['合并到当前记录', '覆盖当前本机数据']"), '导入应支持合并和覆盖模式')
assert.ok(indexSource.includes('record-day-group'), '首页记录应按日期分组展示')
assert.ok(indexSource.includes("recordDisplayModeStorageKey = 'baby-record-display-mode'"), '记录列表展示模式应持久化')
assert.ok(indexSource.includes('compactRecordSummary'), '简约记录模式应按类型展示核心信息')

for (const functionName of requiredCloudFunctions) {
  execFileSync(process.execPath, ['--check', join(cloudDir, functionName, 'index.js')], { stdio: 'pipe' })
}

console.log(`核心校验通过：${iconFiles.length} 个图标，共 ${(iconBytes / 1024).toFixed(1)}KB；已覆盖家庭移出、云端读取与新增记录类型`)

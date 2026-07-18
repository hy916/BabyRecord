import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import ts from 'typescript'
import vm from 'node:vm'

const root = process.cwd()
const iconsDir = join(root, 'src/assets/icons')
const cloudDir = join(root, 'cloudfunctions')
const requiredCloudFunctions = ['family', 'records', 'reminders', 'speech-to-text']
const requiredCollections = ['families', 'family_members', 'family_bindings', 'invites', 'records', 'record_dedupes', 'record_activities', 'reminder_settings', 'reminder_logs', 'speech_rate_limits', 'user_preferences']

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
const speechVocabularySource = readFileSync(join(root, 'src/utils/speech-vocabulary.ts'), 'utf8')
const careSource = readFileSync(join(root, 'src/utils/care.ts'), 'utf8')
const pdfSource = readFileSync(join(root, 'src/utils/pdf.ts'), 'utf8')
const feedingTimerSource = readFileSync(join(root, 'src/utils/feeding-timer.ts'), 'utf8')
const appShareSource = readFileSync(join(root, 'src/utils/app-share.ts'), 'utf8')
const babySource = readFileSync(join(root, 'src/utils/baby.ts'), 'utf8')
const uiSource = readFileSync(join(root, 'src/components/ui.tsx'), 'utf8')
const iconsSource = readFileSync(join(root, 'src/utils/icons.ts'), 'utf8')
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
assert.ok(recordsFunctionSource.includes('async function removeByQuery'), '云端清空记录应分页删除关联数据')
assert.ok(recordsFunctionSource.includes('record_activities'), '协作记录应保留创建、修改和删除审计')
assert.ok(recordsFunctionSource.includes('toHistoricalActivity'), '操作日志应兼容部署前的历史记录')
assert.ok(recordsFunctionSource.includes('nextCursor'), '操作日志分页应使用稳定游标，避免新增日志后翻页错位')
assert.ok(recordsFunctionSource.includes('getRecordsVersion'), '记录轮询应先读取轻量版本号')
assert.ok(recordsFunctionSource.includes('touchFamilyRecordsVersion'), '记录变更后应更新家庭记录版本')
assert.ok(recordsFunctionSource.includes('clientId'), '记录幂等键应使用客户端操作 ID，而非内容')
assert.ok(recordsFunctionSource.includes('expectedUpdatedAt'), '记录编辑和删除应携带版本号避免覆盖')
assert.ok(recordsFunctionSource.includes('assertFamilyOwner'), '清空共享记录必须限制为家庭创建者')
assert.ok(familySource.includes('findRecoverableFamilyId'), '重新安装后应按微信身份恢复已有家庭')
assert.ok(familySource.includes('restoreFamily'), '首次打开时应先恢复云端家庭而不是创建空家庭')
assert.ok(familySource.includes('family_bindings'), '同一微信账号必须使用家庭绑定锁')
assert.ok(familySource.includes('claimFamilyBinding'), '同一微信账号只能原子绑定一个家庭')
assert.ok(familySource.includes('crypto.randomBytes'), '邀请令牌必须使用加密随机数生成')
assert.ok(familySource.includes('async function assertFamilyOwner'), '高风险家庭操作必须校验创建者')
assert.ok(/async function saveCareData \(event, openid\) \{\s+await assertFamilyMember\(event\.familyId, openid\)/.test(familySource), '家庭成员应可维护共享用药计划')
assert.ok(/async function clearCareData \(event, openid\) \{\s+await assertFamilyOwner\(event\.familyId, openid\)/.test(familySource), '清空照护数据必须限制为家庭创建者')
assert.ok(familySource.includes('fetchAllCollectionItems'), '家庭成员列表应完整分页读取')
assert.ok(careSource.includes('syncCareDataToCloud'), '用药计划应支持家庭同步')
assert.ok(careSource.includes('expectedUpdatedAt'), '照护数据保存应携带版本号')
assert.ok(careSource.includes('medicinePlanOverallProgress'), '用药计划应支持总进度统计')
assert.ok(careSource.includes("frequencyMode?: 'daily' | 'interval' | 'as-needed'"), '用药计划应支持每日、按间隔和按需频率')
assert.ok(pdfSource.includes('createChineseTextPdf'), '医生摘要应生成 PDF 文件')
assert.ok(recordsSource.includes('pendingRecordMutationsStorageKey'), '云端记录失败应进入本地待同步队列')
assert.ok(recordsSource.includes('syncPendingRecordMutations'), '读取云端记录前应重试待同步队列')
assert.ok(recordsSource.includes('getPendingRecordMutationCount'), '首页应能显示待同步记录数量')
assert.ok(!recordsSource.includes('.slice(0, 100)'), '本地记录缓存不应静默截断，避免备份丢失历史记录')
assert.ok(familySource.includes('async function removeFamilyMember'), '缺少移出家庭成员流程')
assert.ok(familySource.includes('async function leaveFamily'), '缺少家庭成员自主退出流程')
assert.ok(familySource.includes('async function transferFamilyOwnership'), '创建者应能先转让身份再退出家庭')
assert.ok(familySource.includes('reminderSettings.where({ familyId: event.familyId, openid: member.openid })'), '移出成员后必须清除其云端提醒')
assert.ok(familySource.includes('removeCollectionItems(invites'), '移出成员后应分页废弃旧邀请')
assert.ok(familySource.includes('familyCode: await generateUniqueFamilyCode()'), '移出成员后应轮换家庭号')
assert.ok(familySource.includes('invite.used'), '邀请应检查一次性使用状态')
assert.ok(familySource.includes('usedAt'), '邀请使用后应标记已使用')
assert.ok(familySource.includes('function hasBabyProfile'), '家庭资料同步应避免空资料覆盖')
assert.ok(remindersFunctionSource.includes(".orderBy('date', 'desc')"), '提醒应按记录发生时间查找最近记录')
assert.ok(remindersFunctionSource.includes('claimReminder'), '提醒发送前必须原子占用日志锁')
assert.ok(remindersFunctionSource.includes('isActiveFamilyMember'), '提醒发送前必须确认成员仍在当前家庭')
assert.ok(remindersFunctionSource.includes('consumeReminderSubscription'), '提醒发送后必须消耗对应订阅授权')
assert.ok(remindersFunctionSource.includes('medicinePlanReminderEntries'), '用药计划的时段和间隔应参与提醒调度')
assert.ok(remindersFunctionSource.includes('reminderLogId'), '提醒去重日志必须使用固定 ID')
assert.ok(remindersFunctionSource.includes('cloud.getWXContext()'), '提醒云函数必须拒绝客户端直接调用')
assert.ok(!remindersFunctionSource.includes('event.now'), '提醒云函数不能接受客户端传入的任意触发时间')
assert.ok(remindersFunctionSource.includes('allSettings'), '提醒设置读取应分页，避免超过 100 条漏提醒')
assert.ok(remindersFunctionSource.includes('提醒定时任务完成'), '提醒定时任务应输出执行汇总，便于排查触发与发送状态')
assert.ok(recordsFunctionSource.includes(".orderBy('createdAt', 'desc')"), '记录分页读取应使用稳定排序，避免新增数据时漏读')
assert.ok(speechParserSource.includes('parseRelativeDateWord'), '语音解析应支持昨天、前天、明天等日期词')
assert.ok(speechParserSource.includes('(?:前天|昨天|昨晚|今天|明天)?'), '语音日期词应与具体时间组合解析')
assert.ok(speechParserSource.includes('function parseReminderParams'), '语音解析应支持创建一次性提醒')
assert.ok(speechParserSource.includes('function extractExplicitNote'), '语音解析应只写入明确的备注内容')
assert.ok(!/^\s*params\.note = text\s*$/m.test(speechParserSource), '语音解析不应将完整原句写入备注')
assert.ok(speechParserSource.includes('durationMinutesBeforeOrAfter'), '语音解析应支持半小时、一刻钟和两小时半等时长表达')
assert.ok(speechParserSource.includes('parseCalendarDate'), '语音解析应支持周几和月日表达')
assert.ok(speechParserSource.includes('breastAction'), '语音解析应支持亲喂计时控制指令')
assert.ok(speechParserSource.includes('国际单位|单位|片|包|袋|滴|粒|丸|喷'), '语音解析应支持常见药物剂量单位')
assert.ok(speechVocabularySource.includes('speechVocabularyStorageKey'), '语音词库应可持久化保存')
assert.ok(speechVocabularySource.includes('defaultSpeechVocabulary'), '语音词库应预置常用纠错词')
assert.ok(speechVocabularySource.includes('speechVocabularyDefaultsAppliedStorageKey'), '语音词库默认词应只补充一次，避免覆盖用户编辑')
assert.ok(feedingTimerSource.includes('controlBreastTimer'), '亲喂计时应支持跨页面控制')
assert.ok(speechParserSource.includes("suffix: '前' | '后'"), '语音提醒应支持“3个小时后”这类相对时间')
assert.ok(reminderSource.includes('scheduleOneTimeReminder'), '提醒设置应支持保存一次性提醒')
assert.ok(reminderSource.includes('subscriptionTypes'), '提醒授权应按喂奶和吃药分别保存')
assert.ok(reminderSource.includes('dailyEnabled: current.dailyEnabled'), '一次性提醒不应意外开启每日提醒')
assert.ok(remindersFunctionSource.includes('sendOneTimeReminder'), '云端提醒应发送一次性提醒')
assert.ok(remindersFunctionSource.includes('markOneTimeReminderStatus'), '一次性提醒应记录发送状态')
assert.ok(reminderSource.includes('fetchReminderSettingsFromCloud'), '首页应能刷新云端提醒状态')
assert.ok(indexSource.includes('saveOneTimeReminderEdit'), '首页应支持编辑一次性提醒')
assert.ok(indexSource.includes('removeOneTimeReminder'), '首页应支持删除一次性提醒')
assert.ok(indexSource.includes('one-time-reminder-editor'), '首页应提供一次性提醒的文字编辑入口')
assert.ok(indexSource.includes('startOneTimeReminderCreation'), '首页应支持手动新增文字提醒')
assert.ok(indexSource.includes('openReminderTimeManager'), '提醒项目时间应打开统一管理面板')
assert.ok(!indexSource.includes('one-time-reminder-heading'), '一次性提醒不应再占用独立入口')
assert.ok(reminderSource.includes('diaper: false') && reminderSource.includes('sleep: false'), '默认提醒项应只开启已支持的提醒类型')
assert.ok(!indexSource.includes('joinFamilyByCode'), '家庭号不应再作为加入家庭的凭证')
assert.ok(indexSource.includes('inviteToken'), '家庭加入应使用邀请令牌')
assert.ok(indexSource.includes('familyId: undefined'), '导入记录必须先解绑来源家庭 ID')
assert.ok(indexStyleSource.includes('quick-panel--columns-4'), '快捷面板应支持四列布局')
assert.ok(indexStyleSource.includes('quick-config-trigger'), '快捷面板应提供底部配置入口')
assert.ok(!indexStyleSource.includes('quick-icon--legacy'), '底部快捷图标不应按旧项目放大')
assert.ok(!indexStyleSource.includes('quick-config-chip-icon--legacy'), '快捷配置图标不应按旧项目放大')
assert.ok(iconsSource.includes('recordIconVisualScale'), '记录图标应按真实绘制面积统一视觉尺寸')
assert.ok(indexSource.includes('quickActionTypesStorageKey'), '快捷面板应保存已选项目')
assert.ok(indexSource.includes('quickActionColumnsStorageKey'), '快捷面板应保存每行列数')
assert.ok(indexSource.includes('quickActionColumns'), '统计卡片应与快捷面板共用列数配置')
assert.ok(indexSource.includes('void fetchRecordsFromCloud(family.id).then(nextRecords =>'), '首页回前台时应优先刷新云端记录，避免旧缓存覆盖')
assert.ok(indexSource.includes("title: '宝宝记录 - 轻松记录宝宝成长日常'"), '右上角分享应使用产品文案')
assert.ok(indexSource.includes("'/pages/index/index'"), '右上角分享应回到产品首页或当前邀请路径')
assert.ok(appShareSource.includes("path: '/pages/index/index'"), '业务页面分享应回到产品首页')
assert.ok(familySource.includes('quickActionTypes'), '快捷面板选择状态应同步到云端')
assert.ok(speechSource.includes("event: 'speech_asr'"), '语音识别应记录无音频内容的诊断日志')
assert.ok(speechSource.includes('claimSpeechRequest'), '语音识别应按微信用户限频')
assert.ok(speechSource.includes('speech_rate_limits'), '语音识别限频状态应存于云端集合')
assert.ok(speechSource.includes("require('ws')"), '讯飞语音识别应通过 WebSocket 调用')
assert.ok(speechSource.includes('ASR_PROVIDER_ORDER'), '语音识别服务应支持配置供应商优先级')
assert.ok(uiSource.includes("mode='date'") && !uiSource.includes('recentDateOptions'), '记录时间应支持任意历史日期补录')
assert.ok(uiSource.includes("speechManager.off('stateChange')"), '离开页面时应清理语音状态监听')
assert.ok(uiSource.includes('optionsKey = options.join'), '选择器外部初始值变化时应同步显示')
assert.ok(reportSource.includes('readableSeconds'), '报表应兼容旧版亲喂分钟文本')
assert.ok(babySource.includes("const requiredBabyFields: Array<keyof StoredBabyInfo> = [\n  'name',\n  'birthday'\n]"), '首次记录只应要求宝宝姓名和出生日期')
assert.ok(foodSource.includes("voiceParams.reaction || ''"), '辅食反应未选择时不应默认写为喜欢')
assert.ok(reportSource.includes('const recentRecords = periodRecords.slice(0, 20)'), '报表仅应截断最近记录列表，不应截断统计')
assert.ok(reportSource.includes('report-insights'), '报表应展示日均、极值和周期对比')
assert.ok(indexSource.includes('stats-action--sync'), '首页应在统计报表行展示记录同步状态')
assert.ok(indexSource.includes("itemList: ['合并到当前记录', '覆盖当前本机数据']"), '导入应支持合并和覆盖模式')
assert.ok(indexSource.includes('record-day-group'), '首页记录应按日期分组展示')
assert.ok(indexSource.includes("recordDisplayModeStorageKey = 'baby-record-display-mode'"), '记录列表展示模式应持久化')
assert.ok(indexSource.includes('compactRecordSummary'), '简约记录模式应按类型展示核心信息')
assert.ok(indexSource.includes('操作日志'), '设置页应提供操作日志入口')
assert.ok(indexSource.includes('formatActivityTime(activity.createdAt)'), '操作日志时间应使用统一的易读格式')
assert.ok(indexSource.includes("path: '/pages/growth/index'"), '成长记录应作为可选快捷项目提供')
const medicineSource = readFileSync(join(root, 'src/pages/medicine/index.tsx'), 'utf8')
assert.ok(medicineSource.includes('dailyFrequencyOptions'), '用药计划应提供每日次数选择')
assert.ok(medicineSource.includes('medicinePlanOverallProgress'), '吃药页应展示用药计划总进度')

const recordsModule = { exports: {} }
const transpiledRecords = ts.transpileModule(recordsSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true }
})
vm.runInNewContext(transpiledRecords.outputText, {
  module: recordsModule,
  exports: recordsModule.exports,
  require: (name) => {
    if (name === '@tarojs/taro') return { __esModule: true, default: {} }
    if (name === './cloud') return { callCloudFunction: () => undefined, initCloud: () => false }
    throw new Error(`不支持的 records 依赖：${name}`)
  },
  console
})
const { formatActivityTime } = recordsModule.exports
const activityNow = new Date(2026, 6, 18, 12, 0)
assert.equal(formatActivityTime(new Date(2026, 6, 18, 8, 5).getTime(), activityNow), '今天 08:05', '操作日志应正确显示今天时间')
assert.equal(formatActivityTime(new Date(2026, 6, 17, 23, 15).getTime(), activityNow), '昨天 23:15', '操作日志应正确显示昨天时间')
assert.equal(formatActivityTime(new Date(2026, 5, 30, 9, 6).getTime(), activityNow), '2026年6月30日 09:06', '操作日志应正确显示历史日期')

const storage = new Map()
const offlineRecordsModule = { exports: {} }
vm.runInNewContext(transpiledRecords.outputText, {
  module: offlineRecordsModule,
  exports: offlineRecordsModule.exports,
  require: (name) => {
    if (name === '@tarojs/taro') {
      const taro = {
        getStorageSync: key => storage.get(key),
        setStorageSync: (key, value) => storage.set(key, value)
      }
      return { __esModule: true, default: taro }
    }
    if (name === './cloud') return { callCloudFunction: () => undefined, initCloud: () => false }
    throw new Error(`不支持的 records 依赖：${name}`)
  },
  console
})
const offlineRecord = await offlineRecordsModule.exports.saveRecord({
  type: 'feed', icon: 'x', title: '母乳瓶喂', detail: '60mL', date: '2026-07-18', time: '12:00'
})
assert.equal(offlineRecord.clientId, offlineRecord.id, '离线新记录必须生成稳定客户端幂等 ID')

const parserModule = { exports: {} }
const transpiledParser = ts.transpileModule(speechParserSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true }
})
vm.runInNewContext(transpiledParser.outputText, {
  module: parserModule,
  exports: parserModule.exports,
  require: name => {
    throw new Error(`不支持的语音解析依赖：${name}`)
  },
  console
})
const { parseSpeechCommand } = parserModule.exports
const bottleWithClock = parseSpeechCommand('昨天12点整母乳瓶喂60毫升')
assert.equal(bottleWithClock?.type, 'feed', '母乳瓶喂应识别为喂奶')
assert.equal(bottleWithClock?.params.time, '12:00', '“12点整”应识别为时间')
assert.equal(bottleWithClock?.params.amountMl, '60', '带单位的奶量应优先于时间数字')
const bottleWithoutAmount = parseSpeechCommand('今天12点整母乳瓶喂')
assert.equal(bottleWithoutAmount?.params.amountMl, undefined, '时间数字不能误写为奶量')
const breastTimer = parseSpeechCommand('现在开始左侧母乳亲喂')
assert.equal(breastTimer?.params.breastAction, 'start', '亲喂开始指令应启动计时')
assert.equal(breastTimer?.params.startSide, 'left', '亲喂开始指令应识别左侧')
const manualBreast = parseSpeechCommand('30分钟前母乳亲喂手动记录，左侧15分钟，右侧18分钟')
assert.equal(manualBreast?.params.breastMode, 'manual', '手动亲喂应进入手动记录模式')
assert.equal(manualBreast?.params.leftMinutes, '15', '左侧亲喂时长应正确解析')
assert.equal(manualBreast?.params.rightMinutes, '18', '右侧亲喂时长应正确解析')
const diaperRecord = parseSpeechCommand('现在小便换尿布，大概尿了2次，颜色正常')
assert.equal(diaperRecord?.params.status, 'pee', '小便换尿布应识别为小便记录')
assert.equal(diaperRecord?.params.peeColor, '正常', '尿色正常应写入颜色字段')
assert.equal(diaperRecord?.params.note, '大概尿了2次', '尿了几次应作为备注而非结构字段')
const pumpRecord = parseSpeechCommand('30分钟前左侧吸奶60毫升，右侧吸奶80毫升')
assert.equal(pumpRecord?.type, 'pump', '双侧吸奶应识别为吸奶记录')
assert.equal(pumpRecord?.params.leftMl, '60', '左侧吸奶量应正确解析')
assert.equal(pumpRecord?.params.rightMl, '80', '右侧吸奶量应正确解析')

for (const functionName of requiredCloudFunctions) {
  execFileSync(process.execPath, ['--check', join(cloudDir, functionName, 'index.js')], { stdio: 'pipe' })
}

console.log(`核心校验通过：${iconFiles.length} 个图标，共 ${(iconBytes / 1024).toFixed(1)}KB；已覆盖家庭权限、增量同步、提醒授权与常用语音解析`)

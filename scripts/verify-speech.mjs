import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import vm from 'node:vm'
import { speechCorpus } from './speech-corpus.mjs'

const root = process.cwd()

function loadTypescriptModule (relativePath, requireImpl) {
  const source = readFileSync(join(root, relativePath), 'utf8')
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true
    }
  })
  const module = { exports: {} }
  vm.runInNewContext(transpiled.outputText, {
    module,
    exports: module.exports,
    require: requireImpl,
    console
  })
  return module.exports
}

const parser = loadTypescriptModule('src/utils/speech-parser.ts', name => {
  throw new Error(`speech-parser 不应在运行时加载依赖：${name}`)
})

const fixedNow = { date: '2026-07-24', time: '00:01' }
const voiceDateTime = loadTypescriptModule('src/utils/voice-date-time.ts', name => {
  if (name === './records') return { nowDateTime: () => fixedNow }
  throw new Error(`不支持的 voice-date-time 依赖：${name}`)
})
const voiceRouting = loadTypescriptModule('src/utils/voice-routing.ts', name => {
  throw new Error(`voice-routing 不应加载依赖：${name}`)
})
const preferenceStorage = new Map()
const speechPreferences = loadTypescriptModule('src/utils/speech-preferences.ts', name => {
  if (name === '@tarojs/taro') {
    return {
      __esModule: true,
      default: {
        getStorageSync: key => preferenceStorage.get(key),
        setStorageSync: (key, value) => preferenceStorage.set(key, value)
      }
    }
  }
  throw new Error(`不支持的 speech-preferences 依赖：${name}`)
})

function rawQueryParams (route) {
  const query = route.split('?')[1] || ''
  return Object.fromEntries(query.split('&').filter(Boolean).map(part => {
    const [key, ...rest] = part.split('=')
    return [key, rest.join('=')]
  }))
}

const failures = []
const perType = new Map()
let checkedFields = 0

for (const item of speechCorpus) {
  try {
    const parsed = parser.parseSpeechCommand(item.text)
    assert.ok(parsed, `${item.id}: 未解析出指令`)
    assert.equal(parsed.type, item.expected.type, `${item.id}: 类型错误`)
    perType.set(parsed.type, (perType.get(parsed.type) || 0) + 1)

    for (const [key, expectedValue] of Object.entries(item.expected.params || {})) {
      checkedFields += 1
      assert.equal(parsed.params[key], expectedValue, `${item.id}: 参数 ${key} 错误`)
    }
    for (const key of item.expected.absent || []) {
      checkedFields += 1
      assert.equal(parsed.params[key], undefined, `${item.id}: 参数 ${key} 应为空`)
    }

    const route = parser.buildRouteFromSpeech(parsed)
    assert.ok(route.startsWith(item.expected.type === 'feed' ? '/pages/feed/index' : `/pages/${item.expected.type}/index`), `${item.id}: 路由页面错误`)

    // 模拟真机偶发返回未解码 query 的情况，验证所有值都能完整往返。
    const rawParams = rawQueryParams(route)
    const decodedParams = voiceDateTime.decodeVoiceParams(rawParams)
    for (const [key, value] of Object.entries(parsed.params)) {
      assert.equal(decodedParams[key], value, `${item.id}: 路由参数 ${key} 编解码后不一致`)
    }

    const appliedDateTime = voiceDateTime.dateTimeFromVoiceParams(rawParams)
    if (parsed.params.date) assert.equal(appliedDateTime.date, parsed.params.date, `${item.id}: 页面日期未正确应用`)
    if (parsed.params.time) assert.equal(appliedDateTime.time, parsed.params.time, `${item.id}: 页面时间未正确应用`)
  } catch (error) {
    failures.push(error.message)
  }
}

assert.equal(
  voiceRouting.resolveFeedInitialKind({
    explicitVoiceKind: 'bottle',
    hasUnfinishedBreast: true,
    lastKind: 'formula'
  }),
  'bottle',
  '明确的母乳瓶喂语音必须优先于未完成亲喂计时'
)
assert.equal(
  voiceRouting.resolveFeedInitialKind({
    explicitVoiceKind: 'formula',
    hasUnfinishedBreast: true,
    lastKind: 'breast'
  }),
  'formula',
  '明确的奶粉语音必须优先于缓存状态'
)
assert.equal(speechPreferences.getSpeechConfirmationMode(), 'confirm', '首次使用语音应默认弹出结构化确认')
assert.equal(speechPreferences.shouldShowSpeechReview('confirm', true), true, '每次确认模式必须显示确认弹窗')
assert.equal(speechPreferences.shouldShowSpeechReview('direct', true), false, '直接跳转模式在解析成功后不应显示确认弹窗')
assert.equal(speechPreferences.shouldShowSpeechReview('direct', false), true, '直接跳转模式解析失败时仍须显示纠错弹窗')
speechPreferences.saveSpeechConfirmationMode('direct')
assert.equal(speechPreferences.getSpeechConfirmationMode(), 'direct', '确认模式选择应持久化')

if (failures.length) {
  console.error(`语音语料评测失败 ${failures.length}/${speechCorpus.length}：`)
  for (const failure of failures) console.error(`- ${failure}`)
  process.exitCode = 1
} else {
  const distribution = Array.from(perType.entries()).map(([type, count]) => `${type}:${count}`).join('，')
  console.log(`语音语料评测通过：${speechCorpus.length} 条指令、${checkedFields} 个关键字段；类型分布 ${distribution}`)
}

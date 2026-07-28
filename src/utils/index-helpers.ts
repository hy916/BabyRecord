import { recordIcons } from './icons'
import { pad, type BabyRecord, type RecordType, type StatRange } from './records'
import { feedKindLabel } from './speech-review'
import { type BabyInfo } from './baby'
import { type FamilyInfo, type FamilyBabyInfo } from './family'
import { type OneTimeReminder, type OneTimeReminderDraft } from './reminder'

// 首页模块级纯函数与配置常量的统一归处（原 index.tsx 顶部 ~470 行）。
// 仅被本文件内导出函数使用的内部助手（yesterdayValue / minutesBetween /
// isRecordType / formatCompactDuration / createId / voiceFeedKinds）不导出。

export type QuickAction = {
  title: string
  desc: string
  icon: string
  path: string
  tone: string
  recordType: RecordType
}

export type RecordDisplayMode = 'compact' | 'detail'

export const actionTemplates: QuickAction[] = [
  { title: '记喂奶', desc: '未开始', icon: recordIcons.feed, path: '/pages/feed/index?tab=formula', tone: 'pink', recordType: 'feed' },
  { title: '换尿布', desc: '未开始', icon: recordIcons.diaper, path: '/pages/diaper/index', tone: 'cream', recordType: 'diaper' },
  { title: '记睡眠', desc: '未开始', icon: recordIcons.sleep, path: '/pages/sleep/index', tone: 'blue', recordType: 'sleep' },
  { title: '记吸奶', desc: '未开始', icon: recordIcons.pump, path: '/pages/pump/index', tone: 'purple', recordType: 'pump' },
  { title: '记辅食', desc: '未开始', icon: recordIcons.food, path: '/pages/food/index', tone: 'green', recordType: 'food' },
  { title: '记体温', desc: '未开始', icon: recordIcons.temperature, path: '/pages/temperature/index', tone: 'red', recordType: 'temperature' },
  { title: '记吃药', desc: '未开始', icon: recordIcons.medicine, path: '/pages/medicine/index', tone: 'amber', recordType: 'medicine' },
  { title: '记疫苗', desc: '未开始', icon: recordIcons.vaccine, path: '/pages/vaccine/index', tone: 'teal', recordType: 'vaccine' },
  { title: '记生病', desc: '未开始', icon: recordIcons.illness, path: '/pages/illness/index', tone: 'indigo', recordType: 'illness' },
  { title: '记成长', desc: '未开始', icon: recordIcons.growth, path: '/pages/growth/index', tone: 'green', recordType: 'growth' }
]

export const voiceHints = [
  '例如：今天12点整母乳奶瓶喂养60毫升',
  '例如：刚才小便换尿布，尿色偏黄',
  '例如：从晚上十点睡到凌晨两点',
  '例如：泵奶左右各60CC',
  '例如：耳朵量了三十七点八度',
  '例如：维D3两滴'
]

export const recordTypeLabels: Record<RecordType, string> = {
  feed: '喂奶',
  diaper: '尿布',
  sleep: '睡眠',
  pump: '吸奶',
  food: '辅食',
  temperature: '体温',
  medicine: '吃药',
  vaccine: '疫苗',
  illness: '生病',
  growth: '成长'
}

export const voiceFeedKinds = ['formula', 'breast', 'bottle']
export const voiceFeedKindLabels = voiceFeedKinds.map(feedKindLabel)

export const statRanges: Array<{ key: StatRange, label: string }> = [
  { key: 'today', label: '今日' },
  { key: 'yesterday', label: '昨日' },
  { key: 'all', label: '全部' }
]

export const quickActionOrderStorageKey = 'baby-quick-action-order'
export const quickActionTypesStorageKey = 'baby-quick-action-types'
export const quickActionColumnsStorageKey = 'baby-quick-action-columns'
export const recordDisplayModeStorageKey = 'baby-record-display-mode'
export const genders: BabyInfo['gender'][] = ['男', '女']
export const gestationalWeekOptions = Array.from({ length: 19 }, (_, index) => `${index + 24}周`)
export const gestationalDayOptions = Array.from({ length: 7 }, (_, index) => `${index}天`)
export const deliveryTypes: BabyInfo['deliveryType'][] = ['顺产', '剖腹产']
export const familyRoles = ['爸爸', '妈妈', '爷爷奶奶', '外公外婆', '其他家人']
export const caregiverRoles = ['爸爸', '妈妈', '爷爷', '奶奶', '外公', '外婆', '其他']
export const reminderRecordTypes: OneTimeReminder['type'][] = ['feed', 'medicine']
export const defaultQuickActionOrder = actionTemplates.map(item => item.recordType)
export const defaultQuickActionTypes = defaultQuickActionOrder.slice(0, 6)

export function createDefaultBaby (): BabyInfo {
  return {
    name: '',
    gender: '',
    birthday: '',
    birthTime: '',
    birthWeight: '',
    birthLength: '',
    gestationalWeeks: '',
    gestationalDays: '',
    deliveryType: '',
    caregiverRole: ''
  }
}

export function toFamilyBabyInfo (baby: BabyInfo): FamilyBabyInfo {
  const { caregiverRole, ...babyInfo } = baby
  return babyInfo
}

function createId (prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
}

export function createDefaultFamily (babyName = ''): FamilyInfo {
  const createdAt = Date.now()
  return {
    id: createId('family'),
    babyName,
    createdAt,
    cloudReady: false,
    members: [
      {
        id: createId('member'),
        name: '我',
        role: '家人',
        joinedAt: createdAt,
        isOwner: true,
        isSelf: true
      }
    ]
  }
}

export function oneTimeReminderDraftFrom (reminder: OneTimeReminder): OneTimeReminderDraft {
  const scheduledAt = new Date(reminder.scheduledAt)
  return {
    id: reminder.id,
    type: reminder.type,
    title: reminder.title,
    date: `${scheduledAt.getFullYear()}-${pad(scheduledAt.getMonth() + 1)}-${pad(scheduledAt.getDate())}`,
    time: `${pad(scheduledAt.getHours())}:${pad(scheduledAt.getMinutes())}`
  }
}

export function scheduledAtFromDraft (draft: OneTimeReminderDraft) {
  const [year, month, day] = draft.date.split('-').map(Number)
  const [hour, minute] = draft.time.split(':').map(Number)
  if (![year, month, day, hour, minute].every(Number.isFinite)) return Number.NaN
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime()
}

export function normalizeQuickActionOrder (saved?: unknown): RecordType[] {
  const order = Array.isArray(saved) ? saved : []
  const validOrder = order.reduce<RecordType[]>((result, type) => {
    if (defaultQuickActionOrder.includes(type as RecordType) && !result.includes(type as RecordType)) {
      result.push(type as RecordType)
    }
    return result
  }, [])
  return [
    ...validOrder,
    ...defaultQuickActionOrder.filter(type => !validOrder.includes(type))
  ]
}

export function normalizeQuickActionTypes (saved: unknown, order: RecordType[]): RecordType[] {
  if (!Array.isArray(saved)) return defaultQuickActionTypes.filter(type => order.includes(type))
  const selected = saved.reduce<RecordType[]>((result, type) => {
    if (order.includes(type as RecordType) && !result.includes(type as RecordType)) result.push(type as RecordType)
    return result
  }, [])
  return selected.length > 0 ? selected : [order[0]]
}

export function normalizeQuickActionColumns (saved: unknown): 3 | 4 {
  return saved === 4 ? 4 : 3
}

export function moveQuickAction (order: RecordType[], fromType: RecordType, toType: RecordType) {
  const fromIndex = order.indexOf(fromType)
  const toIndex = order.indexOf(toType)
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return order

  const next = [...order]
  const [moved] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, moved)
  return next
}

export function todayValue () {
  const now = new Date()
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function yesterdayValue () {
  const now = new Date()
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  return `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}`
}

export function decodeQueryValue (value?: string) {
  if (!value) return ''
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function calcAge (birthday: string, birthTime = '00:00') {
  if (!birthday) return '出生日期未填写'
  const birth = new Date(`${birthday}T${birthTime || '00:00'}:00`)
  const now = new Date()
  if (Number.isNaN(birth.getTime()) || birth > now) return '0个月0天'

  let months = (now.getFullYear() - birth.getFullYear()) * 12 + now.getMonth() - birth.getMonth()
  let anchor = new Date(birth)
  anchor.setMonth(birth.getMonth() + months)

  if (anchor > now) {
    months -= 1
    anchor = new Date(birth)
    anchor.setMonth(birth.getMonth() + months)
  }

  const dayMs = 24 * 60 * 60 * 1000
  const days = Math.max(0, Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate()).getTime()) / dayMs))

  return `${months}个月${days}天`
}

export function recordsByRange (records: BabyRecord[], range: StatRange) {
  if (range === 'all') return records
  const target = range === 'today' ? todayValue() : yesterdayValue()
  return records.filter(record => record.date === target)
}

export function sumMl (records: BabyRecord[]) {
  return records.reduce((total, record) => {
    const metaMl = Number(record.meta?.amountMl || record.meta?.totalMl || 0)
    if (metaMl > 0) return total + metaMl
    const matches = record.detail.matchAll(/(\d+(?:\.\d+)?)\s*mL/g)
    return total + Array.from(matches).reduce((sum, match) => sum + Number(match[1]), 0)
  }, 0)
}

export function sumFoodGram (records: BabyRecord[]) {
  return records.reduce((total, record) => {
    if (record.meta?.unit === '克 (g)' || record.meta?.unit === 'g') {
      return total + Number(record.meta.amount || 0)
    }
    const match = record.detail.match(/(\d+(?:\.\d+)?)\s*(?:克|g)/)
    return total + (match ? Number(match[1]) : 0)
  }, 0)
}

function minutesBetween (start: string, end: string) {
  const [startHour, startMinute] = start.split(':').map(Number)
  const [endHour, endMinute] = end.split(':').map(Number)
  const startTotal = startHour * 60 + startMinute
  let endTotal = endHour * 60 + endMinute
  if (endTotal < startTotal) endTotal += 24 * 60
  return Math.max(0, endTotal - startTotal)
}

export function sumSleepMinutes (records: BabyRecord[]) {
  return records.reduce((total, record) => {
    const startTime = String(record.meta?.sleepStartTime || '')
    const endTime = String(record.meta?.sleepEndTime || '')
    if (startTime && endTime) return total + minutesBetween(startTime, endTime)
    const match = record.detail.match(/(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})/)
    return total + (match ? minutesBetween(match[1], match[2]) : 0)
  }, 0)
}

export function formatMinutes (minutes: number) {
  const hours = Math.floor(minutes / 60)
  const remainMinutes = minutes % 60
  return `${hours}小时${remainMinutes}分钟`
}

export function diaperBreakdown (records: BabyRecord[]) {
  return records.reduce(
    (summary, record) => {
      const status = record.meta?.diaperStatus
      if (status === 'both' || record.detail.includes('小便+大便')) {
        summary.mixed += 1
      } else if (status === 'pee' || record.detail.includes('小便')) {
        summary.pee += 1
      } else if (status === 'stool' || record.detail.includes('大便')) {
        summary.stool += 1
      }
      return summary
    },
    { pee: 0, stool: 0, mixed: 0 }
  )
}

export function safeJsonParse (value: string) {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

function isRecordType (type: unknown): type is RecordType {
  return defaultQuickActionOrder.includes(type as RecordType)
}

export function normalizeRecordDisplayMode (value: unknown): RecordDisplayMode {
  return value === 'compact' ? 'compact' : 'detail'
}

function formatCompactDuration (seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const remainSeconds = seconds % 60
  return `${minutes}分钟${remainSeconds > 0 ? `${remainSeconds}秒` : ''}`
}

export function compactRecordSummary (record: BabyRecord) {
  const detailParts = record.detail.split(' · ')
  const fallback = detailParts[0] || record.detail || '已记录'
  const separator = ' · '

  switch (record.type) {
    case 'feed': {
      const feedKind = String(record.meta?.feedKind || '')
      if (feedKind === 'breast' || record.title.includes('亲喂')) {
        const totalSeconds = Number(record.meta?.totalSeconds || 0)
        const matched = record.detail.match(/总时长(\d+)(?:分|分钟)(?:(\d+)秒)?/)
        const fallbackSeconds = matched ? Number(matched[1]) * 60 + Number(matched[2] || 0) : 0
        return `${record.title}${separator}总时长${formatCompactDuration(totalSeconds || fallbackSeconds)}`
      }
      const amount = Number(record.meta?.amountMl || 0)
      return `${record.title}${separator}${amount > 0 ? `${amount}mL` : fallback}`
    }
    case 'diaper': {
      const status = String(record.meta?.diaperStatus || '')
      const label = ({ pee: '小便', stool: '大便', both: '小便+大便', dry: '干爽' } as Record<string, string>)[status] || fallback
      return `换尿布${separator}${label}`
    }
    case 'sleep': {
      const start = String(record.meta?.sleepStartTime || '')
      const end = String(record.meta?.sleepEndTime || '')
      if (!end) return `睡眠${separator}进行中`
      const [startHour, startMinute] = start.split(':').map(Number)
      const [endHour, endMinute] = end.split(':').map(Number)
      if (Number.isFinite(startHour) && Number.isFinite(startMinute) && Number.isFinite(endHour) && Number.isFinite(endMinute)) {
        let minutes = endHour * 60 + endMinute - startHour * 60 - startMinute
        if (minutes < 0) minutes += 24 * 60
        return `睡眠${separator}${formatMinutes(minutes)}`
      }
      return `睡眠${separator}${fallback}`
    }
    case 'pump': {
      const total = Number(record.meta?.totalMl || 0)
      return `吸奶${separator}总量${total > 0 ? `${total}mL` : fallback}`
    }
    case 'food': {
      const type = String(record.meta?.foodType || fallback)
      const amount = Number(record.meta?.amount || 0)
      const unit = String(record.meta?.unit || '')
      return `辅食${separator}${type}${amount > 0 ? ` ${amount}${unit}` : ''}`
    }
    case 'temperature': {
      const temperature = Number(record.meta?.temperature || 0)
      const part = String(record.meta?.part || '')
      return `体温${separator}${temperature > 0 ? `${temperature.toFixed(1)}°C` : fallback}${part ? `（${part}）` : ''}`
    }
    case 'medicine': {
      const name = String(record.meta?.name || fallback)
      const dosage = Number(record.meta?.dosage || 0)
      const unit = String(record.meta?.unit || '')
      return `吃药${separator}${name}${dosage > 0 ? ` ${dosage}${unit}` : ''}`
    }
    case 'vaccine': {
      const name = String(record.meta?.vaccineName || fallback)
      const dose = String(record.meta?.dose || '')
      return `疫苗${separator}${name}${dose ? ` ${dose}` : ''}`
    }
    case 'illness': {
      const symptom = String(record.meta?.symptom || fallback)
      const severity = String(record.meta?.severity || '')
      return `生病${separator}${symptom}${severity ? `（${severity}）` : ''}`
    }
    case 'growth': {
      return `成长${separator}${record.detail || fallback}`
    }
  }
}

export function normalizeImportedRecords (value: unknown): BabyRecord[] {
  if (!Array.isArray(value)) return []

  return value.reduce<BabyRecord[]>((result, record) => {
    const item = record as Partial<BabyRecord>
    if (!isRecordType(item.type) || !item.title || !item.detail || !item.date || !item.time) return result
    result.push({
      id: item.id || createId('record'),
      type: item.type,
      icon: item.icon || actionTemplates.find(template => template.recordType === item.type)?.icon || '•',
      title: item.title,
      detail: item.detail,
      date: item.date,
      time: item.time,
      meta: item.meta,
      note: item.note,
      // A backup is data, not a cross-account family credential. It is rebound after import.
      familyId: undefined,
      clientId: item.clientId || item.id || createId('record-client'),
      authorName: item.authorName,
      authorRole: item.authorRole,
      createdAt: Number(item.createdAt) || Date.now(),
      updatedAt: item.updatedAt ? Number(item.updatedAt) : undefined
    })
    return result
  }, [])
}

export function recordMergeKey (record: BabyRecord) {
  return record.id || `${record.type}|${record.date}|${record.time}|${record.title}|${record.detail}`
}

export function mergeRecords (current: BabyRecord[], imported: BabyRecord[]) {
  const records = new Map(current.map(record => [recordMergeKey(record), record]))
  for (const record of imported) {
    const key = recordMergeKey(record)
    const existing = records.get(key)
    if (!existing || (record.updatedAt || record.createdAt) > (existing.updatedAt || existing.createdAt)) {
      records.set(key, record)
    }
  }
  return [...records.values()].sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`) || b.createdAt - a.createdAt)
}

export function importedRecordRange (records: BabyRecord[]) {
  if (records.length === 0) return '无有效记录'
  const dates = records.map(record => record.date).sort()
  return dates[0] === dates[dates.length - 1] ? dates[0] : `${dates[0]} 至 ${dates[dates.length - 1]}`
}

export function normalizeImportedBaby (value: unknown): BabyInfo {
  const item = value as Partial<BabyInfo> | undefined
  return {
    ...createDefaultBaby(),
    ...(item || {}),
    name: item?.name || '',
    gender: item?.gender === '男' || item?.gender === '女' ? item.gender : '',
    deliveryType: item?.deliveryType === '顺产' || item?.deliveryType === '剖腹产' ? item.deliveryType : '',
    caregiverRole: item?.caregiverRole || ''
  }
}

export function normalizeImportedFamily (value: unknown, babyName: string): FamilyInfo {
  const item = value as Partial<FamilyInfo> | undefined
  const fallback = createDefaultFamily(babyName)
  return {
    // Never restore a source account's family id or members into this account.
    id: fallback.id,
    babyName: item?.babyName || babyName,
    createdAt: fallback.createdAt,
    cloudReady: false,
    members: fallback.members
  }
}

export function familyJoinErrorMessage (error: unknown, fallback: string) {
  return String(error).includes('一个微信账号只能创建或加入一个家庭')
    ? '当前微信已绑定一个家庭，不能再创建或加入其他家庭。'
    : fallback
}

export function displayFamilyMemberName (member: FamilyInfo['members'][number]) {
  if (member.isSelf) return '我'
  return member.name && member.name !== '我' ? member.name : member.role || '家人'
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Image, Input, Picker, ScrollView, Switch, Text, Textarea, View } from '@tarojs/components'
import Taro, { useDidShow, useLoad, useShareAppMessage, useShareTimeline } from '@tarojs/taro'
import { babyStorageKey, isBabyInfoComplete } from '../../utils/baby'
import { cacheFamily, createFamilyInvite, ensureCloudFamily, familyStorageKey, fetchCloudQuickActionConfig, joinFamilyByInvite, leaveCloudFamily, removeCloudFamilyMember, restoreCloudFamily, syncQuickActionConfigToCloud, transferCloudFamilyOwnership, updateCloudFamilyBaby, updateCloudFamilyMemberRole, type FamilyBabyInfo, type FamilyInfo } from '../../utils/family'
import { appIcons, iconForRecordType, recordIcons, recordIconVisualScale } from '../../utils/icons'
import { lastMutatedRecordStorageKey, routeForRecordEdit } from '../../utils/record-edit'
import { ReminderSettings, clearCloudReminderSettings, createDefaultReminderSettings, fetchReminderSettingsFromCloud, getReminderSettings, grantReminderSubscriptions, normalizeReminderSettings, reminderStorageKey, requestReminderSubscription, saveReminderSettings, scheduleOneTimeReminder, syncReminderSettingsToCloud, type OneTimeReminder } from '../../utils/reminder'
import { adoptUnassignedRecordsForFamily, BabyRecord, RecordActivity, RecordType, clearPendingRecordMutationsForFamily, currentTimeValue, fetchRecordActivitiesFromCloud, fetchRecordsFromCloud, formatActivityTime, formatDateLabel, getLastRecordCloudError, getPendingRecordMutationCount, getRecords, pad, recordsStorageKey, relativeRecordLabel, removeAllRecordsForFamily, retryPendingRecordMutations, watchFamilyRecords } from '../../utils/records'
import { generateQrMatrix } from '../../utils/qrcode'
import { type SpeechResult, type SpeechState } from '../../utils/speech'
import { parseSpeechCommand, buildRouteFromSpeech } from '../../utils/speech-parser'
import { getSpeechVocabulary, saveSpeechVocabulary, speechVocabularyFromText, speechVocabularyToText, type SpeechVocabularyEntry } from '../../utils/speech-vocabulary'
import { createChineseTextPdf } from '../../utils/pdf'
import { careDataStorageKey, clearCareDataFromCloud } from '../../utils/care'
import { breastTimerStorageKey } from '../../utils/feeding-timer'
import { Tabs, VoiceFab } from '../../components/ui'
import './index.scss'

type QuickAction = {
  title: string
  desc: string
  icon: string
  path: string
  tone: string
  recordType: RecordType
}

const actionTemplates: QuickAction[] = [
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

const voiceHints = [
  '例如：今天12点整母乳奶瓶喂养60毫升',
  '例如：刚才小便换尿布，尿色偏黄',
  '例如：从晚上十点睡到凌晨两点',
  '例如：泵奶左右各60CC',
  '例如：耳朵量了三十七点八度',
  '例如：维D3两滴'
]

const recordTypeLabels: Record<RecordType, string> = {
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

type BabyInfo = {
  name: string
  gender: '' | '男' | '女'
  birthday: string
  birthTime: string
  birthWeight: string
  birthLength: string
  gestationalWeeks: string
  gestationalDays: string
  deliveryType: '' | '顺产' | '剖腹产'
  caregiverRole: string
}

type QuickGridRect = {
  left: number
  top: number
  width: number
  height: number
}

type BabyDataPackage = {
  app: 'BabyRecord'
  version: 1
  exportedAt: number
  baby: BabyInfo
  family: FamilyInfo
  reminderSettings: ReminderSettings
  quickActionOrder: RecordType[]
  quickActionTypes?: RecordType[]
  quickActionColumns?: 3 | 4
  records: BabyRecord[]
}

type StatRange = 'today' | 'yesterday' | 'all'
type RecordDisplayMode = 'compact' | 'detail'

type OneTimeReminderDraft = {
  id: string
  type: OneTimeReminder['type']
  title: string
  date: string
  time: string
}

type VoiceReview = {
  text: string
  correctionFrom: string
  correctionTo: string
}

const statRanges: Array<{ key: StatRange, label: string }> = [
  { key: 'today', label: '今日' },
  { key: 'yesterday', label: '昨日' },
  { key: 'all', label: '全部' }
]

const quickActionOrderStorageKey = 'baby-quick-action-order'
const quickActionTypesStorageKey = 'baby-quick-action-types'
const quickActionColumnsStorageKey = 'baby-quick-action-columns'
const recordDisplayModeStorageKey = 'baby-record-display-mode'
const genders: BabyInfo['gender'][] = ['男', '女']
const gestationalWeekOptions = Array.from({ length: 19 }, (_, index) => `${index + 24}周`)
const gestationalDayOptions = Array.from({ length: 7 }, (_, index) => `${index}天`)
const deliveryTypes: BabyInfo['deliveryType'][] = ['顺产', '剖腹产']
const familyRoles = ['爸爸', '妈妈', '爷爷奶奶', '外公外婆', '其他家人']
const caregiverRoles = ['爸爸', '妈妈', '爷爷', '奶奶', '外公', '外婆', '其他']
const reminderRecordTypes: OneTimeReminder['type'][] = ['feed', 'medicine']
const defaultQuickActionOrder = actionTemplates.map(item => item.recordType)
const defaultQuickActionTypes = defaultQuickActionOrder.slice(0, 6)

function createDefaultBaby (): BabyInfo {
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

function toFamilyBabyInfo (baby: BabyInfo): FamilyBabyInfo {
  const { caregiverRole, ...babyInfo } = baby
  return babyInfo
}

function createId (prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
}

function createDefaultFamily (babyName = ''): FamilyInfo {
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

function oneTimeReminderDraftFrom (reminder: OneTimeReminder): OneTimeReminderDraft {
  const scheduledAt = new Date(reminder.scheduledAt)
  return {
    id: reminder.id,
    type: reminder.type,
    title: reminder.title,
    date: `${scheduledAt.getFullYear()}-${pad(scheduledAt.getMonth() + 1)}-${pad(scheduledAt.getDate())}`,
    time: `${pad(scheduledAt.getHours())}:${pad(scheduledAt.getMinutes())}`
  }
}

function scheduledAtFromDraft (draft: OneTimeReminderDraft) {
  const [year, month, day] = draft.date.split('-').map(Number)
  const [hour, minute] = draft.time.split(':').map(Number)
  if (![year, month, day, hour, minute].every(Number.isFinite)) return Number.NaN
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime()
}

function normalizeQuickActionOrder (saved?: unknown): RecordType[] {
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

function normalizeQuickActionTypes (saved: unknown, order: RecordType[]): RecordType[] {
  if (!Array.isArray(saved)) return defaultQuickActionTypes.filter(type => order.includes(type))
  const selected = saved.reduce<RecordType[]>((result, type) => {
    if (order.includes(type as RecordType) && !result.includes(type as RecordType)) result.push(type as RecordType)
    return result
  }, [])
  return selected.length > 0 ? selected : [order[0]]
}

function normalizeQuickActionColumns (saved: unknown): 3 | 4 {
  return saved === 4 ? 4 : 3
}

function moveQuickAction (order: RecordType[], fromType: RecordType, toType: RecordType) {
  const fromIndex = order.indexOf(fromType)
  const toIndex = order.indexOf(toType)
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return order

  const next = [...order]
  const [moved] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, moved)
  return next
}

function openPage (path: string) {
  Taro.navigateTo({ url: path })
}

function todayValue () {
  const now = new Date()
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function decodeQueryValue (value?: string) {
  if (!value) return ''
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function calcAge (birthday: string, birthTime = '00:00') {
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

function yesterdayValue () {
  const now = new Date()
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  return `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}`
}

function recordsByRange (records: BabyRecord[], range: StatRange) {
  if (range === 'all') return records
  const target = range === 'today' ? todayValue() : yesterdayValue()
  return records.filter(record => record.date === target)
}

function sumMl (records: BabyRecord[]) {
  return records.reduce((total, record) => {
    const metaMl = Number(record.meta?.amountMl || record.meta?.totalMl || 0)
    if (metaMl > 0) return total + metaMl
    const matches = record.detail.matchAll(/(\d+(?:\.\d+)?)\s*mL/g)
    return total + Array.from(matches).reduce((sum, match) => sum + Number(match[1]), 0)
  }, 0)
}

function sumFoodGram (records: BabyRecord[]) {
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

function sumSleepMinutes (records: BabyRecord[]) {
  return records.reduce((total, record) => {
    const startTime = String(record.meta?.sleepStartTime || '')
    const endTime = String(record.meta?.sleepEndTime || '')
    if (startTime && endTime) return total + minutesBetween(startTime, endTime)
    const match = record.detail.match(/(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})/)
    return total + (match ? minutesBetween(match[1], match[2]) : 0)
  }, 0)
}

function formatMinutes (minutes: number) {
  const hours = Math.floor(minutes / 60)
  const remainMinutes = minutes % 60
  return `${hours}小时${remainMinutes}分钟`
}

function diaperBreakdown (records: BabyRecord[]) {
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

function safeJsonParse (value: string) {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

function isRecordType (type: unknown): type is RecordType {
  return defaultQuickActionOrder.includes(type as RecordType)
}

function normalizeRecordDisplayMode (value: unknown): RecordDisplayMode {
  return value === 'compact' ? 'compact' : 'detail'
}

function formatCompactDuration (seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const remainSeconds = seconds % 60
  return `${minutes}分钟${remainSeconds > 0 ? `${remainSeconds}秒` : ''}`
}

function compactRecordSummary (record: BabyRecord) {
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

function normalizeImportedRecords (value: unknown): BabyRecord[] {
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

function recordMergeKey (record: BabyRecord) {
  return record.id || `${record.type}|${record.date}|${record.time}|${record.title}|${record.detail}`
}

function mergeRecords (current: BabyRecord[], imported: BabyRecord[]) {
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

function importedRecordRange (records: BabyRecord[]) {
  if (records.length === 0) return '无有效记录'
  const dates = records.map(record => record.date).sort()
  return dates[0] === dates[dates.length - 1] ? dates[0] : `${dates[0]} 至 ${dates[dates.length - 1]}`
}

function normalizeImportedBaby (value: unknown): BabyInfo {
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

function normalizeImportedFamily (value: unknown, babyName: string): FamilyInfo {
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

function familyJoinErrorMessage (error: unknown, fallback: string) {
  return String(error).includes('一个微信账号只能创建或加入一个家庭')
    ? '当前微信已绑定一个家庭，不能再创建或加入其他家庭。'
    : fallback
}

function displayFamilyMemberName (member: FamilyInfo['members'][number]) {
  if (member.isSelf) return '我'
  return member.name && member.name !== '我' ? member.name : member.role || '家人'
}

export default function Index () {
  const [baby, setBaby] = useState<BabyInfo>(createDefaultBaby())
  const [statusBarHeight, setStatusBarHeight] = useState(0)
  const [navBarHeight, setNavBarHeight] = useState(44)
  useEffect(() => {
    const winInfo = Taro.getWindowInfo()
    const statusBar = winInfo.statusBarHeight || 0
    const menuButton = Taro.getMenuButtonBoundingClientRect?.()
    if (menuButton) {
      const navHeight = menuButton.height + (menuButton.top - statusBar) * 2
      setNavBarHeight(Math.round(navHeight))
    }
    setStatusBarHeight(statusBar)
  }, [])
  const [draft, setDraft] = useState<BabyInfo>(baby)
  const [family, setFamily] = useState<FamilyInfo>(() => createDefaultFamily(baby.name))
  const [familyCloudReady, setFamilyCloudReady] = useState(false)
  const [joinRoleIndex, setJoinRoleIndex] = useState(familyRoles.indexOf('其他家人'))
  const [inviteToken, setInviteToken] = useState('')
  const [reminderSettings, setReminderSettings] = useState<ReminderSettings>(() => createDefaultReminderSettings())
  const [reminderDraft, setReminderDraft] = useState<ReminderSettings>(() => createDefaultReminderSettings())
  const [showEditor, setShowEditor] = useState(false)
  const [editorTab, setEditorTab] = useState<'profile' | 'settings'>('profile')
  const [useCustomCaregiverRole, setUseCustomCaregiverRole] = useState(false)
  const [showFamilyPanel, setShowFamilyPanel] = useState(false)
  const [familyTab, setFamilyTab] = useState(0)
  const [showFamilyCode, setShowFamilyCode] = useState(false)
  const [showReminderPanel, setShowReminderPanel] = useState(false)
  const [reminderManagerType, setReminderManagerType] = useState<OneTimeReminder['type'] | null>(null)
  const [oneTimeReminderDraft, setOneTimeReminderDraft] = useState<OneTimeReminderDraft | null>(null)
  const [showDataPanel, setShowDataPanel] = useState(false)
  const [showActivityLog, setShowActivityLog] = useState(false)
  const [recordActivities, setRecordActivities] = useState<RecordActivity[]>([])
  const [activityLogPage, setActivityLogPage] = useState(0)
  const [activityLogCursors, setActivityLogCursors] = useState<Array<string | null>>([null])
  const [activityLogHasMore, setActivityLogHasMore] = useState(false)
  const [activityLogLoading, setActivityLogLoading] = useState(false)
  const [activityLogError, setActivityLogError] = useState('')
  const [showSpeechVocabularyPanel, setShowSpeechVocabularyPanel] = useState(false)
  const [speechVocabulary, setSpeechVocabulary] = useState<SpeechVocabularyEntry[]>(() => getSpeechVocabulary())
  const [speechVocabularyDraft, setSpeechVocabularyDraft] = useState('')
  const [voiceReview, setVoiceReview] = useState<VoiceReview | null>(null)
  const [recordDisplayCount, setRecordDisplayCount] = useState(5)
  const [recordDisplayMode, setRecordDisplayMode] = useState<RecordDisplayMode>(() => normalizeRecordDisplayMode(Taro.getStorageSync(recordDisplayModeStorageKey)))
  const [records, setRecords] = useState<BabyRecord[]>([])
  const [pendingSyncCount, setPendingSyncCount] = useState(0)
  const [syncingRecords, setSyncingRecords] = useState(false)
  const [recordCloudError, setRecordCloudError] = useState('')
  const [quickExpanded, setQuickExpanded] = useState(false)
  const [quickConfigOpen, setQuickConfigOpen] = useState(false)
  const [quickActionOrder, setQuickActionOrder] = useState<RecordType[]>(defaultQuickActionOrder)
  const [quickActionTypes, setQuickActionTypes] = useState<RecordType[]>(defaultQuickActionTypes)
  const [quickActionColumns, setQuickActionColumns] = useState<3 | 4>(3)
  const [draggingQuickType, setDraggingQuickType] = useState<RecordType | null>(null)
  const [statsExpanded, setStatsExpanded] = useState(false)
  const [selectedRecordType, setSelectedRecordType] = useState<RecordType | null>(null)
  const [voiceState, setVoiceState] = useState<SpeechState>('idle')
  const [voiceHintKey, setVoiceHintKey] = useState(() => Date.now())
  const [voiceHint, setVoiceHint] = useState(voiceHints[0])
  const [statRange, setStatRange] = useState<StatRange>('today')
  const [highlightRecordId, setHighlightRecordId] = useState('')
  const [touchStartY, setTouchStartY] = useState(0)
  const quickGridRectRef = useRef<QuickGridRect | null>(null)
  const quickActionOrderRef = useRef<RecordType[]>(defaultQuickActionOrder)
  const quickActionTypesRef = useRef<RecordType[]>(defaultQuickActionTypes)
  const quickActionColumnsRef = useRef<3 | 4>(3)
  const voiceHintIndexRef = useRef(0)
  const quickDraggingRef = useRef(false)
  const suppressNextQuickClickRef = useRef(false)
  const familySyncVersionRef = useRef(0)
  const quickActionCloudSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fabGestureRef = useRef(false)

  const collapseQuickPanel = () => {
    setQuickExpanded(false)
    setQuickConfigOpen(false)
    quickDraggingRef.current = false
    quickGridRectRef.current = null
    setDraggingQuickType(null)
  }

  const changeRecordDisplayMode = (mode: RecordDisplayMode) => {
    setRecordDisplayMode(mode)
    Taro.setStorageSync(recordDisplayModeStorageKey, mode)
  }

  const refreshPendingSyncCount = useCallback((familyId?: string) => {
    setPendingSyncCount(getPendingRecordMutationCount(familyId))
  }, [])

  const retryRecordSync = async () => {
    if (!familyCloudReady || !family.id || syncingRecords) {
      if (!familyCloudReady) Taro.showToast({ title: '云端家庭未就绪', icon: 'none' })
      return
    }
    setSyncingRecords(true)
    try {
      await retryPendingRecordMutations(family.id)
      const nextRecords = await fetchRecordsFromCloud(family.id)
      setRecords(nextRecords)
      refreshPendingSyncCount(family.id)
      const cloudError = getLastRecordCloudError()
      setRecordCloudError(cloudError)
      Taro.showToast({ title: cloudError ? '云端读取失败，已保留本机记录' : getPendingRecordMutationCount(family.id) ? '仍有记录待同步' : '记录已同步', icon: cloudError ? 'none' : 'success' })
    } finally {
      setSyncingRecords(false)
    }
  }

  const stopModalTouchMove = (event: { stopPropagation?: () => void }) => {
    event.stopPropagation?.()
  }

  const saveFamily = useCallback((next: FamilyInfo) => {
    setFamily(next)
    cacheFamily(next)
  }, [])

  const clearFamilyData = useCallback((title = '已移出家庭', content = '创建者已将你移出该家庭。本地的家庭、宝宝资料、记录、照护计划和提醒已清除。') => {
    familySyncVersionRef.current += 1
    Taro.removeStorageSync(familyStorageKey)
    Taro.removeStorageSync(babyStorageKey)
    Taro.removeStorageSync(recordsStorageKey)
    Taro.removeStorageSync(reminderStorageKey)
    Taro.removeStorageSync(careDataStorageKey)
    Taro.removeStorageSync(breastTimerStorageKey)
    Taro.removeStorageSync(lastMutatedRecordStorageKey)
    clearPendingRecordMutationsForFamily()

    const nextBaby = createDefaultBaby()
    const nextFamily = createDefaultFamily()
    const nextReminder = createDefaultReminderSettings()
    setBaby(nextBaby)
    setDraft(nextBaby)
    setRecords([])
    setRecordActivities([])
    setActivityLogPage(0)
    setActivityLogCursors([null])
    setActivityLogHasMore(false)
    setActivityLogError('')
    setPendingSyncCount(0)
    setRecordCloudError('')
    setReminderSettings(nextReminder)
    setReminderDraft(nextReminder)
    setFamilyCloudReady(false)
    setInviteToken('')
    saveFamily(nextFamily)
    setShowFamilyPanel(false)
    setShowReminderPanel(false)
    setShowDataPanel(false)
    setShowActivityLog(false)
    setEditorTab('profile')
    setShowEditor(true)
    Taro.showModal({
      title,
      content,
      showCancel: false,
      confirmColor: '#f75b9c'
    })
  }, [saveFamily])

  const syncFamilyToCloud = (targetFamily: FamilyInfo, babyName: string, babyInfo?: FamilyBabyInfo) => {
    const syncVersion = familySyncVersionRef.current + 1
    familySyncVersionRef.current = syncVersion
    setFamilyCloudReady(false)

    void ensureCloudFamily(targetFamily, babyName, babyInfo)
      .then(cloudFamily => {
        if (familySyncVersionRef.current !== syncVersion) return
        if (!cloudFamily) return

        const recoveredExistingFamily = cloudFamily.id !== targetFamily.id && Boolean(
          cloudFamily.babyName || Object.values(cloudFamily.babyInfo || {}).some(Boolean)
        )
        saveFamily(cloudFamily)
        setFamilyCloudReady(true)
        void adoptUnassignedRecordsForFamily(cloudFamily.id)
          .then(() => fetchRecordsFromCloud(cloudFamily.id))
          .then(nextRecords => {
            if (familySyncVersionRef.current !== syncVersion) return
            setRecords(nextRecords)
            setRecordCloudError(getLastRecordCloudError())
            refreshPendingSyncCount(cloudFamily.id)
          })
        if (recoveredExistingFamily) {
          const selfMember = cloudFamily.members.find(member => member.isSelf)
          const restoredBaby = normalizeImportedBaby({
            ...cloudFamily.babyInfo,
            name: cloudFamily.babyInfo?.name || cloudFamily.babyName
          })
          const nextBaby = {
            ...restoredBaby,
            caregiverRole: selfMember?.role || restoredBaby.caregiverRole
          }
          setBaby(nextBaby)
          setDraft(nextBaby)
          Taro.setStorageSync(babyStorageKey, nextBaby)
          setShowEditor(false)
        }
      })
      .catch(error => {
        if (String(error).includes('你已被移出该家庭')) clearFamilyData()
      })
  }

  const ensureFamily = (babyName = baby.name, babyInfo?: FamilyBabyInfo) => {
    const profile = babyInfo || (isBabyInfoComplete(baby) ? toFamilyBabyInfo(baby) : undefined)
    const saved = Taro.getStorageSync<FamilyInfo>(familyStorageKey)
    if (saved?.id && Array.isArray(saved.members)) {
      const normalized = {
        ...saved,
        babyName: saved.babyName || babyName,
        cloudReady: false,
        members: saved.members.length > 0 ? saved.members : createDefaultFamily(babyName).members
      }
      setFamily(normalized)
      cacheFamily(normalized)
      syncFamilyToCloud(normalized, babyName, profile)
      return normalized
    }

    const next = createDefaultFamily(babyName)
    setFamily(next)
    cacheFamily(next)
    syncFamilyToCloud(next, babyName, profile)
    return next
  }

  const buildInvitePath = (targetFamily = family, token = inviteToken) => {
    const params = [
      `inviteFamilyId=${encodeURIComponent(targetFamily.id)}`,
      `babyName=${encodeURIComponent(baby.name)}`
    ]
    if (token) params.push(`inviteToken=${encodeURIComponent(token)}`)
    return `/pages/index/index?${params.join('&')}`
  }

  const applyJoinedFamily = (joinedFamily: FamilyInfo, fallbackBabyName = '', selfRole = '') => {
    const currentMember = joinedFamily.members.find(member => member.isSelf)
    const sharedBaby = normalizeImportedBaby({
      ...joinedFamily.babyInfo,
      name: joinedFamily.babyInfo?.name || joinedFamily.babyName || fallbackBabyName
    })
    const savedBaby = Taro.getStorageSync<Partial<BabyInfo>>(babyStorageKey)
    const nextBaby = {
      ...sharedBaby,
      caregiverRole: currentMember?.role || selfRole || savedBaby.caregiverRole || ''
    }

    saveFamily(joinedFamily)
    setFamilyCloudReady(true)
    void adoptUnassignedRecordsForFamily(joinedFamily.id)
      .then(() => fetchRecordsFromCloud(joinedFamily.id))
      .then(nextRecords => {
        setRecords(nextRecords)
        setRecordCloudError(getLastRecordCloudError())
        refreshPendingSyncCount(joinedFamily.id)
      })
    setBaby(nextBaby)
    setDraft(nextBaby)
    Taro.setStorageSync(babyStorageKey, nextBaby)
  }

  const acceptFamilyInvite = async (options: Record<string, string | undefined>) => {
    const token = decodeQueryValue(options.inviteToken)
    const inviteFamilyId = decodeQueryValue(options.inviteFamilyId)
    if (!inviteFamilyId && !token) return

    const invitedBabyName = decodeQueryValue(options.babyName)
    let role = '其他家人'
    try {
      const selection = await Taro.showActionSheet({ itemList: familyRoles })
      role = familyRoles[selection.tapIndex] || role
    } catch {
      return
    }
    familySyncVersionRef.current += 1
    setFamilyCloudReady(false)

    const hadCloudFamily = familyCloudReady && Boolean(family.id)
    let joinedFamily: FamilyInfo | null = null
    try {
      joinedFamily = await joinFamilyByInvite(token, inviteFamilyId, role, invitedBabyName)
    } catch (error) {
      setFamilyCloudReady(hadCloudFamily)
      Taro.showModal({
        title: '加入家庭失败',
        content: familyJoinErrorMessage(error, '暂时无法确认你的家庭访问权限，请稍后重新打开邀请链接。'),
        showCancel: false,
        confirmColor: '#f75b9c'
      })
      return
    }
    if (!joinedFamily) {
      Taro.showModal({
        title: '加入家庭失败',
        content: '暂时无法确认你的家庭访问权限，请稍后重新打开邀请链接。',
        showCancel: false,
        confirmColor: '#f75b9c'
      })
      return
    }

    const nextFamily = joinedFamily
    applyJoinedFamily(nextFamily, invitedBabyName, role)

    setShowFamilyPanel(true)
    Taro.showModal({
      title: '已加入家庭记录',
      content: `你已加入${nextFamily.babyName || invitedBabyName || '宝宝'}的记录家庭，可以和家人一起记录宝宝日常。`,
      showCancel: false,
      confirmColor: '#f75b9c'
    })
  }

  useShareAppMessage(() => ({
    title: '宝宝记录 - 轻松记录宝宝成长日常',
    path: showFamilyPanel && inviteToken ? buildInvitePath() : '/pages/index/index'
  }))

  useShareTimeline(() => ({
    title: '宝宝记录 - 轻松记录宝宝成长日常',
    query: ''
  }))

  useLoad((options) => {
    const hasFamilyInvite = Boolean((options as Record<string, string | undefined>).inviteFamilyId || (options as Record<string, string | undefined>).inviteToken)
    const familyCodeParam = decodeQueryValue((options as Record<string, string | undefined>).familyCode)
    const shouldEditBaby = Boolean((options as Record<string, string | undefined>).editBaby)
    const saved = Taro.getStorageSync<Partial<BabyInfo>>(babyStorageKey)
    const hasSavedBaby = Boolean(saved && Object.values(saved).some(Boolean))
    if (hasSavedBaby) {
      const normalized: BabyInfo = {
        ...saved,
        name: saved.name || '',
        gender: saved.gender || '',
        birthday: saved.birthday || '',
        birthTime: saved.birthTime || '',
        birthWeight: saved.birthWeight && Number(saved.birthWeight) < 20
          ? String(Math.round(Number(saved.birthWeight) * 1000))
          : saved.birthWeight || '',
        birthLength: saved.birthLength || '',
        gestationalWeeks: saved.gestationalWeeks || '',
        gestationalDays: saved.gestationalDays || '',
        deliveryType: saved.deliveryType || '',
        caregiverRole: saved.caregiverRole || ''
      }
      setBaby(normalized)
      setDraft(normalized)
      if ((!isBabyInfoComplete(normalized) || shouldEditBaby) && !hasFamilyInvite) setShowEditor(true)
    } else if (!hasFamilyInvite || shouldEditBaby) {
      setShowEditor(true)
    }
    if (!hasFamilyInvite) {
      const savedBaby = normalizeImportedBaby(saved)
      if (isBabyInfoComplete(savedBaby)) {
        ensureFamily(savedBaby.name || baby.name, toFamilyBabyInfo(savedBaby))
      } else {
        void restoreCloudFamily().then(cloudFamily => {
          if (!cloudFamily) return
          applyJoinedFamily(cloudFamily)
          const restoredBaby = normalizeImportedBaby({
            ...cloudFamily.babyInfo,
            name: cloudFamily.babyInfo?.name || cloudFamily.babyName
          })
          if (isBabyInfoComplete(restoredBaby)) setShowEditor(false)
        }).catch(error => {
          if (String(error).includes('你已被移出该家庭')) {
            clearFamilyData()
            return
          }
          console.warn('恢复云端家庭失败', error)
          Taro.showToast({ title: '云端家庭读取失败，请稍后重试', icon: 'none' })
        })
      }
    }
    const savedReminder = normalizeReminderSettings(Taro.getStorageSync<Partial<ReminderSettings>>(reminderStorageKey))
    setReminderSettings(savedReminder)
    setReminderDraft(savedReminder)
    const savedQuickActionOrder = normalizeQuickActionOrder(Taro.getStorageSync<RecordType[]>(quickActionOrderStorageKey))
    const savedQuickActionTypes = normalizeQuickActionTypes(Taro.getStorageSync<RecordType[]>(quickActionTypesStorageKey), savedQuickActionOrder)
    const savedQuickActionColumns = normalizeQuickActionColumns(Taro.getStorageSync<unknown>(quickActionColumnsStorageKey))
    quickActionOrderRef.current = savedQuickActionOrder
    quickActionTypesRef.current = savedQuickActionTypes
    quickActionColumnsRef.current = savedQuickActionColumns
    setQuickActionOrder(savedQuickActionOrder)
    setQuickActionTypes(savedQuickActionTypes)
    setQuickActionColumns(savedQuickActionColumns)
    void acceptFamilyInvite(options as Record<string, string | undefined>)

    if (familyCodeParam) {
      Taro.showModal({
        title: '请使用新的邀请二维码',
        content: '家庭号仅用于核对，不再具备加入权限。请让家庭创建者重新分享邀请二维码或邀请链接。',
        showCancel: false,
        confirmColor: '#f75b9c'
      })
    }
  })

  useEffect(() => {
    if (!family.id || !familyCloudReady) return undefined

    void fetchRecordsFromCloud(family.id).then(nextRecords => {
      const cloudError = getLastRecordCloudError()
      if (/无权访问该家庭记录|你已被移出该家庭/.test(cloudError)) {
        clearFamilyData()
        return
      }
      setRecords(nextRecords)
      setRecordCloudError(cloudError)
      refreshPendingSyncCount(family.id)
    })
    const watcher = watchFamilyRecords(family.id, nextRecords => {
      setRecords(nextRecords)
      setRecordCloudError(getLastRecordCloudError())
      refreshPendingSyncCount(family.id)
    }, error => {
      const message = error instanceof Error ? error.message : String(error || '')
      if (/无权访问该家庭记录|你已被移出该家庭/.test(message)) {
        clearFamilyData()
        return
      }
      setRecordCloudError(message)
    })
    return () => {
      void watcher?.close()
    }
  }, [clearFamilyData, family.id, familyCloudReady, refreshPendingSyncCount])

  useEffect(() => {
    if (!familyCloudReady) return
    void fetchCloudQuickActionConfig().then(cloudConfig => {
      if (!cloudConfig || cloudConfig.quickActionOrder.length === 0) return
      const order = normalizeQuickActionOrder(cloudConfig.quickActionOrder)
      const columns = normalizeQuickActionColumns(cloudConfig.quickActionColumns)
      const types = normalizeQuickActionTypes(cloudConfig.quickActionTypes, order)
      if (order.join(',') !== quickActionOrderRef.current.join(',') || types.join(',') !== quickActionTypesRef.current.join(',') || columns !== quickActionColumnsRef.current) {
        quickActionOrderRef.current = order
        quickActionTypesRef.current = types
        quickActionColumnsRef.current = columns
        setQuickActionOrder(order)
        setQuickActionTypes(types)
        setQuickActionColumns(columns)
        Taro.setStorageSync(quickActionOrderStorageKey, order)
        Taro.setStorageSync(quickActionTypesStorageKey, types)
        Taro.setStorageSync(quickActionColumnsStorageKey, columns)
      }
    })
  }, [familyCloudReady])

  useDidShow(() => {
    collapseQuickPanel()
    let nextHintIndex = Math.floor(Math.random() * voiceHints.length)
    if (voiceHints.length > 1 && nextHintIndex === voiceHintIndexRef.current) {
      nextHintIndex = (nextHintIndex + 1) % voiceHints.length
    }
    voiceHintIndexRef.current = nextHintIndex
    setVoiceHint(voiceHints[nextHintIndex])
    setVoiceHintKey(Date.now())
    const savedReminder = normalizeReminderSettings(Taro.getStorageSync<Partial<ReminderSettings>>(reminderStorageKey))
    if (familyCloudReady && family.id) {
      void fetchRecordsFromCloud(family.id).then(nextRecords => {
        setRecords(nextRecords)
        setRecordCloudError(getLastRecordCloudError())
        refreshPendingSyncCount(family.id)
      })
    } else {
      setRecords(getRecords())
      setRecordCloudError('')
      refreshPendingSyncCount(family.id)
    }
    setReminderSettings(savedReminder)
    setReminderDraft(savedReminder)
    const lastMutatedRecordId = Taro.getStorageSync<string>(lastMutatedRecordStorageKey)
    if (lastMutatedRecordId) {
      setHighlightRecordId(lastMutatedRecordId)
      Taro.removeStorageSync(lastMutatedRecordStorageKey)
      setTimeout(() => setHighlightRecordId(''), 2400)
    }
  })

  const openBabyEditor = () => {
    setDraft(baby)
    setUseCustomCaregiverRole(Boolean(baby.caregiverRole && !caregiverRoles.includes(baby.caregiverRole)))
    setEditorTab('profile')
    setShowEditor(true)
  }

  const saveBaby = async () => {
    const next = {
      ...draft,
      name: draft.name.trim(),
      caregiverRole: draft.caregiverRole.trim()
    }
    if (!isBabyInfoComplete(next)) {
      Taro.showToast({ title: '请填写宝宝姓名和出生日期', icon: 'none' })
      return
    }
    const selfMember = family.members.find(member => member.isSelf)
    const isOwner = Boolean(selfMember?.isOwner)
    if (familyCloudReady && family.id && !isOwner) {
      const roleFamily = await updateCloudFamilyMemberRole(family.id, next.caregiverRole)
      if (!roleFamily) {
        Taro.showToast({ title: '身份保存失败，请稍后重试', icon: 'none' })
        return
      }
      const localBaby = { ...baby, caregiverRole: next.caregiverRole }
      setBaby(localBaby)
      setDraft(localBaby)
      Taro.setStorageSync(babyStorageKey, localBaby)
      saveFamily(roleFamily)
      setShowEditor(false)
      Taro.showToast({ title: '身份已保存，共享宝宝资料仅创建者可修改', icon: 'none' })
      return
    }
    const nextFamily = {
      ...family,
      babyName: next.name,
      members: family.members.map(member => member.isSelf ? { ...member, role: next.caregiverRole } : member)
    }
    const cloudFamily = await ensureCloudFamily(nextFamily, next.name, toFamilyBabyInfo(next))
    if (!cloudFamily) {
      const localFamily = { ...nextFamily, cloudReady: false }
      setBaby(next)
      setDraft(next)
      Taro.setStorageSync(babyStorageKey, next)
      saveFamily(localFamily)
      setFamilyCloudReady(false)
      setShowEditor(false)
      Taro.showToast({ title: '已保存本机，云端未同步', icon: 'none' })
      return
    }

    const cloudSelf = cloudFamily.members.find(member => member.isSelf)
    if (!cloudSelf?.isOwner) {
      saveFamily(cloudFamily)
      setFamilyCloudReady(true)
      Taro.showToast({ title: '当前账号无权修改共享宝宝资料', icon: 'none' })
      return
    }
    const updatedFamily = await updateCloudFamilyBaby(cloudFamily.id, next.name, toFamilyBabyInfo(next))
    if (!updatedFamily) {
      Taro.showToast({ title: '宝宝信息云端保存失败', icon: 'none' })
      return
    }
    const roleFamily = await updateCloudFamilyMemberRole(updatedFamily.id, next.caregiverRole)
    setBaby(next)
    setDraft(next)
    Taro.setStorageSync(babyStorageKey, next)
    saveFamily(roleFamily || updatedFamily)
    setFamilyCloudReady(true)
    setShowEditor(false)
    Taro.showToast({ title: '宝宝信息已保存', icon: 'success' })
  }

  const resetLocalData = () => {
    Taro.clearStorageSync()
    const nextBaby = createDefaultBaby()
    setBaby(nextBaby)
    setDraft(nextBaby)
    setRecords([])
    setSelectedRecordType(null)
    setEditorTab('profile')
    setShowEditor(true)
    setShowReminderPanel(false)
    setShowDataPanel(false)
    setStatsExpanded(false)
    quickActionOrderRef.current = defaultQuickActionOrder
    quickActionTypesRef.current = defaultQuickActionTypes
    quickActionColumnsRef.current = 3
    setQuickActionOrder(defaultQuickActionOrder)
    setQuickActionTypes(defaultQuickActionTypes)
    setQuickActionColumns(3)
    const nextReminder = createDefaultReminderSettings()
    setReminderSettings(nextReminder)
    setReminderDraft(nextReminder)
    const nextFamily = createDefaultFamily(nextBaby.name)
    setFamilyCloudReady(false)
    saveFamily(nextFamily)
  }

  const clearCache = async () => {
    const isOwner = family.members.some(member => member.isSelf && member.isOwner)
    const canClearCloud = Boolean(familyCloudReady && family.id && isOwner)
    let clearCloud = false

    if (canClearCloud) {
      try {
        const action = await Taro.showActionSheet({
          itemList: ['仅清除本机数据', '清除本机和云端记录'],
          itemColor: '#f75b9c'
        })
        clearCloud = action.tapIndex === 1
      } catch {
        return
      }
    }

    Taro.showModal({
      title: '清除所有数据',
      content: clearCloud
        ? '将清除本机数据、当前家庭云端记录和云端提醒设置，是否继续？'
        : '将清除本机宝宝信息、提醒设置和本地记录，云端家庭记录会保留。',
      confirmColor: '#f75b9c',
      success: result => {
        if (!result.confirm) return
        void (async () => {
          if (clearCloud) {
            const [recordsCleared, remindersCleared, careCleared] = await Promise.all([
              removeAllRecordsForFamily(family.id),
              clearCloudReminderSettings(family.id),
              clearCareDataFromCloud()
            ])
            if (!recordsCleared || !remindersCleared || !careCleared.ok) {
              Taro.showModal({
                title: '云端数据未清除',
                content: '为避免本机显示与云端不一致，本机数据没有被清除。请检查网络或家庭创建者权限后重试。',
                showCancel: false,
                confirmColor: '#f75b9c'
              })
              return
            }
          }
          resetLocalData()
          Taro.showToast({ title: '已清除', icon: 'success' })
        })()
      }
    })
  }

  const refreshInviteToken = async (targetFamily = family) => {
    if (!targetFamily.members.some(member => member.isSelf && member.isOwner)) {
      Taro.showToast({ title: '只有家庭创建者可以创建邀请', icon: 'none' })
      return ''
    }
    const syncVersion = familySyncVersionRef.current + 1
    familySyncVersionRef.current = syncVersion
    setFamilyCloudReady(false)

    const cloudFamily = await ensureCloudFamily(targetFamily, baby.name)
    if (familySyncVersionRef.current !== syncVersion) return ''
    if (!cloudFamily) {
      setInviteToken('')
      Taro.showToast({ title: '云端家庭未就绪', icon: 'none' })
      return ''
    }

    saveFamily(cloudFamily)
    setFamilyCloudReady(true)
    const token = await createFamilyInvite(cloudFamily.id)
    setInviteToken(token)
    return token
  }

  const openFamilyPanel = () => {
    if (!familyCloudReady && !isBabyInfoComplete(baby)) {
      setFamilyTab(1)
      setShowEditor(false)
      setShowFamilyPanel(true)
      return
    }
    const nextFamily = ensureFamily(baby.name)
    setShowEditor(false)
    setShowFamilyPanel(true)
    const isOwner = nextFamily.members.some(member => member.isSelf && member.isOwner)
    setFamilyTab(nextFamily.cloudReady || isOwner ? 0 : 1)
    if (isOwner) void refreshInviteToken(nextFamily)
  }

  const openReminderPanel = () => {
    const next = getReminderSettings()
    setReminderSettings(next)
    setReminderDraft(next)
    setShowEditor(false)
    setShowReminderPanel(true)
    if (familyCloudReady && family.id) {
      void fetchReminderSettingsFromCloud(family.id).then(cloudSettings => {
        if (!cloudSettings) return
        setReminderSettings(cloudSettings)
        setReminderDraft(cloudSettings)
        saveReminderSettings(cloudSettings)
      })
    }
  }

  const openDataPanel = () => {
    setShowEditor(false)
    setShowDataPanel(true)
  }

  const returnToSettings = () => {
    setShowFamilyPanel(false)
    setShowReminderPanel(false)
    setShowDataPanel(false)
    setShowActivityLog(false)
    setShowSpeechVocabularyPanel(false)
    setEditorTab('settings')
    setShowEditor(true)
  }

  const loadActivityLogPage = async (page: number, cursor: string | null = null) => {
    if (!familyCloudReady || !family.id) return
    setActivityLogLoading(true)
    Taro.showLoading({ title: '正在读取日志' })
    try {
      const result = await fetchRecordActivitiesFromCloud(family.id, cursor)
      if (result.error) {
        setActivityLogError('操作日志读取失败，请检查网络后重试。')
        Taro.showToast({ title: '操作日志读取失败', icon: 'none' })
        return
      }
      setActivityLogError('')
      setRecordActivities(result.activities)
      setActivityLogPage(page)
      setActivityLogHasMore(result.hasMore)
      setActivityLogCursors(current => {
        const next = current.slice(0, page + 1)
        if (result.nextCursor) next[page + 1] = result.nextCursor
        return next
      })
    } finally {
      setActivityLogLoading(false)
      Taro.hideLoading()
    }
  }

  const openActivityLog = async () => {
    setShowEditor(false)
    setShowActivityLog(true)
    setActivityLogPage(0)
    setActivityLogCursors([null])
    setActivityLogHasMore(false)
    setRecordActivities([])
    setActivityLogError('')
    await loadActivityLogPage(0, null)
  }

  const openSpeechVocabularyPanel = () => {
    setSpeechVocabularyDraft(speechVocabularyToText(speechVocabulary))
    setShowEditor(false)
    setShowSpeechVocabularyPanel(true)
  }

  const saveSpeechVocabularyDraft = () => {
    const next = speechVocabularyFromText(speechVocabularyDraft)
    saveSpeechVocabulary(next)
    setSpeechVocabulary(next)
    setShowSpeechVocabularyPanel(false)
    Taro.showToast({ title: '语音词库已保存', icon: 'success' })
  }

  const buildDataPackage = async (): Promise<BabyDataPackage> => ({
    app: 'BabyRecord',
    version: 1,
    exportedAt: Date.now(),
    baby,
    family: ensureFamily(baby.name),
    reminderSettings,
    quickActionOrder,
    quickActionTypes,
    quickActionColumns,
    records: familyCloudReady && family.id ? await fetchRecordsFromCloud(family.id) : getRecords()
  })

  const writeShareFile = async (fileName: string, content: string) => {
    const filePath = `${Taro.env.USER_DATA_PATH}/${fileName}`
    Taro.getFileSystemManager().writeFileSync(filePath, content, 'utf8')
    await Taro.shareFileMessage({ filePath, fileName })
  }

  const exportBackup = async () => {
    Taro.showLoading({ title: '正在整理备份' })
    try {
      const data = JSON.stringify(await buildDataPackage(), null, 2)
      const date = todayValue().replace(/-/g, '')
      await Taro.setClipboardData({ data })
      await writeShareFile(`baby-record-backup-${date}.json`, data)
    } catch {
      Taro.showModal({
        title: '已复制备份数据',
        content: '文件分享未完成，完整备份内容已复制到剪贴板，可粘贴保存为 .json 文件。',
        showCancel: false,
        confirmColor: '#f75b9c'
      })
    } finally {
      Taro.hideLoading()
    }
  }

  const buildDoctorSummary = async () => {
    const data = await buildDataPackage()
    const lines = [
      `${data.baby.name || '宝宝'}记录摘要`,
      `导出时间：${new Date(data.exportedAt).toLocaleString()}`,
      `出生：${data.baby.birthday || '未填写'} ${data.baby.birthTime || ''}`,
      `性别：${data.baby.gender || '未填写'}`,
      `出生体重：${data.baby.birthWeight || '未填写'}g`,
      `出生身长：${data.baby.birthLength || '未填写'}cm`,
      `孕周：${data.baby.gestationalWeeks || '未填写'}+${data.baby.gestationalDays || ''}`,
      `分娩方式：${data.baby.deliveryType || '未填写'}`,
      '',
      `记录总数：${data.records.length}`,
      ''
    ]

    data.records.forEach(record => {
      lines.push(`${record.date} ${record.time}｜${record.title}｜${record.detail}${record.note ? `｜备注：${record.note}` : ''}`)
    })
    return lines.join('\n')
  }

  const exportDoctorSummary = async () => {
    Taro.showLoading({ title: '正在整理摘要' })
    try {
      const summary = await buildDoctorSummary()
      const date = todayValue().replace(/-/g, '')
      await Taro.setClipboardData({ data: summary })
      await writeShareFile(`baby-record-summary-${date}.pdf`, createChineseTextPdf(summary.split('\n')))
    } catch {
      Taro.showModal({
        title: '已复制记录摘要',
        content: '文件分享未完成，给医生查看的记录摘要已复制到剪贴板。',
        showCancel: false,
        confirmColor: '#f75b9c'
      })
    } finally {
      Taro.hideLoading()
    }
  }

  const applyImportedData = (content: string) => {
    const parsed = safeJsonParse(content) as Partial<BabyDataPackage> | null
    if (!parsed || parsed.app !== 'BabyRecord' || !Array.isArray(parsed.records)) {
      Taro.showToast({ title: '导入文件格式不正确', icon: 'none' })
      return
    }

    const nextBaby = normalizeImportedBaby(parsed.baby)
    const nextFamily = normalizeImportedFamily(parsed.family, nextBaby.name)
    const nextReminder = normalizeReminderSettings(parsed.reminderSettings)
    const nextQuickOrder = normalizeQuickActionOrder(parsed.quickActionOrder)
    const nextQuickColumns = normalizeQuickActionColumns(parsed.quickActionColumns)
    const nextQuickTypes = normalizeQuickActionTypes(parsed.quickActionTypes, nextQuickOrder)
    const nextRecords = normalizeImportedRecords(parsed.records)

    void Taro.showActionSheet({ itemList: ['合并到当前记录', '覆盖当前本机数据'] }).then(action => {
      const merge = action.tapIndex === 0
      const currentRecords = getRecords()
      const importedRecords = mergeRecords(currentRecords, nextRecords)
      Taro.showModal({
        title: merge ? '合并导入' : '覆盖导入',
        content: `宝宝：${nextBaby.name || '未填写'}\n记录：${nextRecords.length} 条（${importedRecordRange(nextRecords)}）\n${merge ? `合并后共 ${importedRecords.length} 条，保留当前宝宝资料和设置。` : '将替换当前本机资料、设置和记录；不会带入备份里的家庭身份。'}`,
        confirmText: merge ? '合并导入' : '确认覆盖',
        confirmColor: '#f75b9c',
        success: result => {
          if (!result.confirm) return
          const targetFamily = familyCloudReady && family.id ? family : (merge ? family : nextFamily)
          const targetHasCloudFamily = Boolean(familyCloudReady && family.id)
          const targetBaby = merge ? baby : nextBaby
          const targetReminder = merge ? reminderSettings : nextReminder
          const targetOrder = merge ? quickActionOrder : nextQuickOrder
          const targetTypes = merge ? quickActionTypes : nextQuickTypes
          const targetColumns = merge ? quickActionColumns : nextQuickColumns
          const currentKeys = new Set(currentRecords.map(recordMergeKey))
          const mergedRecords = merge
            ? [...currentRecords, ...nextRecords.filter(record => !currentKeys.has(recordMergeKey(record)))]
            : nextRecords
          const targetRecords = mergedRecords.map(record => currentKeys.has(recordMergeKey(record))
            ? record
            : {
                ...record,
                // Every imported record is explicitly rebound after the target family is confirmed.
                familyId: undefined,
                clientId: record.clientId || record.id
              })

          Taro.setStorageSync(babyStorageKey, targetBaby)
          Taro.setStorageSync(familyStorageKey, targetFamily)
          Taro.setStorageSync(reminderStorageKey, targetReminder)
          Taro.setStorageSync(quickActionOrderStorageKey, targetOrder)
          Taro.setStorageSync(quickActionTypesStorageKey, targetTypes)
          Taro.setStorageSync(quickActionColumnsStorageKey, targetColumns)
          Taro.setStorageSync(recordsStorageKey, targetRecords)
          setBaby(targetBaby)
          setDraft(targetBaby)
          saveFamily(targetFamily)
          setFamilyCloudReady(targetHasCloudFamily)
          setReminderSettings(targetReminder)
          setReminderDraft(targetReminder)
          quickActionOrderRef.current = targetOrder
          quickActionTypesRef.current = targetTypes
          quickActionColumnsRef.current = targetColumns
          setQuickActionOrder(targetOrder)
          setQuickActionTypes(targetTypes)
          setQuickActionColumns(targetColumns)
          setRecords(targetRecords)
          setRecordDisplayCount(5)
          setSelectedRecordType(null)
          setShowDataPanel(false)
          refreshPendingSyncCount(targetFamily.id)

          void (async () => {
            const cloudFamily = targetHasCloudFamily
              ? targetFamily
              : await ensureCloudFamily(targetFamily, targetBaby.name, isBabyInfoComplete(targetBaby) ? toFamilyBabyInfo(targetBaby) : undefined)
            if (!cloudFamily?.id) {
              Taro.showToast({ title: '已导入本机，云端待同步', icon: 'none' })
              return
            }
            saveFamily(cloudFamily)
            setFamilyCloudReady(true)
            await adoptUnassignedRecordsForFamily(cloudFamily.id)
            const syncedRecords = await fetchRecordsFromCloud(cloudFamily.id)
            setRecords(syncedRecords)
            const cloudError = getLastRecordCloudError()
            setRecordCloudError(cloudError)
            refreshPendingSyncCount(cloudFamily.id)
            Taro.showToast({ title: cloudError ? '已导入本机，云端待同步' : '导入并同步完成', icon: cloudError ? 'none' : 'success' })
          })()
        }
      })
    }).catch(() => {})
  }

  const importFromFile = async () => {
    try {
      const result = await Taro.chooseMessageFile({
        count: 1,
        type: 'file',
        extension: ['json']
      })
      const file = result.tempFiles[0]
      if (!file?.path) return
      const content = Taro.getFileSystemManager().readFileSync(file.path, 'utf8')
      applyImportedData(String(content))
    } catch {
      Taro.showToast({ title: '未选择导入文件', icon: 'none' })
    }
  }

  const importFromClipboard = async () => {
    try {
      const result = await Taro.getClipboardData()
      applyImportedData(result.data)
    } catch {
      Taro.showToast({ title: '读取剪贴板失败', icon: 'none' })
    }
  }

  const toggleReminderItem = (type: RecordType) => {
    setReminderDraft({
      ...reminderDraft,
      items: {
        ...reminderDraft.items,
        [type]: !reminderDraft.items[type]
      }
    })
  }

  const updateReminderItemTime = (type: RecordType, time: string) => {
    setReminderDraft({
      ...reminderDraft,
      time: type === 'feed' ? time : reminderDraft.time,
      times: {
        ...reminderDraft.times,
        [type]: time
      }
    })
  }

  const openReminderTimeManager = (type: OneTimeReminder['type']) => {
    if (!reminderDraft.enabled) {
      Taro.showToast({ title: '请先开启订阅消息提醒', icon: 'none' })
      return
    }
    setReminderManagerType(type)
  }

  const saveReminder = async () => {
    const activeTypes = reminderRecordTypes.filter(type => reminderDraft.items[type])
    if (reminderDraft.enabled && activeTypes.length === 0) {
      Taro.showToast({ title: '请选择提醒项目', icon: 'none' })
      return
    }

    let targetFamily: FamilyInfo | null = family
    if (reminderDraft.enabled) {
      targetFamily = familyCloudReady && family.id
        ? family
        : await ensureCloudFamily(ensureFamily(baby.name), baby.name, isBabyInfoComplete(baby) ? toFamilyBabyInfo(baby) : undefined)
      if (!targetFamily?.cloudReady || !targetFamily.id) {
        Taro.showModal({
          title: '云端提醒未就绪',
          content: '提醒设置尚未同步到云端，暂不能申请微信订阅。请检查网络和云开发部署后重试。',
          showCancel: false,
          confirmColor: '#f75b9c'
        })
        return
      }
    }

    const subscribeAccepted = reminderDraft.enabled
      ? await requestReminderSubscription(activeTypes)
      : false
    if (reminderDraft.enabled && !subscribeAccepted) return

    const next = reminderDraft.enabled
      ? grantReminderSubscriptions({
          ...reminderDraft,
          dailyEnabled: true,
          subscribeAccepted
        }, activeTypes)
      : normalizeReminderSettings({
          ...reminderDraft,
          dailyEnabled: false,
          subscribeAccepted: false,
          subscriptionTypes: {}
        })
    if (next.enabled) {
      const synced = await syncReminderSettingsToCloud(targetFamily.id, next)
      if (!synced) {
        Taro.showModal({
          title: '提醒未保存',
          content: '微信已收到本次授权，但提醒设置未同步到云端，因此不会发送消息。请检查网络和云函数部署后重新开启提醒。',
          showCancel: false,
          confirmColor: '#f75b9c'
        })
        return
      }
      saveFamily(targetFamily)
      setFamilyCloudReady(true)
    } else if (familyCloudReady && family.id) {
      const synced = await syncReminderSettingsToCloud(family.id, next)
      if (!synced) {
        Taro.showToast({ title: '关闭提醒同步失败', icon: 'none' })
        return
      }
    }
    setReminderSettings(next)
    setReminderDraft(next)
    saveReminderSettings(next)
    setShowReminderPanel(false)
    Taro.showToast({ title: next.enabled ? '已预约下一次提醒' : '提醒已关闭', icon: 'success' })
  }

  const saveOneTimeReminderSettings = async (next: ReminderSettings) => {
    if (!familyCloudReady || !family.id) {
      Taro.showModal({
        title: '云端提醒未就绪',
        content: '一次性提醒需要先同步到云端，暂时不能修改。请检查网络后重试。',
        showCancel: false,
        confirmColor: '#f75b9c'
      })
      return false
    }

    const synced = await syncReminderSettingsToCloud(family.id, next)
    if (!synced) {
      Taro.showToast({ title: '云端同步失败', icon: 'none' })
      return false
    }

    setReminderSettings(next)
    setReminderDraft(current => normalizeReminderSettings({
      ...current,
      items: next.items,
      subscriptionTypes: next.subscriptionTypes,
      subscribeAccepted: next.subscribeAccepted,
      oneTimeReminders: next.oneTimeReminders
    }))
    saveReminderSettings(next)
    return true
  }

  const startOneTimeReminderCreation = (type: OneTimeReminder['type']) => {
    setOneTimeReminderDraft({
      id: '',
      type,
      title: '',
      date: todayValue(),
      time: currentTimeValue()
    })
  }

  const saveOneTimeReminderEdit = async () => {
    if (!oneTimeReminderDraft) return

    const isNewReminder = !oneTimeReminderDraft.id
    const title = oneTimeReminderDraft.title.trim().slice(0, 20) || (oneTimeReminderDraft.type === 'feed' ? '下一次喂奶' : '按时用药')
    const scheduledAt = scheduledAtFromDraft(oneTimeReminderDraft)
    if (!Number.isFinite(scheduledAt) || scheduledAt <= Date.now()) {
      Taro.showToast({ title: '请设置未来的提醒时间', icon: 'none' })
      return
    }

    const needsSubscription = isNewReminder || !reminderSettings.subscriptionTypes?.[oneTimeReminderDraft.type]
    if (needsSubscription && !await requestReminderSubscription([oneTimeReminderDraft.type])) return

    const createdReminder: OneTimeReminder = {
      id: `manual-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      type: oneTimeReminderDraft.type,
      title,
      scheduledAt,
      createdAt: Date.now()
    }

    const base: ReminderSettings = {
      ...reminderSettings,
      enabled: isNewReminder ? true : reminderSettings.enabled,
      dailyEnabled: reminderSettings.dailyEnabled,
      items: isNewReminder ? { ...reminderSettings.items, [oneTimeReminderDraft.type]: true } : reminderSettings.items,
      oneTimeReminders: isNewReminder
        ? [...(reminderSettings.oneTimeReminders || []), createdReminder]
        : (reminderSettings.oneTimeReminders || []).map(item => item.id === oneTimeReminderDraft.id
            ? { ...item, title, scheduledAt, status: 'pending' as const, sentAt: undefined, failedAt: undefined, failureReason: undefined }
            : item)
    }
    const next = needsSubscription
      ? grantReminderSubscriptions(base, [oneTimeReminderDraft.type])
      : normalizeReminderSettings(base)
    if (!await saveOneTimeReminderSettings(next)) return
    setOneTimeReminderDraft(null)
    Taro.showToast({ title: isNewReminder ? '提醒已创建' : '提醒已更新', icon: 'success' })
  }

  const retryOneTimeReminder = async (reminder: OneTimeReminder) => {
    if (!await requestReminderSubscription([reminder.type])) return
    const retryAt = new Date(Date.now() + 5 * 60 * 1000)
    const next = grantReminderSubscriptions({
      ...reminderSettings,
      enabled: true,
      items: { ...reminderSettings.items, [reminder.type]: true },
      oneTimeReminders: (reminderSettings.oneTimeReminders || []).map(item => item.id === reminder.id
        ? { ...item, scheduledAt: retryAt.getTime(), status: 'pending', sentAt: undefined, failedAt: undefined, failureReason: undefined }
        : item)
    }, [reminder.type])
    if (!await saveOneTimeReminderSettings(next)) return
    Taro.showToast({ title: '已安排 5 分钟后重试', icon: 'success' })
  }

  const removeOneTimeReminder = async () => {
    if (!oneTimeReminderDraft) return

    const confirmed = await Taro.showModal({
      title: '删除提醒',
      content: `不再提醒“${oneTimeReminderDraft.title || (oneTimeReminderDraft.type === 'feed' ? '下一次喂奶' : '按时用药')}”。`,
      confirmText: '删除',
      confirmColor: '#e75b68'
    })
    if (!confirmed.confirm) return

    const next = normalizeReminderSettings({
      ...reminderSettings,
      oneTimeReminders: (reminderSettings.oneTimeReminders || []).filter(item => item.id !== oneTimeReminderDraft.id)
    })
    if (!await saveOneTimeReminderSettings(next)) return
    setOneTimeReminderDraft(null)
    Taro.showToast({ title: '提醒已删除', icon: 'success' })
  }

  const copyFamilyCode = () => {
    const code = family.familyCode || family.id
    Taro.setClipboardData({
      data: code,
      success: () => Taro.showToast({ title: '家庭号已复制', icon: 'success' })
    })
  }

  const handleVoiceReminder = async (type: 'feed' | 'medicine', reminderAt: string, title: string) => {
    const scheduledAt = Number(reminderAt)
    if (!Number.isFinite(scheduledAt) || scheduledAt <= Date.now()) {
      Taro.showToast({ title: '提醒时间无效', icon: 'none' })
      return
    }

    const target = new Date(scheduledAt)
    const label = `${target.getMonth() + 1}月${target.getDate()}日 ${String(target.getHours()).padStart(2, '0')}:${String(target.getMinutes()).padStart(2, '0')}`
    try {
      const confirmed = await Taro.showModal({
        title: '创建语音提醒',
        content: `${label} 提醒${title}`,
        confirmText: '创建',
        confirmColor: '#f75b9c'
      })
      if (!confirmed.confirm) return

      const accepted = await requestReminderSubscription([type])
      if (!accepted) return

      const synced = await scheduleOneTimeReminder({ type, scheduledAt, title })
      if (synced) {
        const next = getReminderSettings()
        setReminderSettings(next)
        setReminderDraft(next)
      }
      Taro.showToast({
        title: synced ? '提醒已创建' : '云端同步失败',
        icon: synced ? 'success' : 'none'
      })
    } catch {
      Taro.showToast({ title: '提醒创建失败', icon: 'none' })
    }
  }

  const executeVoiceCommand = async (text: string) => {
      const parsed = parseSpeechCommand(text, speechVocabulary)
      if (parsed) {
        if ((parsed.type === 'feed' || parsed.type === 'medicine') && parsed.params.reminderAt) {
          await handleVoiceReminder(parsed.type, parsed.params.reminderAt, parsed.params.reminderTitle || (parsed.type === 'feed' ? '下一次喂奶' : '按时用药'))
          return
        }
        const route = buildRouteFromSpeech(parsed)
        Taro.navigateTo({ url: route })
      } else {
        Taro.showModal({
          title: '未能识别指令',
          content: `识别结果：${text}\n请尝试说出如"喂奶120毫升"、"换尿布"、"睡觉"等`,
          showCancel: false,
          confirmColor: '#f75b9c'
        })
      }
  }

  const saveVoiceCorrectionAndExecute = () => {
    if (!voiceReview) return
    const from = voiceReview.correctionFrom.trim()
    const to = voiceReview.correctionTo.trim()
    if (!from || !to || from === to) {
      Taro.showToast({ title: '请填写不同的纠错词', icon: 'none' })
      return
    }
    const next = [...speechVocabulary, { from, to }]
    saveSpeechVocabulary(next)
    const normalized = getSpeechVocabulary()
    setSpeechVocabulary(normalized)
    const text = voiceReview.text
    setVoiceReview(null)
    void executeVoiceCommand(text)
  }

  const handleVoiceComplete = async (result: SpeechResult) => {
    if (result.success && result.result) {
      setVoiceReview({ text: result.result, correctionFrom: '', correctionTo: '' })
      return
    }

    if (result.cancelled) {
      Taro.showToast({ title: result.error || '录音已取消', icon: 'none' })
      return
    }

    const error = result.errors?.map(item => item.error).join('；') || result.error || '识别失败'
    Taro.showModal({
      title: '语音识别失败',
      content: error,
      showCancel: false,
      confirmColor: '#f75b9c'
    })
  }

  const scanToJoinFamily = () => {
    Taro.scanCode({
      onlyFromCamera: false,
      scanType: ['qrCode'],
      success: async (res) => {
        const result = res.result || ''
        const token = decodeQueryValue(result.match(/(?:^|[?&])inviteToken=([^&\s]+)/)?.[1])
        const inviteFamilyId = decodeQueryValue(result.match(/(?:^|[?&])inviteFamilyId=([^&\s]+)/)?.[1])
        const invitedBabyName = decodeQueryValue(result.match(/(?:^|[?&])babyName=([^&\s]+)/)?.[1])
        if (!token || !inviteFamilyId) {
          Taro.showToast({ title: '请扫描创建者分享的邀请二维码', icon: 'none' })
          return
        }
        const role = familyRoles[joinRoleIndex] || '其他家人'
        const hadCloudFamily = familyCloudReady && Boolean(family.id)
        familySyncVersionRef.current += 1
        setFamilyCloudReady(false)
        Taro.showLoading({ title: '正在加入…' })
        try {
          const joined = await joinFamilyByInvite(token, inviteFamilyId, role, invitedBabyName)
          if (joined) {
            applyJoinedFamily(joined, invitedBabyName, role)
            Taro.showToast({ title: '已加入家庭记录', icon: 'success' })
          } else {
            throw new Error('邀请已失效')
          }
        } catch (error) {
          setFamilyCloudReady(hadCloudFamily)
          Taro.showModal({
            title: '加入失败',
            content: familyJoinErrorMessage(error, '邀请已失效，请让创建者重新分享新的邀请二维码。'),
            showCancel: false,
            confirmColor: '#f75b9c'
          })
        } finally {
          Taro.hideLoading()
        }
      },
      fail: () => {}
    })
  }

  const refreshFamilyMembers = async () => {
    const cloudFamily = await ensureCloudFamily(family, baby.name)
    if (cloudFamily) {
      saveFamily(cloudFamily)
      setFamilyCloudReady(true)
      Taro.showToast({ title: '已刷新', icon: 'success' })
    } else {
      Taro.showToast({ title: '云端家庭未就绪', icon: 'none' })
    }
  }

  const removeFamilyMember = (member: FamilyInfo['members'][number]) => {
    const displayName = displayFamilyMemberName(member)
    Taro.showModal({
      title: '移出家庭成员',
      content: `确定将${displayName}移出家庭吗？对方下次打开小程序时会收到提示，并清除本地家庭数据。`,
      confirmText: '移出',
      confirmColor: '#e75b68',
      success: result => {
        if (!result.confirm) return
        void removeCloudFamilyMember(family.id, member.id)
          .then(nextFamily => {
            if (!nextFamily) return
            saveFamily(nextFamily)
            Taro.showToast({ title: '已移出', icon: 'success' })
          })
          .catch(error => {
            const err = error as Error
            Taro.showToast({ title: err.message || '移出失败', icon: 'none' })
          })
      }
    })
  }

  const transferFamilyOwnership = (member: FamilyInfo['members'][number]) => {
    const displayName = displayFamilyMemberName(member)
    Taro.showModal({
      title: '转让创建者身份',
      content: `确定将创建者身份转让给${displayName}吗？转让后你将不能再管理宝宝资料、成员和用药计划。`,
      confirmText: '转让',
      confirmColor: '#f75b9c',
      success: result => {
        if (!result.confirm) return
        void transferCloudFamilyOwnership(family.id, member.id)
          .then(nextFamily => {
            if (!nextFamily) throw new Error('转让未完成')
            saveFamily(nextFamily)
            Taro.showToast({ title: '已转让创建者身份', icon: 'success' })
          })
          .catch(error => {
            const err = error as Error
            Taro.showToast({ title: err.message || '转让失败', icon: 'none' })
          })
      }
    })
  }

  const leaveCurrentFamily = () => {
    if (isFamilyOwner) {
      Taro.showToast({ title: '请先转让创建者身份', icon: 'none' })
      return
    }
    Taro.showModal({
      title: '退出当前家庭',
      content: '退出后，本机的家庭、宝宝资料、记录、照护计划和提醒会一并清除。',
      confirmText: '退出',
      confirmColor: '#e75b68',
      success: result => {
        if (!result.confirm) return
        void leaveCloudFamily(family.id)
          .then(left => {
            if (!left) throw new Error('退出未完成')
            clearFamilyData('已退出家庭', '你已退出当前家庭。本机的家庭、宝宝资料、记录、照护计划和提醒已清除。')
          })
          .catch(error => {
            const err = error as Error
            Taro.showToast({ title: err.message || '退出失败', icon: 'none' })
          })
      }
    })
  }

  const copyInvitePath = async () => {
    if (!family.members.some(member => member.isSelf && member.isOwner)) {
      Taro.showToast({ title: '只有家庭创建者可以分享邀请', icon: 'none' })
      return
    }
    const targetFamily = familyCloudReady ? family : ensureFamily(baby.name)
    const token = inviteToken || await refreshInviteToken(targetFamily)
    if (!token) return
    Taro.setClipboardData({
      data: buildInvitePath(targetFamily, token),
      success: () => Taro.showToast({ title: '邀请路径已复制', icon: 'success' })
    })
  }

  const toggleRecordFilter = (type: RecordType) => {
    setSelectedRecordType(selectedRecordType === type ? null : type)
    setRecordDisplayCount(5)
  }

  const persistQuickActionConfig = (nextOrder: RecordType[], nextTypes = quickActionTypesRef.current, nextColumns = quickActionColumnsRef.current) => {
    quickActionOrderRef.current = nextOrder
    quickActionTypesRef.current = nextTypes
    quickActionColumnsRef.current = nextColumns
    setQuickActionOrder(nextOrder)
    setQuickActionTypes(nextTypes)
    setQuickActionColumns(nextColumns)
    Taro.setStorageSync(quickActionOrderStorageKey, nextOrder)
    Taro.setStorageSync(quickActionTypesStorageKey, nextTypes)
    Taro.setStorageSync(quickActionColumnsStorageKey, nextColumns)
    if (quickActionCloudSyncTimerRef.current) clearTimeout(quickActionCloudSyncTimerRef.current)
    quickActionCloudSyncTimerRef.current = setTimeout(() => {
      void syncQuickActionConfigToCloud(nextOrder, nextTypes, nextColumns)
    }, 1500)
  }

  const toggleQuickActionType = (type: RecordType) => {
    const selected = quickActionTypesRef.current
    if (selected.includes(type)) {
      if (selected.length === 1) {
        Taro.showToast({ title: '请至少保留一个快捷记录', icon: 'none' })
        return
      }
      const nextTypes = selected.filter(item => item !== type)
      if (selectedRecordType === type) setSelectedRecordType(null)
      if (nextTypes.length <= quickActionColumnsRef.current) setStatsExpanded(false)
      persistQuickActionConfig(quickActionOrderRef.current, nextTypes)
      return
    }
    const nextTypes = [...selected, type]
    const nextOrder = [...nextTypes, ...quickActionOrderRef.current.filter(item => !nextTypes.includes(item))]
    persistQuickActionConfig(nextOrder, nextTypes)
  }

  const changeQuickActionColumns = (columns: 3 | 4) => {
    if (quickActionTypesRef.current.length <= columns) setStatsExpanded(false)
    persistQuickActionConfig(quickActionOrderRef.current, quickActionTypesRef.current, columns)
  }

  const getTouchPoint = (event: unknown) => {
    return ((event as { changedTouches?: Array<{ clientX: number; clientY: number }> }).changedTouches || [])[0]
  }

  const measureQuickGrid = () => {
    Taro.createSelectorQuery()
      .select('.quick-grid')
      .boundingClientRect(rect => {
        const box = rect as QuickGridRect | null
        if (box?.width && box?.height) quickGridRectRef.current = box
      })
      .exec()
  }

  const startQuickDrag = (type: RecordType) => {
    if (!quickExpanded) return

    quickDraggingRef.current = true
    suppressNextQuickClickRef.current = true
    setDraggingQuickType(type)
    measureQuickGrid()
    Taro.vibrateShort({ type: 'light' })
  }

  const finishQuickDrag = () => {
    if (!quickDraggingRef.current) return

    quickDraggingRef.current = false
    quickGridRectRef.current = null
    setDraggingQuickType(null)
  }

  const dragQuickAction = (event: unknown) => {
    if (!quickExpanded || !draggingQuickType || !quickDraggingRef.current) return

    const point = getTouchPoint(event)
    const box = quickGridRectRef.current
    if (!point || !box) return

    const columns = quickActionColumnsRef.current
    const column = Math.max(0, Math.min(columns - 1, Math.floor(((point.clientX - box.left) / box.width) * columns)))
    const currentOrder = quickActionOrderRef.current.filter(type => quickActionTypesRef.current.includes(type))
    const rowCount = Math.max(1, Math.ceil(currentOrder.length / columns))
    const row = Math.max(0, Math.min(rowCount - 1, Math.floor(((point.clientY - box.top) / box.height) * rowCount)))
    const targetType = currentOrder[Math.min(currentOrder.length - 1, row * columns + column)]
    if (!targetType || targetType === draggingQuickType) return

    const nextSelectedOrder = moveQuickAction(currentOrder, draggingQuickType, targetType)
    const nextOrder = [...nextSelectedOrder, ...quickActionOrderRef.current.filter(type => !quickActionTypesRef.current.includes(type))]
    persistQuickActionConfig(nextOrder)
  }

  const openQuickAction = (item: QuickAction) => {
    if (suppressNextQuickClickRef.current) {
      suppressNextQuickClickRef.current = false
      return
    }
    openPage(item.path)
  }

  const openRecordDetail = (record: BabyRecord) => {
    openPage(routeForRecordEdit(record))
  }

  const lastByType = (type: RecordType) => records.find(record => record.type === type)
  const actions = quickActionOrder
    .filter(type => quickActionTypes.includes(type))
    .map(type => actionTemplates.find(item => item.recordType === type))
    .filter((item): item is QuickAction => Boolean(item))
    .map(item => ({
      ...item,
      desc: relativeRecordLabel(lastByType(item.recordType))
    }))
  const quickActionRows = Math.max(1, Math.ceil(actions.length / quickActionColumns))
  const rangedRecords = recordsByRange(records, statRange)
  const feedCount = rangedRecords.filter(record => record.type === 'feed').length
  const diaperCount = rangedRecords.filter(record => record.type === 'diaper').length
  const sleepCount = rangedRecords.filter(record => record.type === 'sleep').length
  const pumpCount = rangedRecords.filter(record => record.type === 'pump').length
  const foodCount = rangedRecords.filter(record => record.type === 'food').length
  const temperatureCount = rangedRecords.filter(record => record.type === 'temperature').length
  const medicineCount = rangedRecords.filter(record => record.type === 'medicine').length
  const vaccineCount = rangedRecords.filter(record => record.type === 'vaccine').length
  const illnessCount = rangedRecords.filter(record => record.type === 'illness').length
  const growthCount = rangedRecords.filter(record => record.type === 'growth').length
  const rangeFeedRecords = rangedRecords.filter(record => record.type === 'feed')
  const rangeDiaperRecords = rangedRecords.filter(record => record.type === 'diaper')
  const rangePumpRecords = rangedRecords.filter(record => record.type === 'pump')
  const rangeFoodRecords = rangedRecords.filter(record => record.type === 'food')
  const rangeSleepRecords = rangedRecords.filter(record => record.type === 'sleep')
  const rangeTemperatureRecords = rangedRecords.filter(record => record.type === 'temperature')
  const rangeMedicineRecords = rangedRecords.filter(record => record.type === 'medicine')
  const rangeVaccineRecords = rangedRecords.filter(record => record.type === 'vaccine')
  const rangeIllnessRecords = rangedRecords.filter(record => record.type === 'illness')
  const rangeGrowthRecords = rangedRecords.filter(record => record.type === 'growth')
  const latestTemperature = rangeTemperatureRecords[0]?.detail.match(/\d+(?:\.\d+)?°C/)?.[0] || '--'
  const diaperSummary = diaperBreakdown(rangeDiaperRecords)
  const visibleRecords = selectedRecordType
    ? rangedRecords.filter(record => record.type === selectedRecordType)
    : rangedRecords
  const displayedRecords = visibleRecords.slice(0, recordDisplayCount)
  const displayedRecordGroups = displayedRecords.reduce<Array<{ date: string; records: BabyRecord[] }>>((groups, record) => {
    const lastGroup = groups[groups.length - 1]
    if (lastGroup?.date === record.date) {
      lastGroup.records.push(record)
    } else {
      groups.push({ date: record.date, records: [record] })
    }
    return groups
  }, [])
  const hasMoreRecords = visibleRecords.length > displayedRecords.length
  const selectedRecordLabel = selectedRecordType ? recordTypeLabels[selectedRecordType] : ''
  const rangeLabel = statRanges.find(item => item.key === statRange)?.label || '今日'
  const emptyRangeLabel = statRange === 'all' ? '' : rangeLabel
  const recordListTitle = selectedRecordType ? `${rangeLabel}${selectedRecordLabel}记录` : `${rangeLabel}记录`
  const babyDisplayName = baby.name || '宝宝信息未填写'

  const statCardMap: Record<RecordType, { title: string; count: number; extra: string; numClass: string }> = {
    feed: { title: '喂奶统计', count: feedCount, extra: `${sumMl(rangeFeedRecords)}mL`, numClass: 'stat-num--feed' },
    diaper: { title: '尿布统计', count: diaperCount, extra: `小${diaperSummary.pee}次·大${diaperSummary.stool}次·混${diaperSummary.mixed}次`, numClass: 'stat-num--diaper' },
    sleep: { title: '睡眠统计', count: sleepCount, extra: formatMinutes(sumSleepMinutes(rangeSleepRecords)), numClass: 'stat-num--sleep' },
    pump: { title: '吸奶统计', count: pumpCount, extra: `${sumMl(rangePumpRecords)}mL`, numClass: 'stat-num--pump' },
    food: { title: '辅食统计', count: foodCount, extra: `${sumFoodGram(rangeFoodRecords)}g`, numClass: 'stat-num--food' },
    temperature: { title: '体温统计', count: temperatureCount, extra: latestTemperature, numClass: 'stat-num--temperature' },
    medicine: { title: '吃药统计', count: medicineCount, extra: rangeMedicineRecords[0]?.detail || '暂无记录', numClass: 'stat-num--pump' },
    vaccine: { title: '疫苗统计', count: vaccineCount, extra: rangeVaccineRecords[0]?.detail || '暂无记录', numClass: 'stat-num--feed' },
    illness: { title: '生病统计', count: illnessCount, extra: rangeIllnessRecords[0]?.detail || '暂无记录', numClass: 'stat-num--temperature' },
    growth: { title: '成长统计', count: growthCount, extra: rangeGrowthRecords[0]?.detail || '暂无记录', numClass: 'stat-num--feed' }
  }
  const selectedStatTypes = quickActionOrder.filter(type => quickActionTypes.includes(type))
  const primaryStatTypes = selectedStatTypes.slice(0, quickActionColumns)
  const extraStatTypes = selectedStatTypes.slice(quickActionColumns)

  const topBarHeight = statusBarHeight + navBarHeight
  const managedOneTimeReminders = (reminderSettings.oneTimeReminders || [])
    .filter(item => item.scheduledAt > Date.now() - 7 * 24 * 60 * 60 * 1000)
    .sort((first, second) => first.scheduledAt - second.scheduledAt)
  const activityItems = recordActivities
  const isFamilyOwner = family.members.some(member => member.isSelf && member.isOwner)
  const familyPanelTabs = familyCloudReady || (isFamilyOwner && isBabyInfoComplete(baby))
    ? [{ label: '当前家庭', id: 0 }, { label: '扫一扫加入', id: 1 }]
    : [{ label: '扫一扫加入', id: 1 }]

  return (
    <View className='home-page'>
      <View className='home-top' style={{ paddingTop: `${statusBarHeight}px` }}>
        <View className='home-top-inner' style={{ height: `${navBarHeight}px` }}>
          <View className='baby' onClick={openBabyEditor}>
            <Image className='baby-avatar' src={appIcons.baby} mode='aspectFit' />
            <View>
              <Text className='baby-name'>{babyDisplayName}</Text>
              <Text className='baby-age'>{calcAge(baby.birthday, baby.birthTime)}</Text>
            </View>
          </View>
        </View>
      </View>

      <View className='home-main' style={{ paddingTop: `${topBarHeight}px` }}>
        <View className='activity-head'>
          <View className={`stat-range-tabs stat-range-tabs--${statRange}`}>
            <View className='stat-range-indicator' />
            {statRanges.map(item => (
              <View
                key={item.key}
                className={`stat-range-tab ${statRange === item.key ? 'stat-range-tab--active' : ''}`}
                onClick={() => {
                  setStatRange(item.key)
                  setRecordDisplayCount(5)
                }}
              >
                {item.label}
              </View>
            ))}
          </View>
        </View>

        <View className='stats'>
          <View className={`stats-grid stats-grid--${quickActionColumns}`}>
            {primaryStatTypes.map(type => {
              const config = statCardMap[type]
              return (
                <View
                  key={type}
                  className={`stat-card ${selectedRecordType === type ? 'stat-card--active' : ''}`}
                  onClick={() => toggleRecordFilter(type)}
                >
                  <Text className='stat-title'>{config.title}</Text>
                  <Text className={`stat-num ${config.numClass}`}>{config.count}<Text className='stat-unit'>次</Text></Text>
                  <Text className='stat-extra'>{config.extra}</Text>
                </View>
              )
            })}
          </View>
          {extraStatTypes.length > 0 ? (
            <View className={`stats-extra ${statsExpanded ? 'stats-extra--expanded' : 'stats-extra--collapsed'}`}>
              <View className={`stats-extra-grid stats-extra-grid--${quickActionColumns}`}>
                {extraStatTypes.map(type => {
                  const config = statCardMap[type]
                  return (
                    <View
                      key={type}
                      className={`stat-card ${selectedRecordType === type ? 'stat-card--active' : ''}`}
                      onClick={() => toggleRecordFilter(type)}
                    >
                      <Text className='stat-title'>{config.title}</Text>
                      <Text className={`stat-num ${config.numClass}`}>{config.count}<Text className='stat-unit'>次</Text></Text>
                      <Text className='stat-extra'>{config.extra}</Text>
                    </View>
                  )
                })}
              </View>
            </View>
          ) : null}
          <View className='stats-actions'>
            {extraStatTypes.length > 0 ? (
              <>
                <View className='stats-action' onClick={() => setStatsExpanded(!statsExpanded)}>
                  {statsExpanded ? '收起' : '展开更多'}
                </View>
                <View className='stats-action-divider' />
              </>
            ) : null}
            <View className='stats-action' onClick={() => openPage('/pages/report/index')}>
              统计报表
            </View>
            <View className='stats-action-divider' />
            <View className={`stats-action stats-action--sync ${pendingSyncCount > 0 ? 'stats-action--sync-pending' : ''}`} onClick={() => void retryRecordSync()}>
              {syncingRecords ? '正在同步…' : recordCloudError ? '云端读取失败' : pendingSyncCount > 0 ? `${pendingSyncCount} 条待同步` : familyCloudReady ? '已云同步' : '记录仅保存在本机'}
            </View>
          </View>
        </View>

        <View className='timeline-day'>
          <Text className='dot' />
          <Text className='timeline-title'>{recordListTitle}</Text>
          <View className='record-display-toggle'>
            <View className={`record-display-toggle__item ${recordDisplayMode === 'compact' ? 'record-display-toggle__item--active' : ''}`} onClick={() => changeRecordDisplayMode('compact')}>简约</View>
            <View className={`record-display-toggle__item ${recordDisplayMode === 'detail' ? 'record-display-toggle__item--active' : ''}`} onClick={() => changeRecordDisplayMode('detail')}>详细</View>
          </View>
        </View>

        {visibleRecords.length > 0 ? (
          displayedRecordGroups.map(group => (
            <View className='record-day-group' key={group.date}>
              <Text className='record-day-label'>{formatDateLabel(group.date)}</Text>
              {group.records.map(record => (
                <View
                  className={`history-card ${recordDisplayMode === 'compact' ? 'history-card--compact' : ''} ${record.note && recordDisplayMode === 'detail' ? 'history-card--with-note' : ''} ${highlightRecordId === record.id ? 'history-card--highlight' : ''}`}
                  key={record.id}
                  onClick={() => openRecordDetail(record)}
                >
                  <Image className='history-icon' style={{ transform: `scale(${recordIconVisualScale[record.type]})` }} src={iconForRecordType(record.type)} mode='aspectFit' />
                  <View className='history-main'>
                    <Text className='history-title'>{recordDisplayMode === 'compact' ? compactRecordSummary(record) : `${record.title} · ${record.detail}`}</Text>
                    {record.note && recordDisplayMode === 'detail' ? <Text className='history-note'>{record.note}</Text> : null}
                  </View>
                  <View className='history-meta'>
                    <Text className='history-time'>{record.time}</Text>
                    {record.authorRole && recordDisplayMode === 'detail' ? <Text className='history-author'>{record.authorRole}记录</Text> : null}
                  </View>
                </View>
              ))}
            </View>
          ))
        ) : (
          <View className='empty-card'>
                <Text className='empty-title'>{selectedRecordType ? `${emptyRangeLabel}还没有${selectedRecordLabel}记录` : `${emptyRangeLabel}还没有记录`}</Text>
            <Text className='empty-desc'>{selectedRecordType ? '可以切换统计卡片查看其他记录' : '从下方选择一个项目开始记录'}</Text>
          </View>
        )}

        {visibleRecords.length > 0 ? (
          <Text
            className='all-records'
            onClick={() => hasMoreRecords && setRecordDisplayCount(current => current + 20)}
          >
            {hasMoreRecords ? `加载更多（剩余${visibleRecords.length - displayedRecords.length}条）` : `已显示全部${rangeLabel}记录`}
          </Text>
        ) : null}
      </View>

      {quickExpanded ? (
        <View className='quick-dismiss-mask' catchMove onClick={collapseQuickPanel} />
      ) : null}

      <View
        className={`quick-panel ${quickExpanded ? 'quick-panel--expanded' : 'quick-panel--collapsed'} quick-panel--rows-${quickActionRows} quick-panel--columns-${quickActionColumns} ${quickConfigOpen ? 'quick-panel--configuring' : ''} ${voiceState !== 'idle' ? 'quick-panel--voice-active' : ''}`}
        catchMove
        onTouchStart={(event) => {
          if (voiceState !== 'idle' || fabGestureRef.current) return
          const t = (event as any).changedTouches
          setTouchStartY(t && t[0] ? t[0].clientY : 0)
        }}
        onTouchEnd={(event) => {
          if (voiceState !== 'idle' || fabGestureRef.current) return
          if (quickDraggingRef.current) {
            finishQuickDrag()
            return
          }
          const t = (event as any).changedTouches
          const endY = t && t[0] ? t[0].clientY : 0
          if (touchStartY - endY > 30) setQuickExpanded(true)
          if (endY - touchStartY > 30) collapseQuickPanel()
        }}
        onTouchCancel={voiceState !== 'idle' ? undefined : () => {
          if (!fabGestureRef.current) finishQuickDrag()
        }}
      >
        <VoiceFab
          placement='panel'
          hint={voiceHint}
          hintKey={voiceHintKey}
          onComplete={handleVoiceComplete}
          onStateChange={(state) => {
            setVoiceState(state)
            if (state === 'recording') collapseQuickPanel()
          }}
          onGestureChange={(active) => {
            fabGestureRef.current = active
          }}
        />
        <View className='panel-handle-row'>
          <View className='panel-handle' onClick={() => voiceState === 'idle' && (quickExpanded ? collapseQuickPanel() : setQuickExpanded(true))} />
        </View>
        {!quickConfigOpen ? (
          <View className='quick-grid-wrap'>
            <View className={`quick-grid quick-grid--${quickActionColumns}`} onTouchMove={dragQuickAction}>
              {actions.map(item => (
                <View
                  key={item.title}
                  className={`quick-card quick-card--${item.tone} ${draggingQuickType === item.recordType ? 'quick-card--dragging' : ''}`}
                  onLongPress={() => startQuickDrag(item.recordType)}
                  onClick={() => openQuickAction(item)}
                >
                  <Image className='quick-icon' style={{ transform: `scale(${recordIconVisualScale[item.recordType]})` }} src={item.icon} mode='aspectFit' />
                  <Text className='quick-title'>{item.title}</Text>
                  <Text className='quick-desc'>{item.desc}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
        {quickExpanded ? (
          <View className={`quick-config-trigger ${quickConfigOpen ? 'quick-config-trigger--active' : ''}`}>
            <View
              className='quick-config-toggle'
              onClick={() => {
                const opening = !quickConfigOpen
                setQuickConfigOpen(opening)
                setQuickExpanded(opening || actions.length > quickActionColumns)
              }}
            >
              <Image className='quick-config-trigger-icon' src={appIcons.settings} mode='aspectFit' />
              <Text>配置</Text>
            </View>
            <View className='quick-config-divider' />
            <View className='quick-config-columns'>
              {[3, 4].map(columns => (
                <View
                  key={columns}
                  className={`quick-config-column ${quickActionColumns === columns ? 'quick-config-column--active' : ''}`}
                  onClick={() => changeQuickActionColumns(columns as 3 | 4)}
                >
                  {columns}列
                </View>
              ))}
            </View>
          </View>
        ) : null}
        {quickExpanded && quickConfigOpen ? (
          <View className='quick-config-list'>
            <Text className='quick-config-title'>快捷项目</Text>
            <View className='quick-config-chips'>
              {quickActionOrder.map(type => {
                const selected = quickActionTypes.includes(type)
                return (
                  <View
                    key={type}
                    className={`quick-config-chip ${selected ? 'quick-config-chip--selected' : ''}`}
                    onClick={() => toggleQuickActionType(type)}
                  >
                    <Image className='quick-config-chip-icon' style={{ transform: `scale(${recordIconVisualScale[type]})` }} src={iconForRecordType(type)} mode='aspectFit' />
                    <Text className='quick-config-chip-label'>{recordTypeLabels[type]}</Text>
                    <Text className='quick-config-chip-mark'>{selected ? '−' : '+'}</Text>
                  </View>
                )
              })}
            </View>
          </View>
        ) : null}
      </View>

      {showDataPanel && (
		        <View className='editor-mask'>
            <View className='modal-backdrop' catchMove />
	          <View className='data-panel' onTouchMove={stopModalTouchMove}>
            <Text className='editor-title'>数据迁移</Text>
            <ScrollView className='data-scroll' scrollY enableFlex showScrollbar={false} onTouchMove={stopModalTouchMove}>
            <View className='data-hero'>
              <View>
                <Text className='data-kicker'>当前本地数据</Text>
                <Text className='data-title'>{records.length}条记录</Text>
              </View>
              <Text className='data-badge'>{baby.name || '宝宝'}</Text>
            </View>
            <Text className='data-tip'>导出备份可在其他账号导入；医生摘要会生成便于阅读和分享的 PDF。</Text>
            <View className='data-actions'>
              <View className='data-action data-action--primary' onClick={exportBackup}>
                <Text className='data-action-title'>导出完整备份</Text>
                <Text className='data-action-desc'>JSON 文件，可重新导入</Text>
              </View>
              <View className='data-action data-action--green' onClick={exportDoctorSummary}>
                <Text className='data-action-title'>导出医生摘要</Text>
                <Text className='data-action-desc'>PDF 摘要，按时间列出记录</Text>
              </View>
              <View className='data-action' onClick={importFromFile}>
                <Text className='data-action-title'>选择文件导入</Text>
                <Text className='data-action-desc'>选择之前导出的 JSON 备份</Text>
              </View>
              <View className='data-action' onClick={importFromClipboard}>
                <Text className='data-action-title'>从剪贴板导入</Text>
                <Text className='data-action-desc'>粘贴完整备份内容</Text>
              </View>
            </View>
            </ScrollView>
            <View className='editor-actions'>
              <View className='editor-btn editor-btn--ghost' onClick={returnToSettings}>返回设置</View>
              <View className='editor-btn editor-btn--ghost' onClick={() => setShowDataPanel(false)}>关闭</View>
            </View>
	          </View>
	        </View>
      )}

      {showActivityLog && (
        <View className='editor-mask'>
          <View className='modal-backdrop' catchMove />
          <View className='activity-log-panel' onTouchMove={stopModalTouchMove}>
            <Text className='editor-title'>操作日志</Text>
            <ScrollView className='activity-log-scroll' scrollY enableFlex showScrollbar={false} onTouchMove={stopModalTouchMove}>
              {!familyCloudReady ? <Text className='activity-log-empty'>加入并同步家庭后，可查看成员的新增、修改和删除记录。</Text> : activityLogLoading ? <Text className='activity-log-empty'>正在读取操作日志...</Text> : activityLogError ? <Text className='activity-log-empty'>{activityLogError}</Text> : activityItems.length ? activityItems.map(activity => <View className='activity-log-row' key={activity.id}><View><Text className='activity-log-title'>{activity.actorRole || activity.actorName} {activity.action === 'create' ? '新增了' : activity.action === 'update' ? '修改了' : '删除了'} {activity.title}</Text><Text className='activity-log-meta'>{formatActivityTime(activity.createdAt)} · {activity.detail}</Text></View></View>) : <Text className='activity-log-empty'>暂无操作日志。</Text>}
            </ScrollView>
            {familyCloudReady ? <View className='activity-log-pagination'><Text className={activityLogPage === 0 || activityLogLoading ? 'activity-log-page-btn activity-log-page-btn--disabled' : 'activity-log-page-btn'} onClick={() => activityLogPage > 0 && !activityLogLoading && void loadActivityLogPage(activityLogPage - 1, activityLogCursors[activityLogPage - 1] || null)}>上一页</Text><Text className='activity-log-page-num'>第 {activityLogPage + 1} 页</Text><Text className={activityLogHasMore && !activityLogLoading ? 'activity-log-page-btn' : 'activity-log-page-btn activity-log-page-btn--disabled'} onClick={() => activityLogHasMore && !activityLogLoading && void loadActivityLogPage(activityLogPage + 1, activityLogCursors[activityLogPage + 1] || null)}>下一页</Text></View> : null}
            <View className='editor-actions'><View className='editor-btn editor-btn--ghost' onClick={returnToSettings}>返回设置</View><View className='editor-btn editor-btn--ghost' onClick={() => setShowActivityLog(false)}>关闭</View></View>
          </View>
        </View>
      )}
	
      {showReminderPanel && (
        <View className='editor-mask'>
          <View className='modal-backdrop' catchMove />
          <View className='reminder-panel' onTouchMove={stopModalTouchMove}>
            <Text className='editor-title'>订阅消息提醒</Text>
            <ScrollView className='reminder-scroll' scrollY enableFlex showScrollbar={false} onTouchMove={stopModalTouchMove}>
            <View className='reminder-hero'>
              <View>
                <Text className='reminder-kicker'>微信订阅消息</Text>
                <Text className='reminder-title'>{reminderDraft.enabled ? '已开启' : '未开启'}</Text>
              </View>
              <Switch
                checked={reminderDraft.enabled}
                color='#f75b9c'
                onChange={(event) => setReminderDraft({ ...reminderDraft, enabled: Boolean(event.detail.value) })}
              />
            </View>

            <View className='reminder-items'>
              <Text className='reminder-section-title'>提醒项目</Text>
              <View className='reminder-item-list'>
                {reminderRecordTypes.map(type => (
                  <View
                    key={type}
                    className={`reminder-item-card ${reminderDraft.items[type] ? 'reminder-item-card--active' : ''} ${!reminderDraft.enabled ? 'reminder-item-card--disabled' : ''}`}
                  >
                    <View className='reminder-item-main' onClick={() => reminderDraft.enabled && toggleReminderItem(type)}>
                      <Text className='reminder-item-name'>{recordTypeLabels[type]}</Text>
                      <Text className='reminder-item-status'>{reminderDraft.items[type] ? reminderDraft.subscriptionTypes?.[type] ? '本次已授权' : '待授权' : '未选择'}</Text>
                    </View>
                    <View
                      className={`reminder-time ${(!reminderDraft.enabled || !reminderDraft.items[type]) ? 'reminder-time--disabled' : ''}`}
                      onClick={() => reminderDraft.items[type] && openReminderTimeManager(type)}
                    >
                      <Text>{reminderDraft.times[type] || reminderDraft.time}</Text>
                      <Text className='editor-chevron'>›</Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>

            <Text className='reminder-tip'>点击项目右侧时间，可管理每日提醒和该项目的一次性提醒。发送成功后会消耗对应项目的本次授权，保存开启状态即可续订。</Text>
            </ScrollView>

            <View className='editor-actions editor-actions--three'>
              <View className='editor-btn editor-btn--ghost' onClick={returnToSettings}>返回设置</View>
              <View className='editor-btn editor-btn--ghost' onClick={() => setShowReminderPanel(false)}>取消</View>
              <View className='editor-btn' onClick={saveReminder}>保存</View>
            </View>
          </View>
        </View>
      )}

      {reminderManagerType && (
        <View className='editor-mask'>
          <View className='modal-backdrop' catchMove />
          <View className='baby-editor reminder-time-manager' onTouchMove={stopModalTouchMove}>
            <Text className='editor-title'>{recordTypeLabels[reminderManagerType]}提醒</Text>
            <ScrollView className='editor-tab-content reminder-time-manager-content' scrollY enableFlex showScrollbar={false} onTouchMove={stopModalTouchMove}>
              <View className='editor-row'>
                <Text className='editor-label'>每日提醒时间</Text>
                <Picker
                  mode='time'
                  value={reminderDraft.times[reminderManagerType] || reminderDraft.time}
                  onChange={event => updateReminderItemTime(reminderManagerType, String(event.detail.value))}
                >
                  <View className='editor-picker'>
                    <Text>{reminderDraft.times[reminderManagerType] || reminderDraft.time}</Text>
                    <Text className='editor-chevron'>›</Text>
                  </View>
                </Picker>
              </View>
              <View className='reminder-time-manager-section'>
                <Text className='reminder-section-title'>一次性提醒</Text>
                {managedOneTimeReminders.filter(item => item.type === reminderManagerType).length > 0 ? (
                  <View className='one-time-reminder-list'>
                    {managedOneTimeReminders.filter(item => item.type === reminderManagerType).map(reminder => {
                      const reminderDraftValue = oneTimeReminderDraftFrom(reminder)
                      return (
                        <View key={reminder.id} className='one-time-reminder-row' onClick={() => setOneTimeReminderDraft(reminderDraftValue)}>
                          <View className='one-time-reminder-main'>
                            <Text className='one-time-reminder-title'>{reminder.title}</Text>
                            <Text className='one-time-reminder-meta'>{formatDateLabel(reminderDraftValue.date)} {reminderDraftValue.time} · {reminder.status === 'sent' ? '已发送' : reminder.status === 'failed' ? `发送失败${reminder.failureReason ? `：${reminder.failureReason}` : ''}` : '待发送'}</Text>
                          </View>
                          {reminder.status === 'failed' ? <Text className='one-time-reminder-retry' onClick={event => { event.stopPropagation(); void retryOneTimeReminder(reminder) }}>重试</Text> : <Text className='editor-chevron'>›</Text>}
                        </View>
                      )
                    })}
                  </View>
                ) : (
                  <Text className='one-time-reminder-empty'>还没有一次性提醒。</Text>
                )}
                <View className='reminder-time-manager-add' onClick={() => startOneTimeReminderCreation(reminderManagerType)}>新增一次性提醒</View>
              </View>
            </ScrollView>
            <View className='editor-actions reminder-time-manager-actions'>
              <View className='editor-btn editor-btn--ghost' onClick={() => setReminderManagerType(null)}>完成</View>
            </View>
          </View>
        </View>
      )}

      {oneTimeReminderDraft && (
        <View className='editor-mask'>
          <View className='modal-backdrop' catchMove />
          <View className='baby-editor one-time-reminder-editor' onTouchMove={stopModalTouchMove}>
            <Text className='editor-title'>{oneTimeReminderDraft.id ? '编辑一次性提醒' : '新增文字提醒'}</Text>
            <View className='editor-row'>
              <Text className='editor-label'>提醒类型</Text>
              <Text className='one-time-reminder-type'>{recordTypeLabels[oneTimeReminderDraft.type]}</Text>
            </View>
            <View className='editor-row'>
              <Text className='editor-label'>提醒内容</Text>
              <Input
                className='editor-input'
                value={oneTimeReminderDraft.title}
                maxlength={20}
                placeholder={oneTimeReminderDraft.type === 'feed' ? '下一次喂奶' : '按时用药'}
                placeholderClass='note-placeholder'
                onInput={event => {
                  const value = String(event.detail.value)
                  setOneTimeReminderDraft({ ...oneTimeReminderDraft, title: value })
                  return value
                }}
              />
            </View>
            <View className='editor-row'>
              <Text className='editor-label'>提醒日期</Text>
              <Picker
                mode='date'
                value={oneTimeReminderDraft.date}
                onChange={event => setOneTimeReminderDraft({ ...oneTimeReminderDraft, date: String(event.detail.value) })}
              >
                <View className='editor-picker'>
                  <Text>{oneTimeReminderDraft.date}</Text>
                  <Text className='editor-chevron'>›</Text>
                </View>
              </Picker>
            </View>
            <View className='editor-row'>
              <Text className='editor-label'>提醒时间</Text>
              <Picker
                mode='time'
                value={oneTimeReminderDraft.time}
                onChange={event => setOneTimeReminderDraft({ ...oneTimeReminderDraft, time: String(event.detail.value) })}
              >
                <View className='editor-picker'>
                  <Text>{oneTimeReminderDraft.time}</Text>
                  <Text className='editor-chevron'>›</Text>
                </View>
              </Picker>
            </View>
            <View className={`editor-actions one-time-reminder-editor-actions ${oneTimeReminderDraft.id ? 'one-time-reminder-editor-actions--edit' : ''}`}>
              {oneTimeReminderDraft.id && (
                <View className='editor-btn editor-btn--danger' onClick={() => void removeOneTimeReminder()}>删除</View>
              )}
              <View className='editor-btn editor-btn--ghost' onClick={() => setOneTimeReminderDraft(null)}>取消</View>
              <View className='editor-btn' onClick={() => void saveOneTimeReminderEdit()}>保存</View>
            </View>
          </View>
        </View>
      )}

      {showFamilyPanel && (
        <View className='editor-mask'>
          <View className='modal-backdrop' catchMove />
          <View className='family-panel' onTouchMove={stopModalTouchMove}>
            <Text className='editor-title'>家庭记录</Text>

            <View className='family-tabs'>
              {familyPanelTabs.map(tab => (
                <View
                  key={tab.label}
                  className={`family-tab ${familyTab === tab.id ? 'family-tab--active' : ''}`}
                  onClick={() => setFamilyTab(tab.id)}
                >
                  <Text className='family-tab-text'>{tab.label}</Text>
                </View>
              ))}
            </View>

            {familyTab === 0 && (familyCloudReady || isFamilyOwner) && (
              <ScrollView className='family-tab-content' scrollY enableFlex showScrollbar={false} onTouchMove={stopModalTouchMove}>
                <View className='family-hero'>
                  <View>
                    <Text className='family-kicker'>当前家庭</Text>
                    <Text className='family-title'>{family.babyName || baby.name || '宝宝'}的记录家庭</Text>
                  </View>
                  <Text className='family-count'>{family.members.length}人</Text>
                </View>

                {isFamilyOwner && (
                  <View className='invite-tools'>
                    <Text className='invite-status'>{inviteToken ? '邀请二维码 7 天内有效' : '邀请链接生成中'}</Text>
                    <View className='invite-tool-actions'>
                      <Text className='invite-tool' onClick={copyInvitePath}>复制邀请路径</Text>
                      <Text className='invite-tool' onClick={() => void refreshFamilyMembers()}>刷新成员</Text>
                    </View>
                  </View>
                )}

                {isFamilyOwner && (
                  <View
                    className={`family-code-toggle ${showFamilyCode ? 'family-code-toggle--open' : ''}`}
                    onClick={() => setShowFamilyCode(!showFamilyCode)}
                  >
                    <Text className='family-code-toggle-text'>家庭核对号与邀请二维码</Text>
                    <Text className='family-code-toggle-arrow'>{showFamilyCode ? '收起' : '展开'}</Text>
                  </View>
                )}

                {isFamilyOwner && showFamilyCode && (
                  <View className='family-code-body'>
                    <View className='family-code-row' onClick={copyFamilyCode}>
                      <View>
                        <Text className='family-code-label'>家庭核对号</Text>
                        <Text className='family-code'>{family.familyCode || family.id}</Text>
                      </View>
                      <Text className='family-code-copy'>复制</Text>
                    </View>

                    {inviteToken && (
                      <View className='family-qr-section'>
                        <Text className='family-qr-label'>邀请二维码</Text>
                        <View className='family-qr-box'>
                          {(() => {
                            const payload = `inviteFamilyId=${encodeURIComponent(family.id)}&inviteToken=${encodeURIComponent(inviteToken)}&babyName=${encodeURIComponent(baby.name)}`
                            const matrix = generateQrMatrix(payload)
                            return (
                              <View
                                style={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  width: '300rpx',
                                  height: '300rpx'
                                }}
                              >
                                {matrix.map((row, r) =>
                                  row.map((cell, c) => (
                                    <View
                                      key={`${r}-${c}`}
                                      style={{
                                        width: `${100 / matrix.length}%`,
                                        height: `${100 / matrix.length}%`,
                                        backgroundColor: cell === 1 ? '#000' : 'transparent'
                                      }}
                                    />
                                  ))
                                )}
                              </View>
                            )
                          })()}
                        </View>
                        <Text className='family-qr-save-hint'>家人扫码后选择身份即可加入；二维码 7 天有效</Text>
                      </View>
                    )}
                  </View>
                )}

                <View className='member-list'>
                  <Text className='member-list-title'>家庭成员</Text>
                  {family.members.map(member => {
                    const displayName = displayFamilyMemberName(member)
                    return (
                      <View className='member-row' key={member.id}>
                        <Text className='member-avatar'>{displayName.slice(0, 1)}</Text>
                        <View className='member-main'>
                          <Text className='member-name'>{displayName}</Text>
                          <Text className='member-role'>{member.role}</Text>
                        </View>
                        {member.isOwner ? (
                          <Text className='member-status'>创建者</Text>
                        ) : isFamilyOwner ? (
                          <View className='member-actions'>
                            <Text className='member-transfer' onClick={() => transferFamilyOwnership(member)}>转让</Text>
                            <Text className='member-remove' onClick={() => removeFamilyMember(member)}>移出</Text>
                          </View>
                        ) : (
                          <Text className='member-status'>已加入</Text>
                        )}
                      </View>
                    )
                  })}
                </View>

                <Text className='family-tip'>{isFamilyOwner ? '邀请二维码仅限一位家人使用，7 天内有效。记录会同步到微信云开发，并在家人设备上刷新。' : '你已加入当前家庭。退出后，本机的家庭资料、记录、照护计划和提醒会一并清除。'}</Text>
              </ScrollView>
            )}

            {familyTab === 1 && (
              <ScrollView className='family-tab-content' scrollY enableFlex showScrollbar={false} onTouchMove={stopModalTouchMove}>
                <View className='family-scan-section'>
                  <Text className='family-scan-desc'>扫描对方分享的家庭二维码，即可加入对方的记录家庭。</Text>
                  <View className='invite-box join-role-box'>
                    <Text className='invite-title'>我的身份</Text>
                    <Picker
                      mode='selector'
                      range={familyRoles}
                      value={joinRoleIndex}
                      onChange={(event) => setJoinRoleIndex(Number(event.detail.value))}
                    >
                      <View className='invite-role'>
                        <Text>{familyRoles[joinRoleIndex]}</Text>
                        <Text className='editor-chevron'>›</Text>
                      </View>
                    </Picker>
                  </View>
                </View>
              </ScrollView>
            )}

            <View className='editor-actions editor-actions--three'>
              <View className='editor-btn editor-btn--ghost' onClick={returnToSettings}>返回设置</View>
              <View className='editor-btn editor-btn--ghost' onClick={() => setShowFamilyPanel(false)}>关闭</View>
              {familyTab === 0 && isFamilyOwner ? (
                <Button className='editor-btn editor-btn--share' openType='share'>邀请</Button>
              ) : familyTab === 0 ? (
                <View className='editor-btn editor-btn--danger' onClick={leaveCurrentFamily}>退出家庭</View>
              ) : (
                <View className='editor-btn' onClick={scanToJoinFamily}>扫一扫</View>
              )}
            </View>
          </View>
        </View>
      )}

      {showSpeechVocabularyPanel && (
        <View className='editor-mask'>
          <View className='modal-backdrop' catchMove />
          <View className='baby-editor voice-vocabulary-panel' onTouchMove={stopModalTouchMove}>
            <Text className='editor-title'>语音词库</Text>
            <Text className='voice-vocabulary-hint'>已预置常用纠错词；每行可填写“误识别=正确词”，例如：医生菌=益生菌</Text>
            <Textarea
              className='voice-vocabulary-input'
              value={speechVocabularyDraft}
              maxlength={600}
              placeholder='医生菌=益生菌\n维生素阿弟=维生素AD'
              placeholderClass='note-placeholder'
              onInput={event => {
                setSpeechVocabularyDraft(String(event.detail.value))
                return event.detail.value
              }}
            />
            <View className='editor-actions editor-actions--three'>
              <View className='editor-btn editor-btn--ghost' onClick={returnToSettings}>返回设置</View>
              <View className='editor-btn editor-btn--ghost' onClick={() => setShowSpeechVocabularyPanel(false)}>取消</View>
              <View className='editor-btn' onClick={saveSpeechVocabularyDraft}>保存</View>
            </View>
          </View>
        </View>
      )}

      {voiceReview && (
        <View className='editor-mask'>
          <View className='modal-backdrop' catchMove />
          <View className='baby-editor voice-review-panel' onTouchMove={stopModalTouchMove}>
            <Text className='editor-title'>确认语音内容</Text>
            <Text className='voice-vocabulary-hint'>可直接执行；遇到同音词时，填写下方两项即可同时加入词库。</Text>
            <Input className='voice-review-input' value={voiceReview.text} maxlength={100} onInput={event => setVoiceReview({ ...voiceReview, text: String(event.detail.value) })} />
            <View className='voice-review-correction'>
              <Input className='voice-review-word' value={voiceReview.correctionFrom} placeholder='误识别词' placeholderClass='note-placeholder' maxlength={20} onInput={event => setVoiceReview({ ...voiceReview, correctionFrom: String(event.detail.value) })} />
              <Text className='voice-review-arrow'>→</Text>
              <Input className='voice-review-word' value={voiceReview.correctionTo} placeholder='正确词' placeholderClass='note-placeholder' maxlength={20} onInput={event => setVoiceReview({ ...voiceReview, correctionTo: String(event.detail.value) })} />
            </View>
            <View className='editor-actions voice-review-actions'>
              <View className='editor-btn editor-btn--ghost' onClick={() => setVoiceReview(null)}>取消</View>
              <View
                className='editor-btn editor-btn--ghost'
                onClick={() => {
                  const text = voiceReview.text
                  setVoiceReview(null)
                  void executeVoiceCommand(text)
                }}
              >
                直接执行
              </View>
              <View className='editor-btn' onClick={saveVoiceCorrectionAndExecute}>纠错并执行</View>
            </View>
          </View>
        </View>
      )}

      {showEditor && (
        <View className='editor-mask'>
          <View className='modal-backdrop' catchMove />
          <View className='baby-editor' onTouchMove={stopModalTouchMove}>
            <Tabs
              items={[
                { key: 'profile', label: '宝宝信息' },
                { key: 'settings', label: '设置' }
              ]}
              active={editorTab}
              onChange={(key) => setEditorTab(key as 'profile' | 'settings')}
            />
            {editorTab === 'profile' ? (
              <ScrollView className='editor-tab-content' scrollY enableFlex showScrollbar={false} onTouchMove={stopModalTouchMove}>
            <View className='editor-row'>
              <Text className='editor-label'><Text className='required-star'>*</Text>宝宝姓名</Text>
              <Input
                className='editor-input'
                value={draft.name}
                maxlength={12}
                placeholder='请输入宝宝姓名'
                placeholderClass='note-placeholder'
                onInput={(event) => {
                  setDraft({ ...draft, name: String(event.detail.value) })
                  return event.detail.value
                }}
              />
            </View>
            <View className='editor-row'>
              <Text className='editor-label'>宝宝性别</Text>
              <Picker
                mode='selector'
                range={genders}
                value={Math.max(0, genders.indexOf(draft.gender))}
                onChange={(event) => setDraft({ ...draft, gender: genders[Number(event.detail.value)] })}
              >
                <View className={`editor-picker ${!draft.gender ? 'editor-picker--placeholder' : ''}`}>
                  {draft.gender || '请选择'}<Text className='editor-chevron'>›</Text>
                </View>
              </Picker>
            </View>
            <View className='editor-row'>
              <Text className='editor-label'><Text className='required-star'>*</Text>出生日期</Text>
              <View className={`birth-datetime-picker ${!draft.birthday ? 'birth-datetime-picker--placeholder' : ''}`}>
                <Picker
                  mode='date'
                  value={draft.birthday || todayValue()}
                  end={todayValue()}
                  onChange={(event) => setDraft({ ...draft, birthday: String(event.detail.value) })}
                >
                  <View className='birth-datetime-picker__date'>
                    {draft.birthday || '请选择日期'}
                  </View>
                </Picker>
                <View className='birth-datetime-picker__divider' />
                <Picker
                  mode='time'
                  value={draft.birthTime || currentTimeValue()}
                  onChange={(event) => setDraft({ ...draft, birthTime: String(event.detail.value) })}
                >
                  <View className='birth-datetime-picker__time'>
                    {draft.birthTime || '请选择时间'}
                  </View>
                </Picker>
                <Text className='birth-datetime-picker__chevron'>›</Text>
              </View>
            </View>
            <View className='editor-row'>
              <Text className='editor-label'>出生体重</Text>
              <View className='editor-input-wrap'>
                <Input
                  className='editor-input editor-input--short'
                  type='digit'
                  value={draft.birthWeight}
                  placeholder='请输入体重'
                  placeholderClass='note-placeholder'
                  onInput={(event) => {
                    setDraft({ ...draft, birthWeight: String(event.detail.value) })
                    return event.detail.value
                  }}
                />
                <Text className='editor-unit'>g</Text>
              </View>
            </View>
            <View className='editor-row'>
              <Text className='editor-label'>出生身长</Text>
              <View className='editor-input-wrap'>
                <Input
                  className='editor-input editor-input--short'
                  type='digit'
                  value={draft.birthLength}
                  placeholder='请输入身长'
                  placeholderClass='note-placeholder'
                  onInput={(event) => {
                    setDraft({ ...draft, birthLength: String(event.detail.value) })
                    return event.detail.value
                  }}
                />
                <Text className='editor-unit'>cm</Text>
              </View>
            </View>
            <View className='editor-row'>
              <Text className='editor-label'>出生孕周</Text>
              <Picker
                mode='multiSelector'
                range={[gestationalWeekOptions, gestationalDayOptions]}
                value={[
                  Math.max(0, gestationalWeekOptions.indexOf(draft.gestationalWeeks)),
                  Math.max(0, gestationalDayOptions.indexOf(draft.gestationalDays))
                ]}
                onChange={(event) => {
                  const [weekIndex, dayIndex] = event.detail.value as number[]
                  setDraft({
                    ...draft,
                    gestationalWeeks: gestationalWeekOptions[weekIndex],
                    gestationalDays: gestationalDayOptions[dayIndex]
                  })
                }}
              >
                <View className={`editor-picker ${!(draft.gestationalWeeks && draft.gestationalDays) ? 'editor-picker--placeholder' : ''}`}>
                  {draft.gestationalWeeks && draft.gestationalDays ? `孕${draft.gestationalWeeks}+${draft.gestationalDays}` : '请选择'}
                  <Text className='editor-chevron'>›</Text>
                </View>
              </Picker>
            </View>
            <View className='editor-row'>
              <Text className='editor-label'>分娩方式</Text>
              <Picker
                mode='selector'
                range={deliveryTypes}
                value={Math.max(0, deliveryTypes.indexOf(draft.deliveryType))}
                onChange={(event) => setDraft({ ...draft, deliveryType: deliveryTypes[Number(event.detail.value)] })}
              >
                <View className={`editor-picker ${!draft.deliveryType ? 'editor-picker--placeholder' : ''}`}>
                  {draft.deliveryType || '请选择'}<Text className='editor-chevron'>›</Text>
                </View>
              </Picker>
            </View>
            <View className='editor-row editor-row--relation'>
              <Text className='editor-label'>你是宝宝的</Text>
              <View className='relation-controls'>
                <Picker
                  mode='selector'
                  range={caregiverRoles}
                  value={useCustomCaregiverRole ? caregiverRoles.indexOf('其他') : Math.max(0, caregiverRoles.indexOf(draft.caregiverRole))}
                  onChange={(event) => {
                    const role = caregiverRoles[Number(event.detail.value)]
                    setUseCustomCaregiverRole(role === '其他')
                    setDraft({ ...draft, caregiverRole: role === '其他' ? '' : role })
                  }}
                >
                  <View className={`editor-picker editor-picker--relation ${!draft.caregiverRole && !useCustomCaregiverRole ? 'editor-picker--placeholder' : ''}`}>
                    {useCustomCaregiverRole ? '其他' : draft.caregiverRole || '请选择'}<Text className='editor-chevron'>›</Text>
                  </View>
                </Picker>
                {useCustomCaregiverRole ? (
                  <Input
                    className='editor-input editor-input--relation'
                    value={draft.caregiverRole}
                    maxlength={8}
                    placeholder='如姑姑'
                    placeholderClass='note-placeholder'
                    onInput={(event) => {
                      setDraft({ ...draft, caregiverRole: String(event.detail.value) })
                      return event.detail.value
                    }}
                  />
                ) : null}
              </View>
            </View>
              </ScrollView>
            ) : (
              <ScrollView className='editor-tab-content' scrollY enableFlex showScrollbar={false} onTouchMove={stopModalTouchMove}>
                <View className='settings-row' onClick={openFamilyPanel}>
                  <Image className='settings-icon settings-icon--image' src={appIcons.family} mode='aspectFit' />
                  <Text className='settings-text'>家庭记录</Text>
                  <Text className='settings-chevron'>›</Text>
                </View>
                <View className='settings-row' onClick={openReminderPanel}>
                  <Image className='settings-icon settings-icon--image' src={appIcons.reminder} mode='aspectFit' />
                  <Text className='settings-text'>提醒功能</Text>
                  <Text className='settings-chevron'>›</Text>
                </View>
                <View className='settings-row' onClick={openSpeechVocabularyPanel}>
                  <Image className='settings-icon settings-icon--image' src={appIcons.voice} mode='aspectFit' />
                  <Text className='settings-text'>语音词库</Text>
                  <Text className='settings-chevron'>›</Text>
                </View>
                <View className='settings-row' onClick={() => void openActivityLog()}>
                  <Image className='settings-icon settings-icon--image' src={appIcons.family} mode='aspectFit' />
                  <Text className='settings-text'>操作日志</Text>
                  <Text className='settings-chevron'>›</Text>
                </View>
                <View className='settings-row' onClick={openDataPanel}>
                  <Image className='settings-icon settings-icon--image' src={appIcons.data} mode='aspectFit' />
                  <Text className='settings-text'>数据迁移</Text>
                  <Text className='settings-chevron'>›</Text>
                </View>
                <Button className='settings-row' openType='contact'>
                  <Image className='settings-icon settings-icon--image' src={appIcons.service} mode='aspectFit' />
                  <Text className='settings-text'>联系客服</Text>
                  <Text className='settings-chevron'>›</Text>
                </Button>
              </ScrollView>
            )}
            <View className='editor-actions'>
              {editorTab === 'profile' ? (
                <>
                  <View className='editor-btn editor-btn--ghost' onClick={() => setShowEditor(false)}>取消</View>
                  <View className='editor-btn' onClick={() => void saveBaby()}>保存</View>
                </>
              ) : (
                <>
                  <View className='editor-btn editor-btn--ghost' onClick={() => setShowEditor(false)}>关闭</View>
                  <View className='editor-btn editor-btn--danger' onClick={clearCache}>清除所有数据</View>
                </>
              )}
            </View>
          </View>
        </View>
      )}
    </View>
  )
}

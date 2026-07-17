import Taro from '@tarojs/taro'
import { callCloudFunction, initCloud } from './cloud'

export type RecordType = 'feed' | 'diaper' | 'sleep' | 'pump' | 'food' | 'temperature' | 'medicine' | 'vaccine' | 'illness' | 'growth'

export type DateTimeValue = {
  date: string
  time: string
}

export type BabyRecord = {
  id: string
  type: RecordType
  icon: string
  title: string
  detail: string
  date: string
  time: string
  meta?: Record<string, string | number | boolean | undefined>
  note?: string
  familyId?: string
  authorName?: string
  authorRole?: string
  createdAt: number
  updatedAt?: number
}

export type RecordActivity = {
  id: string
  recordId: string
  action: 'create' | 'update' | 'delete'
  title: string
  detail: string
  date: string
  time: string
  actorName: string
  actorRole: string
  createdAt: number
}

export const recordsStorageKey = 'baby-records'
const familyStorageKey = 'baby-family'
const pendingRecordMutationsStorageKey = 'baby-record-pending-mutations'

export type RecordWatcher = {
  close: () => void | Promise<void>
}

type StoredFamily = {
  id?: string
  cloudReady?: boolean
  members?: Array<{
    name?: string
    role?: string
    isOwner?: boolean
    isSelf?: boolean
  }>
}

type CloudRecord = BabyRecord & {
  _id?: string
}

type SaveRecordResponse = {
  record: CloudRecord
  deduplicated?: boolean
}

type ListRecordsResponse = {
  records: CloudRecord[]
}

type ListActivitiesResponse = {
  activities: Array<RecordActivity & { _id?: string }>
  hasMore?: boolean
}

type MutateRecordResponse = {
  record?: CloudRecord
}

type PendingRecordMutation = {
  id: string
  action: 'save' | 'update' | 'delete'
  familyId: string
  record?: BabyRecord
  createdAt: number
}

export function pad (num: number) {
  return String(num).padStart(2, '0')
}

export function todayValue () {
  const now = new Date()
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function currentTimeValue () {
  const now = new Date()
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`
}

export function nowDateTime (): DateTimeValue {
  return {
    date: todayValue(),
    time: currentTimeValue()
  }
}

export function getRecords (): BabyRecord[] {
  const records = Taro.getStorageSync<BabyRecord[]>(recordsStorageKey)
  if (!Array.isArray(records)) return []

  const normalized = records.map(normalizeLegacyBreastDetail)
  if (normalized.some((record, index) => record !== records[index])) {
    Taro.setStorageSync(recordsStorageKey, sortRecords(normalized))
  }
  return sortRecords(normalized)
}

function sortRecords (records: BabyRecord[]) {
  return [...records].sort((a, b) => {
    const dateOrder = `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)
    return dateOrder || b.createdAt - a.createdAt
  })
}

function cacheRecords (records: BabyRecord[]) {
  Taro.setStorageSync(recordsStorageKey, sortRecords(records.map(normalizeLegacyBreastDetail)))
}

function getPendingRecordMutations (): PendingRecordMutation[] {
  const pending = Taro.getStorageSync<PendingRecordMutation[]>(pendingRecordMutationsStorageKey)
  return Array.isArray(pending) ? pending : []
}

export function getPendingRecordMutationCount (familyId?: string) {
  return getPendingRecordMutations().filter(item => !familyId || item.familyId === familyId).length
}

function cachePendingRecordMutations (pending: PendingRecordMutation[]) {
  Taro.setStorageSync(pendingRecordMutationsStorageKey, pending)
}

function queueRecordMutation (mutation: Omit<PendingRecordMutation, 'createdAt'>) {
  const pending = getPendingRecordMutations()
  const existingIndex = pending.findIndex(item => item.id === mutation.id)
  const existing = existingIndex >= 0 ? pending[existingIndex] : undefined

  if (mutation.action === 'delete' && existing?.action === 'save') {
    pending.splice(existingIndex, 1)
    cachePendingRecordMutations(pending)
    return
  }

  const next: PendingRecordMutation = {
    ...mutation,
    createdAt: existing?.createdAt || Date.now()
  }

  if (existing?.action === 'save' && mutation.action === 'update') {
    next.action = 'save'
  }

  if (existingIndex >= 0) pending.splice(existingIndex, 1, next)
  else pending.push(next)
  cachePendingRecordMutations(pending)
}

function mergePendingRecords (records: BabyRecord[], familyId: string) {
  let next = records
  for (const mutation of getPendingRecordMutations().filter(item => item.familyId === familyId)) {
    if (mutation.action === 'delete') {
      next = next.filter(record => record.id !== mutation.id)
    } else if (mutation.record) {
      const exists = next.some(record => record.id === mutation.id)
      next = exists
        ? next.map(record => record.id === mutation.id ? mutation.record as BabyRecord : record)
        : [mutation.record, ...next]
    }
  }
  return sortRecords(next)
}

function normalizeLegacyBreastDetail (record: BabyRecord): BabyRecord {
  const isBreastFeed = record.type === 'feed' && (record.meta?.feedKind === 'breast' || record.title.includes('母乳亲喂'))
  if (!isBreastFeed || !/[左右]\d+:\d{2}/.test(record.detail)) return record

  return {
    ...record,
    detail: record.detail.replace(/([左右])(\d+):(\d{2})/g, (_match, side, minuteText, secondText) => {
      const minutes = Number(minuteText)
      const seconds = Number(secondText)
      return `${side}${minutes}分钟${seconds > 0 ? `${seconds}秒` : ''}`
    })
  }
}

function toTimestamp (value: unknown) {
  if (typeof value === 'number') return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    return Number.isNaN(parsed) ? Date.now() : parsed
  }
  if (value instanceof Date) return value.getTime()
  return Date.now()
}

function normalizeRecord (record: CloudRecord): BabyRecord {
  return normalizeLegacyBreastDetail({
    ...record,
    id: record.id || record._id || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    createdAt: toTimestamp(record.createdAt),
    updatedAt: record.updatedAt ? toTimestamp(record.updatedAt) : undefined
  })
}

function getCurrentRecorder () {
  const family = Taro.getStorageSync<StoredFamily>(familyStorageKey)
  const currentMember = family?.members?.find(member => member.isSelf) || family?.members?.find(member => member.isOwner) || family?.members?.[0]
  return {
    familyId: family?.cloudReady ? family.id : undefined,
    authorName: currentMember?.name || '我',
    authorRole: currentMember?.role || '记录人'
  }
}

function getCurrentCloudFamilyId () {
  const family = Taro.getStorageSync<StoredFamily>(familyStorageKey)
  return family?.cloudReady ? family.id : undefined
}

async function syncPendingRecordMutations (familyId?: string) {
  if (!familyId || !initCloud()) return false

  const pending = getPendingRecordMutations()
  const remaining: PendingRecordMutation[] = []
  let records = getRecords()
  let changed = false

  for (const mutation of pending) {
    if (mutation.familyId !== familyId) {
      remaining.push(mutation)
      continue
    }

    try {
      if (mutation.action === 'save' && mutation.record) {
        const response = await callCloudFunction<SaveRecordResponse>('records', {
          action: 'save',
          record: mutation.record
        })
        const saved = normalizeRecord(response.record)
        records = records.map(record => record.id === mutation.id ? saved : record)
        changed = true
      } else if (mutation.action === 'update' && mutation.record) {
        const response = await callCloudFunction<MutateRecordResponse>('records', {
          action: 'update',
          id: mutation.id,
          record: mutation.record
        })
        const saved = response.record ? normalizeRecord(response.record) : mutation.record
        records = records.map(record => record.id === mutation.id ? saved : record)
        changed = true
      } else if (mutation.action === 'delete') {
        await callCloudFunction('records', {
          action: 'delete',
          id: mutation.id,
          familyId: mutation.familyId
        })
        changed = true
      }
    } catch (error) {
      console.warn('同步待处理记录失败，稍后重试', error)
      remaining.push(mutation)
    }
  }

  cachePendingRecordMutations(remaining)
  if (changed) cacheRecords(records)
  return changed
}

export async function retryPendingRecordMutations (familyId?: string) {
  await syncPendingRecordMutations(familyId)
  return getPendingRecordMutationCount(familyId)
}

export async function saveRecord (record: Omit<BabyRecord, 'id' | 'createdAt'>) {
  const records = getRecords()
  const recorder = getCurrentRecorder()
  const next: BabyRecord = {
    ...record,
    familyId: record.familyId || recorder.familyId,
    authorName: record.authorName || recorder.authorName,
    authorRole: record.authorRole || recorder.authorRole,
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    createdAt: Date.now()
  }

  if (next.familyId && next.familyId === getCurrentCloudFamilyId() && initCloud()) {
    try {
      const response = await callCloudFunction<SaveRecordResponse>('records', {
        action: 'save',
        record: next
      })
      const saved = normalizeRecord(response.record)
      cacheRecords([saved, ...records.filter(item => item.id !== saved.id)])
      return saved
    } catch (error) {
      console.warn('保存云端记录失败，已加入待同步队列', error)
      queueRecordMutation({ id: next.id, action: 'save', familyId: next.familyId, record: next })
    }
  }

  cacheRecords([next, ...records])
  return next
}

export async function updateRecord (id: string, patch: Partial<Omit<BabyRecord, 'id' | 'createdAt'>>) {
  const records = getRecords()
  const current = records.find(record => record.id === id)
  if (!current) return null

  const next: BabyRecord = {
    ...current,
    ...patch,
    id,
    createdAt: current.createdAt,
    updatedAt: Date.now()
  }

  if (next.familyId && next.familyId === getCurrentCloudFamilyId() && initCloud()) {
    try {
      const response = await callCloudFunction<MutateRecordResponse>('records', {
        action: 'update',
        id,
        record: next
      })
      const saved = response.record ? normalizeRecord(response.record) : next
      cacheRecords(records.map(item => item.id === id ? saved : item))
      return saved
    } catch (error) {
      console.warn('更新云端记录失败，已加入待同步队列', error)
      queueRecordMutation({ id: next.id, action: 'update', familyId: next.familyId, record: next })
    }
  }

  cacheRecords(records.map(item => item.id === id ? next : item))
  return next
}

export async function deleteRecord (id: string) {
  const records = getRecords()
  const current = records.find(record => record.id === id)
  if (!current) return false

  if (current.familyId && current.familyId === getCurrentCloudFamilyId() && initCloud()) {
    try {
      await callCloudFunction('records', {
        action: 'delete',
        id,
        familyId: current.familyId
      })
    } catch (error) {
      console.warn('删除云端记录失败，已加入待同步队列', error)
      queueRecordMutation({ id: current.id, action: 'delete', familyId: current.familyId })
    }
  }

  cacheRecords(records.filter(record => record.id !== id))
  return true
}

export async function removeAllRecordsForFamily (familyId?: string) {
  const targetFamilyId = familyId || getCurrentCloudFamilyId()
  if (!targetFamilyId || !initCloud()) {
    cacheRecords([])
    return false
  }

  try {
    await callCloudFunction('records', {
      action: 'removeAllForFamily',
      familyId: targetFamilyId
    })
    cacheRecords([])
    return true
  } catch (error) {
    console.warn('清除云端记录失败，已保留本地缓存', error)
    return false
  }
}

export async function fetchRecordsFromCloud (familyId?: string) {
  if (!familyId || !initCloud()) return getRecords()

  try {
    await syncPendingRecordMutations(familyId)
    const response = await callCloudFunction<ListRecordsResponse>('records', {
      action: 'list',
      familyId
    })
    const records = mergePendingRecords(response.records.map(normalizeRecord), familyId)
    cacheRecords(records)
    return records
  } catch (error) {
    console.warn('读取云端记录失败，使用本地缓存', error)
    return getRecords()
  }
}

export async function fetchRecordActivitiesFromCloud (familyId?: string, page = 0, pageSize = 20): Promise<{ activities: RecordActivity[], hasMore: boolean }> {
  if (!familyId || !initCloud()) return { activities: [], hasMore: false }

  try {
    const response = await callCloudFunction<ListActivitiesResponse>('records', {
      action: 'listActivities',
      familyId,
      page,
      pageSize
    })
    return {
      activities: (response.activities || []).map(activity => ({
      ...activity,
      id: activity.id || activity._id || `${activity.createdAt}-${activity.recordId}`,
      createdAt: toTimestamp(activity.createdAt)
      })),
      hasMore: Boolean(response.hasMore)
    }
  } catch (error) {
    console.warn('读取协作记录失败', error)
    return { activities: [], hasMore: false }
  }
}

export function watchFamilyRecords (
  familyId: string | undefined,
  onChange: (records: BabyRecord[]) => void,
  onError?: (error: unknown) => void
): RecordWatcher | null {
  if (!familyId || !initCloud()) return null

  let closed = false
  const refresh = () => {
    void fetchRecordsFromCloud(familyId)
      .then(records => {
        if (!closed) onChange(records)
      })
      .catch(error => {
        if (!closed) onError?.(error)
      })
  }
  const timer = setInterval(refresh, 15000)
  refresh()

  return {
    close: () => {
      closed = true
      clearInterval(timer)
    }
  }
}

export function formatDateLabel (date: string) {
  if (!date) return '稍后填写'
  if (date === todayValue()) return '今天'

  const now = new Date()
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  const yesterdayValue = `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}`
  if (date === yesterdayValue) return '昨天'

  const [, month, day] = date.split('-')
  return `${Number(month)}月${Number(day)}日`
}

export function relativeRecordLabel (record?: BabyRecord) {
  if (!record) return '未开始'
  if (record.date === todayValue()) return `${record.time}`
  return `${formatDateLabel(record.date)} ${record.time}`
}

export function countToday (records: BabyRecord[], type: RecordType) {
  const today = todayValue()
  return records.filter(record => record.type === type && record.date === today).length
}

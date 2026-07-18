import Taro from '@tarojs/taro'
import { callCloudFunction, initCloud } from './cloud'
import { getCachedFamily } from './family'
import { getRecords, type BabyRecord } from './records'

export type MedicinePlan = {
  id: string
  name: string
  dosage: string
  unit?: string
  intervalHours: number
  frequencyMode?: 'daily' | 'interval' | 'as-needed'
  dailyFrequency?: number
  scheduleTimes?: string[]
  startDate?: string
  endDate: string
  route?: string
  note?: string
  enabled: boolean
  createdAt: number
}

export type GrowthRecord = {
  id: string
  date: string
  weightKg: string
  heightCm: string
  headCm: string
  note: string
  createdAt: number
}

export type CareData = {
  medicinePlans: MedicinePlan[]
  growthRecords: GrowthRecord[]
  updatedAt: number
}

export type CareSyncResult = {
  ok: boolean
  data: CareData
  conflict?: boolean
  error?: string
}

export const careDataStorageKey = 'baby-care-data'

export function getCareData (): CareData {
  const saved = Taro.getStorageSync<Partial<CareData>>(careDataStorageKey)
  return {
    medicinePlans: Array.isArray(saved?.medicinePlans) ? saved.medicinePlans : [],
    growthRecords: Array.isArray(saved?.growthRecords) ? saved.growthRecords.sort((a, b) => b.date.localeCompare(a.date)) : [],
    updatedAt: Number(saved?.updatedAt) || 0
  }
}

export function saveCareData (data: CareData) {
  Taro.setStorageSync(careDataStorageKey, data)
}

export function getMedicinePlans () {
  return getCareData().medicinePlans.filter(plan => plan.enabled)
}

export async function saveMedicinePlans (medicinePlans: MedicinePlan[]): Promise<CareSyncResult> {
  const next = { ...getCareData(), medicinePlans }
  const result = await syncCareDataToCloud(next)
  if (result.ok || result.conflict) saveCareData(result.data)
  return result
}

export function medicinePlanDailyTarget (plan: MedicinePlan) {
  if (plan.frequencyMode === 'as-needed') return 0
  if (plan.frequencyMode === 'daily') return Math.max(1, Math.min(4, Number(plan.dailyFrequency) || 1))
  if (plan.frequencyMode === 'interval' && Number(plan.intervalHours) > 24) return 0
  return Math.max(1, Math.round(24 / Math.max(1, Number(plan.intervalHours) || 24)))
}

export function medicinePlanProgress (plan: MedicinePlan, date: string, records: BabyRecord[] = getRecords()) {
  const target = medicinePlanDailyTarget(plan)
  const taken = records.filter(record => record.type === 'medicine' && record.date === date && String(record.meta?.planId || '') === plan.id).length
  return { taken, target, percentage: target > 0 ? Math.min(100, Math.round((taken / target) * 100)) : 0 }
}

function dateAtStartOfDay (date: string) {
  const [year, month, day] = date.split('-').map(Number)
  const value = new Date(year, month - 1, day)
  return Number.isNaN(value.getTime()) ? null : value
}

function dateAtTime (date: string, time: string, endOfDay = false) {
  const base = dateAtStartOfDay(date)
  if (!base) return null
  const [hour, minute] = String(time || '').split(':').map(Number)
  base.setHours(
    endOfDay ? 23 : Number.isFinite(hour) ? hour : 0,
    endOfDay ? 59 : Number.isFinite(minute) ? minute : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 999 : 0
  )
  return base
}

export function medicinePlanOverallProgress (plan: MedicinePlan, records: BabyRecord[] = getRecords()) {
  const recorded = records.filter(record => record.type === 'medicine' && String(record.meta?.planId || '') === plan.id && (!plan.startDate || record.date >= plan.startDate) && (!plan.endDate || record.date <= plan.endDate)).length
  if (!plan.startDate || !plan.endDate || plan.frequencyMode === 'as-needed') {
    return { recorded, total: 0, percentage: 0, hasTotal: false }
  }
  const start = dateAtStartOfDay(plan.startDate)
  const end = dateAtStartOfDay(plan.endDate)
  if (!start || !end || end < start) return { recorded, total: 0, percentage: 0, hasTotal: false }

  const days = Math.floor((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) + 1
  const total = plan.frequencyMode === 'interval'
    ? (() => {
        const firstTime = Array.isArray(plan.scheduleTimes) ? plan.scheduleTimes[0] || '00:00' : '00:00'
        const startsAt = dateAtTime(plan.startDate, firstTime)
        const endsAt = dateAtTime(plan.endDate, '', true)
        if (!startsAt || !endsAt || endsAt < startsAt) return 0
        const intervalMs = Math.max(1, Number(plan.intervalHours) || 24) * 60 * 60 * 1000
        return Math.max(1, Math.floor((endsAt.getTime() - startsAt.getTime()) / intervalMs) + 1)
      })()
    : days * medicinePlanDailyTarget(plan)
  return { recorded, total, percentage: Math.min(100, Math.round((recorded / total) * 100)), hasTotal: true }
}

function normalizeCareData (value: Partial<CareData> | null | undefined): CareData {
  return {
    medicinePlans: Array.isArray(value?.medicinePlans) ? value.medicinePlans : [],
    growthRecords: Array.isArray(value?.growthRecords)
      ? value.growthRecords.sort((a, b) => b.date.localeCompare(a.date))
      : [],
    updatedAt: Number(value?.updatedAt) || 0
  }
}

function errorMessage (error: unknown) {
  return error instanceof Error ? error.message : String(error || '未知错误')
}

export async function fetchCareDataFromCloud (): Promise<CareData | null> {
  const family = getCachedFamily()
  if (!family?.cloudReady || !family.id || !initCloud()) return null

  try {
    const response = await callCloudFunction<{ careData?: Partial<CareData> }>('family', {
      action: 'getCareData',
      familyId: family.id
    })
    const data = normalizeCareData(response.careData)
    saveCareData(data)
    return data
  } catch (error) {
    console.warn('读取家庭照护数据失败', error)
    return null
  }
}

export async function syncCareDataToCloud (data: CareData): Promise<CareSyncResult> {
  const family = getCachedFamily()
  if (!family?.cloudReady || !family.id || !initCloud()) {
    return { ok: false, data, error: '云端家庭尚未连接' }
  }

  try {
    const response = await callCloudFunction<{ ok?: boolean, conflict?: boolean, careData?: Partial<CareData> }>('family', {
      action: 'saveCareData',
      familyId: family.id,
      careData: normalizeCareData(data),
      expectedUpdatedAt: data.updatedAt
    })
    const next = normalizeCareData(response.careData || data)
    if (response.conflict) return { ok: false, conflict: true, data: next }
    if (response.ok === false) return { ok: false, data: next, error: '云端未确认保存' }
    return { ok: true, data: next }
  } catch (error) {
    console.warn('同步家庭照护数据失败', error)
    return { ok: false, data, error: errorMessage(error) }
  }
}

export async function clearCareDataFromCloud (): Promise<CareSyncResult> {
  const family = getCachedFamily()
  const local = getCareData()
  if (!family?.cloudReady || !family.id || !initCloud()) {
    return { ok: false, data: local, error: '云端家庭尚未连接' }
  }

  try {
    const response = await callCloudFunction<{ ok?: boolean, careData?: Partial<CareData> }>('family', {
      action: 'clearCareData',
      familyId: family.id
    })
    const data = normalizeCareData(response.careData)
    if (response.ok === false) return { ok: false, data, error: '云端未确认清除' }
    saveCareData(data)
    return { ok: true, data }
  } catch (error) {
    console.warn('清除家庭照护数据失败', error)
    return { ok: false, data: local, error: errorMessage(error) }
  }
}

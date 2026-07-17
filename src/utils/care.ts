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
}

export const careDataStorageKey = 'baby-care-data'

export function getCareData (): CareData {
  const saved = Taro.getStorageSync<Partial<CareData>>(careDataStorageKey)
  return {
    medicinePlans: Array.isArray(saved?.medicinePlans) ? saved.medicinePlans : [],
    growthRecords: Array.isArray(saved?.growthRecords) ? saved.growthRecords.sort((a, b) => b.date.localeCompare(a.date)) : []
  }
}

export function saveCareData (data: CareData) {
  Taro.setStorageSync(careDataStorageKey, data)
}

export function getMedicinePlans () {
  return getCareData().medicinePlans.filter(plan => plan.enabled)
}

export function saveMedicinePlans (medicinePlans: MedicinePlan[]) {
  const next = { ...getCareData(), medicinePlans }
  saveCareData(next)
  void syncCareDataToCloud(next)
  return next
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
    ? Math.max(1, Math.floor(((days - 1) * 24) / Math.max(1, Number(plan.intervalHours) || 24)) + 1)
    : days * medicinePlanDailyTarget(plan)
  return { recorded, total, percentage: Math.min(100, Math.round((recorded / total) * 100)), hasTotal: true }
}

function normalizeCareData (value: Partial<CareData> | null | undefined): CareData {
  return {
    medicinePlans: Array.isArray(value?.medicinePlans) ? value.medicinePlans : [],
    growthRecords: Array.isArray(value?.growthRecords)
      ? value.growthRecords.sort((a, b) => b.date.localeCompare(a.date))
      : []
  }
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

export async function syncCareDataToCloud (data: CareData) {
  const family = getCachedFamily()
  if (!family?.cloudReady || !family.id || !initCloud()) return false

  try {
    await callCloudFunction('family', {
      action: 'saveCareData',
      familyId: family.id,
      careData: normalizeCareData(data)
    })
    return true
  } catch (error) {
    console.warn('同步家庭照护数据失败', error)
    return false
  }
}

export async function clearCareDataFromCloud () {
  const family = getCachedFamily()
  if (!family?.cloudReady || !family.id || !initCloud()) return false

  try {
    await callCloudFunction('family', { action: 'clearCareData', familyId: family.id })
    return true
  } catch (error) {
    console.warn('清除家庭照护数据失败', error)
    return false
  }
}

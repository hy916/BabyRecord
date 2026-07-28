import Taro from '@tarojs/taro'
import type { StoredBabyInfo } from './baby'
import { callCloudFunction, initCloud } from './cloud'

export const familyStorageKey = 'baby-family'

export type FamilyMember = {
  id: string
  name: string
  role: string
  joinedAt: number
  isOwner?: boolean
  isSelf?: boolean
}

export type FamilyBabyInfo = Omit<StoredBabyInfo, 'caregiverRole'>

export type FamilyInfo = {
  id: string
  babyName: string
  babyInfo?: FamilyBabyInfo
  familyCode?: string
  createdAt: number
  members: FamilyMember[]
  cloudReady?: boolean
}

type CloudFamily = Omit<FamilyInfo, 'id'> & {
  _id?: string
  id?: string
}

type FamilyResponse = {
  family: CloudFamily | null
}

type InviteResponse = {
  token: string
}

type SimpleResponse = {
  ok?: boolean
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

export function normalizeFamily (family: CloudFamily): FamilyInfo {
  return {
    id: family.id || family._id || '',
    babyName: family.babyName || '',
    babyInfo: family.babyInfo,
    familyCode: family.familyCode || '',
    createdAt: toTimestamp(family.createdAt),
    members: Array.isArray(family.members) ? family.members : [],
    cloudReady: true
  }
}

export function getCachedFamily () {
  return Taro.getStorageSync<FamilyInfo>(familyStorageKey)
}

export function cacheFamily (family: FamilyInfo) {
  Taro.setStorageSync(familyStorageKey, family)
}

// 模块级在途请求守卫：避免同一时刻并发调用 ensureFamily 云函数。
// 否则两次 createFamily 事务会同时写同一份 family_bindings 文档，
// 触发 -501001 TransactionConflict。并发调用共享同一个 Promise。
let ensureCloudFamilyInFlight: Promise<FamilyInfo | null> | null = null

export async function ensureCloudFamily (family: FamilyInfo, babyName: string, babyInfo?: FamilyBabyInfo) {
  if (!initCloud()) return family

  // 复用在途请求，串行化对云端的并发写，从根源消除事务冲突。
  if (ensureCloudFamilyInFlight) return ensureCloudFamilyInFlight

  const run = async (): Promise<FamilyInfo | null> => {
    try {
      const response = await callCloudFunction<FamilyResponse>('family', {
        action: 'ensureFamily',
        familyId: family.id,
        babyName,
        babyInfo
      })
      if (!response.family) return null
      const next = normalizeFamily(response.family)
      cacheFamily(next)
      return next
    } catch (error) {
      if (String(error).includes('你已被移出该家庭')) throw error
      // TransactionConflict(-501001) 是并发写冲突（通常是另一个在途的
      // ensureFamily 调用），属于良性瞬时错误：本次云端同步不启用，但后续
      // 任意同步操作会重试并自动恢复，不必以告警惊扰用户。
      const message = String(error)
      if (message.includes('TransactionConflict') || message.includes('-501001')) {
        console.debug('[family] 云端家庭初始化遇到并发写冲突，稍后同步时自动重试', error)
        return null
      }
      console.warn('初始化云端家庭失败，暂不启用云端同步', error)
      return null
    } finally {
      ensureCloudFamilyInFlight = null
    }
  }

  ensureCloudFamilyInFlight = run()
  return ensureCloudFamilyInFlight
}

export async function restoreCloudFamily () {
  if (!initCloud()) return null

  try {
    const response = await callCloudFunction<FamilyResponse>('family', { action: 'restoreFamily' })
    if (!response.family) return null
    const next = normalizeFamily(response.family)
    cacheFamily(next)
    return next
  } catch (error) {
    console.warn('恢复云端家庭失败', error)
    throw error
  }
}

export async function updateCloudFamilyBaby (familyId: string, babyName: string, babyInfo?: FamilyBabyInfo) {
  if (!familyId || !initCloud()) return null

  try {
    const response = await callCloudFunction<FamilyResponse>('family', {
      action: 'updateBaby',
      familyId,
      babyName,
      babyInfo
    })
    if (!response.family) return null
    const next = normalizeFamily(response.family)
    cacheFamily(next)
    return next
  } catch (error) {
    console.warn('更新云端宝宝信息失败', error)
    return null
  }
}

export async function updateCloudFamilyMemberRole (familyId: string, role: string) {
  if (!familyId || !initCloud()) return null

  try {
    const response = await callCloudFunction<FamilyResponse>('family', {
      action: 'updateMyRole',
      familyId,
      role
    })
    if (!response.family) return null
    const next = normalizeFamily(response.family)
    cacheFamily(next)
    return next
  } catch (error) {
    console.warn('更新家庭身份失败', error)
    return null
  }
}

export async function removeCloudFamilyMember (familyId: string, memberId: string) {
  if (!familyId || !memberId || !initCloud()) return null

  const response = await callCloudFunction<FamilyResponse>('family', {
    action: 'removeFamilyMember',
    familyId,
    memberId
  })
  if (!response.family) return null
  const next = normalizeFamily(response.family)
  cacheFamily(next)
  return next
}

export async function leaveCloudFamily (familyId: string) {
  if (!familyId || !initCloud()) return false

  const response = await callCloudFunction<SimpleResponse>('family', {
    action: 'leaveFamily',
    familyId
  })
  return response.ok !== false
}

export async function transferCloudFamilyOwnership (familyId: string, memberId: string) {
  if (!familyId || !memberId || !initCloud()) return null

  const response = await callCloudFunction<FamilyResponse>('family', {
    action: 'transferFamilyOwnership',
    familyId,
    memberId
  })
  if (!response.family) return null
  const next = normalizeFamily(response.family)
  cacheFamily(next)
  return next
}

export async function createFamilyInvite (familyId: string) {
  if (!familyId || !initCloud()) return ''

  try {
    const response = await callCloudFunction<InviteResponse>('family', {
      action: 'createInvite',
      familyId
    })
    return response.token
  } catch (error) {
    console.warn('创建云端邀请失败', error)
    return ''
  }
}

export async function joinFamilyByInvite (token: string, fallbackFamilyId: string, fallbackRole: string, fallbackBabyName: string) {
  if (!initCloud()) return null

  try {
    const response = await callCloudFunction<FamilyResponse>('family', {
      action: 'joinFamily',
      token,
      familyId: fallbackFamilyId,
      role: fallbackRole,
      babyName: fallbackBabyName
    })
    if (!response.family) return null
    const next = normalizeFamily(response.family)
    cacheFamily(next)
    return next
  } catch (error) {
    console.warn('加入云端家庭失败', error)
    throw error
  }
}

export type QuickActionConfig = {
  ok?: boolean
  quickActionOrder: string[]
  quickActionTypes?: string[]
  quickActionColumns?: number
}

export async function syncQuickActionConfigToCloud (order: string[], types: string[], columns: number) {
  if (!initCloud() || order.length === 0) return

  try {
    await callCloudFunction<QuickActionConfig>('family', {
      action: 'saveQuickActionOrder',
      quickActionOrder: order,
      quickActionTypes: types,
      quickActionColumns: columns
    })
  } catch (error) {
    console.warn('同步快捷操作顺序到云端失败', error)
  }
}

export async function fetchCloudQuickActionConfig () {
  if (!initCloud()) return null

  try {
    const response = await callCloudFunction<QuickActionConfig>('family', {
      action: 'getQuickActionOrder'
    })
    return {
      quickActionOrder: Array.isArray(response.quickActionOrder) ? response.quickActionOrder : [],
      quickActionTypes: Array.isArray(response.quickActionTypes) ? response.quickActionTypes : undefined,
      quickActionColumns: response.quickActionColumns === 4 ? 4 : response.quickActionColumns === 3 ? 3 : undefined
    }
  } catch (error) {
    console.warn('拉取云端快捷操作顺序失败', error)
    return null
  }
}

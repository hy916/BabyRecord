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
  family: CloudFamily
}

type InviteResponse = {
  token: string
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

export async function ensureCloudFamily (family: FamilyInfo, babyName: string, babyInfo?: FamilyBabyInfo) {
  if (!initCloud()) return family

  try {
    const response = await callCloudFunction<FamilyResponse>('family', {
      action: 'ensureFamily',
      familyId: family.id,
      babyName,
      babyInfo
    })
    const next = normalizeFamily(response.family)
    cacheFamily(next)
    return next
  } catch (error) {
    if (String(error).includes('你已被移出该家庭')) throw error
    console.warn('初始化云端家庭失败，暂不启用云端同步', error)
    return null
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
    const next = normalizeFamily(response.family)
    cacheFamily(next)
    return next
  } catch (error) {
    console.warn('更新云端宝宝信息失败', error)
    // 从其他账号导入的数据 familyId 不属于当前用户，自动创建新家庭
    const errMsg = String(error)
    if (errMsg.includes('无权访问') || errMsg.includes('FUNCTIONS_EXECUTE_FAIL')) {
      try {
        const response = await callCloudFunction<FamilyResponse>('family', {
          action: 'ensureFamily',
          familyId: '',
          babyName,
          babyInfo
        })
        const next = normalizeFamily(response.family)
        cacheFamily(next)
        return next
      } catch (fallbackError) {
        console.warn('自动创建家庭失败', fallbackError)
        return null
      }
    }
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
  const next = normalizeFamily(response.family)
  cacheFamily(next)
  return next
}

export async function createFamilyInvite (familyId: string, role: string) {
  if (!familyId || !initCloud()) return ''

  try {
    const response = await callCloudFunction<InviteResponse>('family', {
      action: 'createInvite',
      familyId,
      role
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
    const next = normalizeFamily(response.family)
    cacheFamily(next)
    return next
  } catch (error) {
    console.warn('加入云端家庭失败', error)
    return null
  }
}

export async function joinFamilyByCode (familyCode: string, role: string = '家人', babyName: string = '') {
  if (!initCloud()) return null

  try {
    const response = await callCloudFunction<FamilyResponse>('family', {
      action: 'joinByFamilyCode',
      familyCode,
      role,
      babyName
    })
    const next = normalizeFamily(response.family)
    cacheFamily(next)
    return next
  } catch (error) {
    console.warn('通过家庭号加入失败', error)
    throw error
  }
}

type QuickActionOrderResponse = {
  ok?: boolean
  quickActionOrder: string[]
}

export async function syncQuickActionOrderToCloud (order: string[]) {
  if (!initCloud() || order.length === 0) return

  try {
    await callCloudFunction<QuickActionOrderResponse>('family', {
      action: 'saveQuickActionOrder',
      quickActionOrder: order
    })
  } catch (error) {
    console.warn('同步快捷操作顺序到云端失败', error)
  }
}

export async function fetchCloudQuickActionOrder () {
  if (!initCloud()) return null

  try {
    const response = await callCloudFunction<QuickActionOrderResponse>('family', {
      action: 'getQuickActionOrder'
    })
    return Array.isArray(response.quickActionOrder) ? response.quickActionOrder : null
  } catch (error) {
    console.warn('拉取云端快捷操作顺序失败', error)
    return null
  }
}

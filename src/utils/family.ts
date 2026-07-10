import Taro from '@tarojs/taro'
import { callCloudFunction, initCloud } from './cloud'

export const familyStorageKey = 'baby-family'

export type FamilyMember = {
  id: string
  name: string
  role: string
  joinedAt: number
  isOwner?: boolean
}

export type FamilyInfo = {
  id: string
  babyName: string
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

export async function ensureCloudFamily (family: FamilyInfo, babyName: string) {
  if (!initCloud()) return family

  try {
    const response = await callCloudFunction<FamilyResponse>('family', {
      action: 'ensureFamily',
      familyId: family.id,
      babyName
    })
    const next = normalizeFamily(response.family)
    cacheFamily(next)
    return next
  } catch (error) {
    console.warn('初始化云端家庭失败，暂不启用云端同步', error)
    return null
  }
}

export async function updateCloudFamilyBaby (familyId: string, babyName: string) {
  if (!familyId || !initCloud()) return null

  try {
    const response = await callCloudFunction<FamilyResponse>('family', {
      action: 'updateBaby',
      familyId,
      babyName
    })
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
    const next = normalizeFamily(response.family)
    cacheFamily(next)
    return next
  } catch (error) {
    console.warn('更新家庭身份失败', error)
    return null
  }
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

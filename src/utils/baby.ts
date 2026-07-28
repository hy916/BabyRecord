import Taro from '@tarojs/taro'

export const babyStorageKey = 'baby-info'

export type BabyInfo = {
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

export type StoredBabyInfo = {
  name?: string
  gender?: string
  birthday?: string
  birthTime?: string
  birthWeight?: string
  birthLength?: string
  gestationalWeeks?: string
  gestationalDays?: string
  deliveryType?: string
  caregiverRole?: string
}

const requiredBabyFields: Array<keyof StoredBabyInfo> = [
  'name',
  'birthday'
]

function hasValue (value?: string) {
  return Boolean(String(value || '').trim())
}

export function getSavedBabyInfo () {
  return Taro.getStorageSync<StoredBabyInfo>(babyStorageKey)
}

export function isBabyInfoComplete (baby = getSavedBabyInfo()) {
  return requiredBabyFields.every(field => hasValue(baby?.[field]))
}

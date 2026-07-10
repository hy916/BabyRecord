import Taro from '@tarojs/taro'

export const babyStorageKey = 'baby-info'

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
  'gender',
  'birthday',
  'birthTime',
  'birthWeight',
  'birthLength',
  'gestationalWeeks',
  'gestationalDays',
  'deliveryType',
  'caregiverRole'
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

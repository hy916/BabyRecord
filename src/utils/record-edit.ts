import Taro from '@tarojs/taro'
import { BabyRecord, RecordType, deleteRecord, getRecords } from './records'

export const lastMutatedRecordStorageKey = 'baby-last-mutated-record-id'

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

export function parseEditId (value: unknown) {
  return typeof value === 'string' ? decodeURIComponent(value) : ''
}

export function getEditRecord (id: string | undefined, type: RecordType) {
  if (!id) return undefined
  return getRecords().find(record => record.id === id && record.type === type)
}

export function routeForRecordEdit (record: BabyRecord) {
  const query = `editId=${encodeURIComponent(record.id)}`
  if (record.type === 'feed') {
    const feedKind = String(record.meta?.feedKind || (record.title.includes('母乳亲喂') ? 'breast' : record.title.includes('母乳瓶喂') ? 'bottle' : 'formula'))
    return `/pages/feed/index?tab=${feedKind}&${query}`
  }

  const pathByType: Record<Exclude<RecordType, 'feed'>, string> = {
    diaper: '/pages/diaper/index',
    sleep: '/pages/sleep/index',
    pump: '/pages/pump/index',
    food: '/pages/food/index',
    temperature: '/pages/temperature/index',
    medicine: '/pages/medicine/index',
    vaccine: '/pages/vaccine/index',
    illness: '/pages/illness/index',
    growth: '/pages/growth/index'
  }
  return `${pathByType[record.type]}?${query}`
}

export function markRecordMutation (recordId?: string) {
  if (recordId) Taro.setStorageSync(lastMutatedRecordStorageKey, recordId)
}

export function backAfterMutation (recordId?: string) {
  markRecordMutation(recordId)
  setTimeout(() => Taro.navigateBack(), 500)
}

export function confirmDeleteRecord (record: BabyRecord, afterDelete = backAfterMutation) {
  Taro.showModal({
    title: '删除记录',
    content: `确定删除这条${recordTypeLabels[record.type]}记录吗？`,
    confirmText: '删除',
    confirmColor: '#f75b9c',
    success: result => {
      if (!result.confirm) return
      void deleteRecord(record.id).then(deleted => {
        if (!deleted) {
          Taro.showToast({ title: '记录已被其他成员修改，请刷新后重试', icon: 'none' })
          return
        }
        Taro.showToast({ title: '已删除', icon: 'success' })
        afterDelete()
      })
    }
  })
}

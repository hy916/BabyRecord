import Taro from '@tarojs/taro'
import { callCloudFunction, initCloud } from './cloud'
import { familyStorageKey, type FamilyInfo } from './family'
import { RecordType } from './records'

export const reminderStorageKey = 'baby-reminder-settings'
export const feedReminderTemplateId = typeof RECORD_REMINDER_TEMPLATE_ID === 'string'
  ? RECORD_REMINDER_TEMPLATE_ID
  : ''
export const medicineReminderTemplateId = typeof MEDICINE_REMINDER_TEMPLATE_ID === 'string'
  ? MEDICINE_REMINDER_TEMPLATE_ID
  : ''
export const reminderTemplateId = feedReminderTemplateId
export const reminderTemplateIds: Partial<Record<RecordType, string>> = {
  feed: feedReminderTemplateId,
  medicine: medicineReminderTemplateId
}

export type ReminderSettings = {
  enabled: boolean
  time: string
  times: Partial<Record<RecordType, string>>
  items: Record<RecordType, boolean>
  subscribeAccepted?: boolean
}

export function createDefaultReminderSettings (): ReminderSettings {
  return {
    enabled: false,
    time: '20:00',
    times: {
      feed: '20:00',
      medicine: '20:00'
    },
    subscribeAccepted: false,
    items: {
      feed: true,
      diaper: false,
      sleep: false,
      pump: false,
      food: false,
      temperature: false,
      medicine: false,
      vaccine: false,
      illness: false
    }
  }
}

export function normalizeReminderSettings (saved?: Partial<ReminderSettings>): ReminderSettings {
  const defaults = createDefaultReminderSettings()
  const fallbackTime = saved?.time || defaults.time
  const savedTimes = saved?.times || {}
  return {
    enabled: Boolean(saved?.enabled),
    time: fallbackTime,
    times: {
      ...defaults.times,
      feed: savedTimes.feed || fallbackTime,
      medicine: savedTimes.medicine || fallbackTime,
      ...savedTimes
    },
    subscribeAccepted: Boolean(saved?.subscribeAccepted),
    items: {
      ...defaults.items,
      ...(saved?.items || {})
    }
  }
}

export function getReminderSettings () {
  return normalizeReminderSettings(Taro.getStorageSync<Partial<ReminderSettings>>(reminderStorageKey))
}

export function saveReminderSettings (settings: ReminderSettings) {
  Taro.setStorageSync(reminderStorageKey, normalizeReminderSettings(settings))
}

export async function syncReminderSettingsToCloud (familyId: string, settings: ReminderSettings) {
  if (!familyId || !initCloud()) return false

  try {
    await callCloudFunction('family', {
      action: 'updateReminderSettings',
      familyId,
      settings: normalizeReminderSettings(settings),
      templateId: feedReminderTemplateId,
      templateIds: reminderTemplateIds
    })
    return true
  } catch (error) {
    console.warn('同步云端提醒设置失败', error)
    return false
  }
}

export async function clearCloudReminderSettings (familyId: string) {
  if (!familyId || !initCloud()) return false

  try {
    await callCloudFunction('family', {
      action: 'clearReminderSettings',
      familyId
    })
    return true
  } catch (error) {
    console.warn('清除云端提醒设置失败', error)
    return false
  }
}

export async function requestReminderSubscription (types: RecordType[] = ['feed']) {
  const tmplIds = Array.from(new Set(types.map(type => reminderTemplateIds[type]).filter((id): id is string => Boolean(id))))
  if (tmplIds.length === 0) {
    Taro.showModal({
      title: '缺少订阅消息模板',
      content: '请先在微信公众平台配置提醒订阅消息模板，或通过构建环境变量覆盖模板 ID。',
      showCancel: false,
      confirmColor: '#f75b9c'
    })
    return false
  }

  try {
    const result = await Taro.requestSubscribeMessage({
      tmplIds
    } as unknown as Parameters<typeof Taro.requestSubscribeMessage>[0])
    const accepted = tmplIds.every(id => result[id] === 'accept')
    if (!accepted) {
      Taro.showToast({ title: '未允许订阅提醒', icon: 'none' })
    }
    return accepted
  } catch (error) {
    console.warn('记录提醒订阅授权失败', error)
    Taro.showToast({ title: '订阅授权未完成', icon: 'none' })
    return false
  }
}

export function saveFeedingReminderSettings (time: string, subscribeAccepted = true) {
  const current = getReminderSettings()
  const next = normalizeReminderSettings({
    ...current,
    enabled: true,
    time: time || current.time,
    times: {
      ...current.times,
      feed: time || current.times.feed || current.time
    },
    subscribeAccepted,
    items: {
      ...current.items,
      feed: true
    }
  })
  saveReminderSettings(next)
  const family = Taro.getStorageSync<FamilyInfo>(familyStorageKey)
  if (family?.cloudReady && family.id) {
    void syncReminderSettingsToCloud(family.id, next)
  }
  return next
}

export async function enableFeedingReminderSubscription (time?: string) {
  const accepted = await requestReminderSubscription(['feed'])
  if (!accepted) return false

  saveFeedingReminderSettings(time || getReminderSettings().time, true)
  return true
}

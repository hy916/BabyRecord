import Taro from '@tarojs/taro'
import { callCloudFunction, initCloud } from './cloud'
import { familyStorageKey, type FamilyInfo } from './family'
import { RecordType } from './records'

export const reminderStorageKey = 'baby-reminder-settings'
export const reminderTemplateId = typeof RECORD_REMINDER_TEMPLATE_ID === 'string'
  ? RECORD_REMINDER_TEMPLATE_ID
  : ''

export type ReminderSettings = {
  enabled: boolean
  time: string
  items: Record<RecordType, boolean>
  subscribeAccepted?: boolean
}

export function createDefaultReminderSettings (): ReminderSettings {
  return {
    enabled: false,
    time: '20:00',
    subscribeAccepted: false,
    items: {
      feed: true,
      diaper: true,
      sleep: true,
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
  return {
    enabled: Boolean(saved?.enabled),
    time: saved?.time || defaults.time,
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
      templateId: reminderTemplateId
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

export async function requestReminderSubscription () {
  if (!reminderTemplateId) {
    Taro.showModal({
      title: '缺少订阅消息模板',
      content: '请先在微信公众平台配置喂奶提醒订阅消息模板，或通过 TARO_APP_RECORD_REMINDER_TEMPLATE_ID 覆盖模板 ID。',
      showCancel: false,
      confirmColor: '#f75b9c'
    })
    return false
  }

  try {
    const result = await Taro.requestSubscribeMessage({
      tmplIds: [reminderTemplateId]
    } as unknown as Parameters<typeof Taro.requestSubscribeMessage>[0])
    return result[reminderTemplateId] === 'accept'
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
  const accepted = await requestReminderSubscription()
  if (!accepted) return false

  saveFeedingReminderSettings(time || getReminderSettings().time, true)
  return true
}

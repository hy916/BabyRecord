import Taro from '@tarojs/taro'
import { RecordType } from './records'

export const reminderStorageKey = 'baby-reminder-settings'
export const feedingReminderTemplateId = 'Xp1-dElxNG-SH_86m8Er-Jj11lrlCtZhF6wZnXtT_9E'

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
      temperature: false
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

export async function requestFeedingReminderSubscription () {
  try {
    const result = await Taro.requestSubscribeMessage({
      tmplIds: [feedingReminderTemplateId]
    } as unknown as Parameters<typeof Taro.requestSubscribeMessage>[0])
    return result[feedingReminderTemplateId] === 'accept'
  } catch (error) {
    console.warn('喂养提醒订阅授权失败', error)
    Taro.showToast({ title: '订阅授权未完成', icon: 'none' })
    return false
  }
}

export async function enableFeedingReminderSubscription () {
  const accepted = await requestFeedingReminderSubscription()
  if (!accepted) return false

  const current = getReminderSettings()
  const next = normalizeReminderSettings({
    ...current,
    enabled: true,
    subscribeAccepted: true,
    items: {
      ...current.items,
      feed: true
    }
  })
  saveReminderSettings(next)
  return true
}

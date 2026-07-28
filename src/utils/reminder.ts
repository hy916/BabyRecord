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
  dailyEnabled?: boolean
  time: string
  times: Partial<Record<RecordType, string>>
  items: Record<RecordType, boolean>
  subscribeAccepted?: boolean
  subscriptionTypes?: Partial<Record<'feed' | 'medicine', boolean>>
  oneTimeReminders?: OneTimeReminder[]
}

export type OneTimeReminder = {
  id: string
  type: 'feed' | 'medicine'
  title: string
  scheduledAt: number
  createdAt: number
  status?: 'pending' | 'sent' | 'failed'
  sentAt?: number
  failedAt?: number
  failureReason?: string
}

export type OneTimeReminderDraft = {
  id: string
  type: OneTimeReminder['type']
  title: string
  date: string
  time: string
}

export function createDefaultReminderSettings (): ReminderSettings {
  return {
    enabled: false,
    dailyEnabled: false,
    time: '20:00',
    times: {
      feed: '20:00',
      medicine: '20:00'
    },
    subscribeAccepted: false,
    subscriptionTypes: {},
    oneTimeReminders: [],
    items: {
      feed: true,
      diaper: false,
      sleep: false,
      pump: false,
      food: false,
      temperature: false,
      medicine: false,
      vaccine: false,
      illness: false,
      growth: false
    }
  }
}

export function normalizeReminderSettings (saved?: Partial<ReminderSettings>): ReminderSettings {
  const defaults = createDefaultReminderSettings()
  const fallbackTime = saved?.time || defaults.time
  const savedTimes = saved?.times || {}
  const items = {
    ...defaults.items,
    ...(saved?.items || {})
  }
  const rawSubscriptionTypes = saved?.subscriptionTypes || {}
  const legacyAccepted = Boolean(saved?.subscribeAccepted)
  const subscriptionTypes = {
    feed: rawSubscriptionTypes.feed === undefined ? legacyAccepted && Boolean(items.feed) : Boolean(rawSubscriptionTypes.feed),
    medicine: rawSubscriptionTypes.medicine === undefined ? legacyAccepted && Boolean(items.medicine) : Boolean(rawSubscriptionTypes.medicine)
  }
  return {
    enabled: Boolean(saved?.enabled),
    dailyEnabled: saved?.dailyEnabled === undefined ? Boolean(saved?.enabled) : Boolean(saved.dailyEnabled),
    time: fallbackTime,
    times: {
      ...defaults.times,
      feed: savedTimes.feed || fallbackTime,
      medicine: savedTimes.medicine || fallbackTime,
      ...savedTimes
    },
    subscribeAccepted: subscriptionTypes.feed || subscriptionTypes.medicine,
    subscriptionTypes,
    oneTimeReminders: Array.isArray(saved?.oneTimeReminders)
      ? saved.oneTimeReminders
        .filter((item): item is OneTimeReminder => Boolean(item?.id) && (item.type === 'feed' || item.type === 'medicine') && Number.isFinite(Number(item.scheduledAt)))
        .map(item => ({
          id: String(item.id),
          type: item.type,
          title: String(item.title || (item.type === 'feed' ? '下一次喂奶' : '按时用药')).slice(0, 20),
          scheduledAt: Number(item.scheduledAt),
          createdAt: Number(item.createdAt) || Date.now(),
          status: item.status === 'sent' || item.status === 'failed' ? item.status : 'pending',
          sentAt: Number(item.sentAt) || undefined,
          failedAt: Number(item.failedAt) || undefined,
          failureReason: String(item.failureReason || '').slice(0, 80) || undefined
        }))
      : [],
    items
  }
}

export function grantReminderSubscriptions (settings: ReminderSettings, types: Array<'feed' | 'medicine'>): ReminderSettings {
  const current = normalizeReminderSettings(settings)
  const subscriptionTypes = { ...current.subscriptionTypes }
  types.forEach(type => {
    subscriptionTypes[type] = true
  })
  return normalizeReminderSettings({
    ...current,
    subscriptionTypes,
    subscribeAccepted: types.length > 0 || current.subscribeAccepted
  })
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

export async function fetchReminderSettingsFromCloud (familyId: string) {
  if (!familyId || !initCloud()) return null
  try {
    const response = await callCloudFunction<{ settings?: Partial<ReminderSettings> | null }>('family', {
      action: 'getReminderSettings',
      familyId
    })
    return response.settings ? normalizeReminderSettings(response.settings) : null
  } catch (error) {
    console.warn('读取云端提醒状态失败', error)
    return null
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

export async function saveFeedingReminderSettings (time: string, subscribeAccepted = true): Promise<ReminderSettings | null> {
  const current = getReminderSettings()
  const next = normalizeReminderSettings({
    ...current,
    enabled: true,
    dailyEnabled: true,
    time: time || current.time,
    times: {
      ...current.times,
      feed: time || current.times.feed || current.time
    },
    subscribeAccepted,
    subscriptionTypes: {
      ...current.subscriptionTypes,
      feed: subscribeAccepted
    },
    items: {
      ...current.items,
      feed: true
    }
  })
  const family = Taro.getStorageSync<FamilyInfo>(familyStorageKey)
  if (family?.cloudReady && family.id) {
    const synced = await syncReminderSettingsToCloud(family.id, next)
    if (!synced) return null
  }
  saveReminderSettings(next)
  return next
}

export async function enableFeedingReminderSubscription (time?: string) {
  const accepted = await requestReminderSubscription(['feed'])
  if (!accepted) return false

  return Boolean(await saveFeedingReminderSettings(time || getReminderSettings().time, true))
}

export async function scheduleOneTimeReminder (input: Omit<OneTimeReminder, 'id' | 'createdAt'>) {
  const scheduledAt = Number(input.scheduledAt)
  if (!Number.isFinite(scheduledAt) || scheduledAt <= Date.now()) return false

  const current = getReminderSettings()
  const reminder: OneTimeReminder = {
    id: `voice-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    type: input.type,
    title: String(input.title || (input.type === 'feed' ? '下一次喂奶' : '按时用药')).slice(0, 20),
    scheduledAt,
    createdAt: Date.now(),
    status: 'pending'
  }
  const next = grantReminderSubscriptions({
    ...current,
    enabled: true,
    dailyEnabled: current.dailyEnabled,
    items: { ...current.items, [reminder.type]: true },
    oneTimeReminders: [
      ...(current.oneTimeReminders || []).filter(item => item.scheduledAt > Date.now() - 24 * 60 * 60 * 1000),
      reminder
    ]
  }, [reminder.type])
  const family = Taro.getStorageSync<FamilyInfo>(familyStorageKey)
  if (!family?.cloudReady || !family.id) return false
  const synced = await syncReminderSettingsToCloud(family.id, next)
  if (!synced) return false
  saveReminderSettings(next)
  return true
}

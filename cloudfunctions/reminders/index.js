const cloud = require('wx-server-sdk')
const crypto = require('crypto')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()
const reminderSettings = db.collection('reminder_settings')
const reminderLogs = db.collection('reminder_logs')
const families = db.collection('families')
const records = db.collection('records')
const members = db.collection('family_members')
const familyBindings = db.collection('family_bindings')
const defaultReminderTemplateIds = {
  feed: 'Xp1-dElxNG-SH_86m8Er-Jj11lrlCtZhF6wZnXtT_9E',
  medicine: 'pGLPWj7vUGHOHh4M_R0rHjQcMZPLR4xHr2CJiuiUFBM'
}
const validMiniprogramStates = ['formal', 'trial', 'developer']
const pageSize = 100
const reminderClaimTtl = 10 * 60 * 1000

function chinaNow () {
  return new Date(Date.now() + 8 * 60 * 60 * 1000)
}

function pad (value) {
  return String(value).padStart(2, '0')
}

function dateKey (date) {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

function minuteOfDay (time) {
  const [hour = 0, minute = 0] = String(time || '00:00').split(':').map(Number)
  return hour * 60 + minute
}

function reminderTimeFor (setting, type) {
  return setting.times?.[type] || setting.time || '20:00'
}

function familyBindingId (openid) {
  return crypto.createHash('sha256').update(String(openid)).digest('hex')
}

function subscriptionTypesFor (setting) {
  const raw = setting?.subscriptionTypes || {}
  const legacyAccepted = Boolean(setting?.subscribeAccepted)
  return {
    feed: raw.feed === undefined ? legacyAccepted && Boolean(setting?.items?.feed) : Boolean(raw.feed),
    medicine: raw.medicine === undefined ? legacyAccepted && Boolean(setting?.items?.medicine) : Boolean(raw.medicine)
  }
}

function hasReminderSubscription (setting, type) {
  return Boolean(subscriptionTypesFor(setting)[type])
}

async function consumeReminderSubscription (setting, type) {
  if (!setting?._id || (type !== 'feed' && type !== 'medicine')) return
  const now = Date.now()
  const next = await runInTransaction(async transaction => {
    const current = await transaction.collection('reminder_settings').doc(setting._id).get().catch(() => null)
    if (!current?.data || current.data.familyId !== setting.familyId || current.data.openid !== setting.openid) return null
    const subscriptionTypes = subscriptionTypesFor(current.data)
    subscriptionTypes[type] = false
    await transaction.collection('reminder_settings').doc(setting._id).update({
      data: {
        subscriptionTypes,
        subscribeAccepted: subscriptionTypes.feed || subscriptionTypes.medicine,
        updatedAt: now
      }
    })
    return subscriptionTypes
  })
  if (next) {
    setting.subscriptionTypes = next
    setting.subscribeAccepted = next.feed || next.medicine
  }
}

async function isActiveFamilyMember (setting) {
  if (!setting?.familyId || !setting?.openid) return false
  const binding = await familyBindings.doc(familyBindingId(setting.openid)).get().catch(() => null)
  if (!binding?.data || binding.data.state !== 'active' || binding.data.familyId !== setting.familyId) return false
  const member = await members.where({ familyId: setting.familyId, openid: setting.openid }).limit(1).get()
  return member.data.length > 0
}

function isDueTime (time, nowMinutes) {
  const diff = nowMinutes - minuteOfDay(time)
  return diff >= 0 && diff < 5
}

function oneTimeRemindersFor (setting) {
  if (!Array.isArray(setting.oneTimeReminders)) return []
  return setting.oneTimeReminders.filter(reminder => {
    return reminder && (reminder.type === 'feed' || reminder.type === 'medicine') && Number.isFinite(Number(reminder.scheduledAt))
  })
}

function isDueOneTimeReminder (scheduledAt, currentTimestamp) {
  const diff = currentTimestamp - Number(scheduledAt)
  return diff >= 0 && diff < 5 * 60 * 1000
}

function oneTimeLogType (reminder) {
  return `once:${reminder.type}:${reminder.id}`
}

function timeLabelFromTimestamp (timestamp) {
  const date = new Date(Number(timestamp) + 8 * 60 * 60 * 1000)
  return `${dateKey(date)} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`
}

function reminderLogId (openid, date, time, type) {
  return crypto.createHash('sha256').update([openid, date, time, type].join('\u001f')).digest('hex')
}

async function runInTransaction (work) {
  const transaction = await db.startTransaction()
  try {
    const result = await work(transaction)
    await transaction.commit()
    return result
  } catch (error) {
    await transaction.rollback().catch(() => {})
    throw error
  }
}

async function claimReminder (setting, date, time, type) {
  const id = reminderLogId(setting.openid, date, time, type)
  const now = Date.now()
  return runInTransaction(async transaction => {
    const existing = await transaction.collection('reminder_logs').doc(id).get().catch(() => null)
    const previous = existing?.data
    if (previous?.status === 'sent') return { claimed: false, id }
    if (previous?.status === 'sending' && now - Number(previous.claimedAt || 0) < reminderClaimTtl) {
      return { claimed: false, id }
    }

    // Old log rows had random ids. Honor them during the migration so a deploy cannot resend one.
    const legacy = await transaction.collection('reminder_logs')
      .where({ openid: setting.openid, date, time, type })
      .limit(1)
      .get()
    const legacyLog = legacy.data[0]
    if (legacyLog && legacyLog._id !== id && legacyLog.status !== 'failed') return { claimed: false, id }

    await transaction.collection('reminder_logs').doc(id).set({
      data: {
        ...(previous || {}),
        familyId: setting.familyId,
        openid: setting.openid,
        date,
        time,
        type,
        status: 'sending',
        claimedAt: now,
        attemptCount: Number(previous?.attemptCount || 0) + 1,
        createdAt: previous?.createdAt || now,
        updatedAt: now
      }
    })
    return { claimed: true, id }
  })
}

async function markReminderResult (id, status, error) {
  const now = Date.now()
  await reminderLogs.doc(id).update({
    data: {
      status,
      sentAt: status === 'sent' ? now : undefined,
      failedAt: status === 'failed' ? now : undefined,
      failureReason: status === 'failed' ? String(error?.message || error || '发送失败').slice(0, 120) : undefined,
      updatedAt: now
    }
  })
}

async function markOneTimeReminderStatus (setting, reminderId, status, error) {
  if (!setting?._id || !reminderId) return
  const now = Date.now()
  const oneTimeReminders = await runInTransaction(async transaction => {
    const current = await transaction.collection('reminder_settings').doc(setting._id).get()
    const next = oneTimeRemindersFor(current.data).map(reminder => reminder.id === reminderId
      ? {
          ...reminder,
          status,
          sentAt: status === 'sent' ? now : reminder.sentAt,
          failedAt: status === 'failed' ? now : undefined,
          failureReason: status === 'failed' ? String(error?.message || error || '发送失败').slice(0, 80) : undefined
        }
      : reminder)
    await transaction.collection('reminder_settings').doc(setting._id).update({
      data: { oneTimeReminders: next, updatedAt: now }
    })
    return next
  })
  setting.oneTimeReminders = oneTimeReminders
}

async function familyDetails (familyId) {
  if (!familyId) return {}
  try {
    const result = await families.doc(familyId).get()
    return result.data || {}
  } catch {
    return {}
  }
}

function parseFeedTimestamp (record) {
  const date = record?.date || ''
  const time = record?.time || ''
  if (!date || !time) return 0
  return new Date(`${date}T${time}:00+08:00`).getTime()
}

function formatDurationFromLast (lastTimestamp, currentTimestamp) {
  if (!lastTimestamp) return '暂无喂奶记录'
  const diffMinutes = Math.max(0, Math.floor((currentTimestamp - lastTimestamp) / 60000))
  const days = Math.floor(diffMinutes / 1440)
  const hours = Math.floor((diffMinutes % 1440) / 60)
  const minutes = diffMinutes % 60
  if (days > 0) return `${days}天${hours}小时`
  if (hours > 0) return `${hours}小时${minutes}分钟`
  return `${minutes}分钟`
}

function feedAmountLabel (record) {
  if (!record) return '--'
  const amountMl = Number(record.meta?.amountMl || 0)
  if (amountMl > 0) return `${amountMl}mL`
  const totalMl = Number(record.meta?.totalMl || 0)
  if (totalMl > 0) return `${totalMl}mL`
  const totalSeconds = Number(record.meta?.totalSeconds || 0)
  if (totalSeconds > 0) return `${Math.round(totalSeconds / 60)}分钟`
  const match = String(record.detail || '').match(/(\d+(?:\.\d+)?)\s*mL/i)
  if (match) return `${match[1]}mL`
  return '--'
}

function feedTypeLabel (record) {
  if (!record) return '喂奶'
  const kind = String(record.meta?.feedKind || '')
  if (kind === 'breast') return '母乳亲喂'
  if (kind === 'bottle') return '母乳瓶喂'
  if (kind === 'formula') return '奶粉喂养'
  if (record.title) return String(record.title).slice(0, 10)
  return '喂奶'
}

async function latestFeedRecord (familyId) {
  return latestRecord(familyId, 'feed')
}

async function latestMedicineRecord (familyId) {
  return latestRecord(familyId, 'medicine')
}

async function latestRecord (familyId, type) {
  if (!familyId) return null
  const result = await records
    .where({ familyId, type })
    .orderBy('date', 'desc')
    .orderBy('time', 'desc')
    .orderBy('createdAt', 'desc')
    .limit(1)
    .get()
  return result.data[0] || null
}

function resolveTemplateId (setting, type) {
  if (setting.templateIds?.[type]) return setting.templateIds[type]
  if (type === 'feed') return setting.templateId || process.env.RECORD_REMINDER_TEMPLATE_ID || defaultReminderTemplateIds.feed
  if (type === 'medicine') return process.env.MEDICINE_REMINDER_TEMPLATE_ID || defaultReminderTemplateIds.medicine
  return ''
}

function resolveMiniprogramState () {
  return validMiniprogramStates.includes(process.env.MINIPROGRAM_STATE)
    ? process.env.MINIPROGRAM_STATE
    : 'formal'
}

function medicineDoseLabel (record) {
  if (!record) return '按医嘱'
  const dosage = Number(record.meta?.dosage || 0)
  const unit = record.meta?.unit || ''
  if (dosage > 0) return `${dosage}${unit}`
  return '按医嘱'
}

function isValidTime (time) {
  const match = String(time || '').match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return false
  const hour = Number(match[1])
  const minute = Number(match[2])
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59
}

function activeMedicinePlans (family, today) {
  const plans = Array.isArray(family?.careData?.medicinePlans) ? family.careData.medicinePlans : []
  return plans.filter(plan => {
    if (!plan || !plan.enabled || !plan.id) return false
    if (plan.startDate && String(plan.startDate) > today) return false
    if (plan.endDate && String(plan.endDate) < today) return false
    return true
  })
}

function medicinePlanOptions (plan) {
  const dosage = String(plan.dosage || '').trim()
  const unit = String(plan.unit || '').trim()
  return {
    logType: `plan:${String(plan.id)}`,
    title: String(plan.name || '按时用药'),
    dose: dosage ? `${dosage}${unit}` : '按医嘱',
    note: String(plan.note || (plan.route ? `给药方式：${plan.route}` : '记得按时服药'))
  }
}

function medicinePlanReminderEntries (family, setting, today, currentTimestamp, nowMinutes) {
  const plans = activeMedicinePlans(family, today).filter(plan => plan.frequencyMode !== 'as-needed')
  if (plans.length === 0) return { hasScheduledPlans: false, entries: [] }

  const entries = []
  for (const plan of plans) {
    const fallbackTime = reminderTimeFor(setting, 'medicine')
    const scheduleTimes = Array.from(new Set((Array.isArray(plan.scheduleTimes) ? plan.scheduleTimes : [])
      .map(time => String(time || ''))
      .filter(isValidTime)))
    const firstTime = scheduleTimes[0] || fallbackTime

    if (plan.frequencyMode === 'interval') {
      const intervalHours = Math.max(1, Math.min(168, Number(plan.intervalHours) || 24))
      const anchorDate = String(plan.startDate || today)
      const anchor = Date.parse(`${anchorDate}T${firstTime}:00+08:00`)
      if (!Number.isFinite(anchor) || currentTimestamp < anchor) continue
      const intervalMs = intervalHours * 60 * 60 * 1000
      const dueAt = anchor + Math.floor((currentTimestamp - anchor) / intervalMs) * intervalMs
      if (currentTimestamp - dueAt >= 0 && currentTimestamp - dueAt < 5 * 60 * 1000) {
        const label = timeLabelFromTimestamp(dueAt)
        entries.push({ date: label.slice(0, 10), time: label.slice(11), options: medicinePlanOptions(plan) })
      }
      continue
    }

    const frequency = Math.max(1, Math.min(8, Number(plan.dailyFrequency) || scheduleTimes.length || 1))
    const times = (scheduleTimes.length > 0 ? scheduleTimes : [fallbackTime]).slice(0, frequency)
    for (const time of times) {
      if (isDueTime(time, nowMinutes)) {
        entries.push({ date: today, time, options: medicinePlanOptions(plan) })
      }
    }
  }
  return { hasScheduledPlans: true, entries }
}

async function sendFeedReminder (setting, nowLabel, today, currentTimestamp, babyName, reminderTime, options = {}) {
  const templateId = resolveTemplateId(setting, 'feed')
  if (!templateId || !setting.items?.feed || !hasReminderSubscription(setting, 'feed')) return { skipped: true, reason: 'unavailable' }
  const logType = options.logType || 'feed'
  const claim = await claimReminder(setting, today, reminderTime, logType)
  if (!claim.claimed) return { skipped: true, reason: 'claimed' }

  try {
    const lastFeed = await latestFeedRecord(setting.familyId)
    const lastFeedTimestamp = parseFeedTimestamp(lastFeed)
    const lastTime = lastFeed ? `${lastFeed.date} ${lastFeed.time}` : nowLabel
    await cloud.openapi.subscribeMessage.send({
      touser: setting.openid,
      templateId,
      page: 'pages/index/index',
      miniprogramState: resolveMiniprogramState(),
      data: {
        time1: { value: lastTime },
        thing2: { value: formatDurationFromLast(lastFeedTimestamp, currentTimestamp).slice(0, 20) },
        character_string3: { value: feedAmountLabel(lastFeed).slice(0, 32) },
        phrase4: { value: feedTypeLabel(lastFeed).slice(0, 10) },
        thing5: { value: String(options.title || `${babyName}该喂奶啦，记得记录宝宝状态`).slice(0, 20) }
      }
    })
    await consumeReminderSubscription(setting, 'feed').catch(error => {
      console.error('喂奶订阅授权状态更新失败', error)
    })
    await markReminderResult(claim.id, 'sent').catch(error => {
      // The user has already received the message. Keep the claim instead of reopening a retry window.
      console.error('提醒已发送但日志状态更新失败', error)
    })
    return { skipped: false }
  } catch (error) {
    await markReminderResult(claim.id, 'failed', error).catch(() => {})
    throw error
  }
}

async function sendMedicineReminder (setting, nowLabel, today, babyName, reminderTime, options = {}) {
  const templateId = resolveTemplateId(setting, 'medicine')
  if (!templateId || !setting.items?.medicine || !hasReminderSubscription(setting, 'medicine')) return { skipped: true, reason: 'unavailable' }
  const logType = options.logType || 'medicine'
  const claim = await claimReminder(setting, today, reminderTime, logType)
  if (!claim.claimed) return { skipped: true, reason: 'claimed' }

  try {
    const lastMedicine = await latestMedicineRecord(setting.familyId)
    const medicineName = String(options.title || lastMedicine?.meta?.name || '按医嘱用药')
    const dose = String(options.dose || medicineDoseLabel(lastMedicine))
    await cloud.openapi.subscribeMessage.send({
      touser: setting.openid,
      templateId,
      page: 'pages/medicine/index',
      miniprogramState: resolveMiniprogramState(),
      data: {
        thing1: { value: medicineName.slice(0, 20) },
        time2: { value: nowLabel },
        thing3: { value: dose.slice(0, 20) },
        thing6: { value: babyName.slice(0, 20) },
        thing5: { value: String(options.note || lastMedicine?.note || '记得按时服药').slice(0, 20) }
      }
    })
    await consumeReminderSubscription(setting, 'medicine').catch(error => {
      console.error('用药订阅授权状态更新失败', error)
    })
    await markReminderResult(claim.id, 'sent').catch(error => {
      // The user has already received the message. Keep the claim instead of reopening a retry window.
      console.error('提醒已发送但日志状态更新失败', error)
    })
    return { skipped: false }
  } catch (error) {
    await markReminderResult(claim.id, 'failed', error).catch(() => {})
    throw error
  }
}

async function sendOneTimeReminder (setting, reminder, currentTimestamp, babyName) {
  const scheduledLabel = timeLabelFromTimestamp(reminder.scheduledAt)
  const scheduledDate = scheduledLabel.slice(0, 10)
  const reminderTime = scheduledLabel.slice(11)
  const options = {
    logType: oneTimeLogType(reminder),
    title: String(reminder.title || (reminder.type === 'feed' ? '下一次喂奶' : '按时用药'))
  }

  try {
    const result = reminder.type === 'feed'
      ? await sendFeedReminder(setting, scheduledLabel, scheduledDate, currentTimestamp, babyName, reminderTime, options)
      : await sendMedicineReminder(setting, scheduledLabel, scheduledDate, babyName, reminderTime, options)
    if (!result.skipped) {
      await markOneTimeReminderStatus(setting, reminder.id, 'sent').catch(error => {
        console.error('一次性提醒已发送但状态更新失败', error)
      })
    }
    if (result.reason === 'unavailable') await markOneTimeReminderStatus(setting, reminder.id, 'failed', '订阅提醒未启用')
    return result
  } catch (error) {
    await markOneTimeReminderStatus(setting, reminder.id, 'failed', error).catch(() => {})
    throw error
  }
}

async function sendReminder (setting, nowLabel, today, currentTimestamp, nowMinutes) {
  const family = await familyDetails(setting.familyId)
  const babyName = family.babyName || '宝宝'
  const tasks = []
  const feedTime = reminderTimeFor(setting, 'feed')
  const medicineTime = reminderTimeFor(setting, 'medicine')
  if (setting.dailyEnabled !== false && setting.items?.feed && isDueTime(feedTime, nowMinutes)) {
    tasks.push(() => sendFeedReminder(setting, nowLabel, today, currentTimestamp, babyName, feedTime))
  }
  if (setting.dailyEnabled !== false && setting.items?.medicine) {
    const planned = medicinePlanReminderEntries(family, setting, today, currentTimestamp, nowMinutes)
    if (planned.hasScheduledPlans) {
      planned.entries.forEach(entry => {
        tasks.push(() => sendMedicineReminder(setting, `${entry.date} ${entry.time}`, entry.date, babyName, entry.time, entry.options))
      })
    } else if (isDueTime(medicineTime, nowMinutes)) {
      tasks.push(() => sendMedicineReminder(setting, nowLabel, today, babyName, medicineTime))
    }
  }
  for (const reminder of oneTimeRemindersFor(setting)) {
    if (isDueOneTimeReminder(reminder.scheduledAt, currentTimestamp)) {
      tasks.push(() => sendOneTimeReminder(setting, reminder, currentTimestamp, babyName))
    }
  }
  if (tasks.length === 0) return { sent: 0, skipped: 0, failed: 0, due: 0 }

  const results = []
  for (const task of tasks) {
    try {
      results.push({ status: 'fulfilled', value: await task() })
    } catch (reason) {
      results.push({ status: 'rejected', reason })
    }
  }
  return results.reduce((summary, result) => {
    summary.due += 1
    if (result.status === 'rejected') summary.failed += 1
    else if (result.value.skipped) summary.skipped += 1
    else summary.sent += 1
    return summary
  }, { sent: 0, skipped: 0, failed: 0, due: 0 })
}

exports.main = async () => {
  const { OPENID } = cloud.getWXContext()
  if (OPENID) throw new Error('提醒任务只能由云端定时触发器执行')

  const currentTimestamp = Date.now()
  const now = chinaNow()
  const nowMinutes = now.getUTCHours() * 60 + now.getUTCMinutes()
  const today = dateKey(now)
  const nowLabel = `${today} ${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}`
  console.info('提醒定时任务开始', { now: nowLabel })
  const allSettings = []
  let offset = 0
  while (true) {
    const result = await reminderSettings
      .where({
        enabled: true
      })
      .skip(offset)
      .limit(pageSize)
      .get()
    allSettings.push(...result.data)
    if (result.data.length < pageSize) break
    offset += pageSize
  }

  const summary = {
    total: allSettings.length,
    due: 0,
    sent: 0,
    failed: 0,
    skipped: 0
  }

  for (const setting of allSettings) {
    try {
      if (!await isActiveFamilyMember(setting)) {
        if (setting._id) await reminderSettings.doc(setting._id).remove().catch(() => {})
        summary.skipped += 1
        continue
      }
      const result = await sendReminder(setting, nowLabel, today, currentTimestamp, nowMinutes)
      summary.due += result.due
      summary.skipped += result.skipped
      summary.sent += result.sent
      summary.failed += result.failed
    } catch (error) {
      console.error('发送订阅提醒失败', setting._id, error)
      summary.failed += 1
    }
  }

  console.info('提醒定时任务完成', summary)
  return summary
}

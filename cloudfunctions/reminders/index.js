const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()
const reminderSettings = db.collection('reminder_settings')
const reminderLogs = db.collection('reminder_logs')
const families = db.collection('families')
const records = db.collection('records')
const defaultReminderTemplateIds = {
  feed: 'Xp1-dElxNG-SH_86m8Er-Jj11lrlCtZhF6wZnXtT_9E',
  medicine: 'pGLPWj7vUGHOHh4M_R0rHjQcMZPLR4xHr2CJiuiUFBM'
}
const validMiniprogramStates = ['formal', 'trial', 'developer']
const pageSize = 100

function chinaNow (value) {
  const timestamp = value ? new Date(value).getTime() : Date.now()
  return new Date(timestamp + 8 * 60 * 60 * 1000)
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

function isDueTime (time, nowMinutes) {
  const diff = nowMinutes - minuteOfDay(time)
  return diff >= 0 && diff < 5
}

async function alreadySent (openid, date, time, type) {
  const result = await reminderLogs.where({ openid, date, time, type }).limit(1).get()
  return result.data.length > 0
}

async function markSent (setting, date, type, time) {
  await reminderLogs.add({
    data: {
      familyId: setting.familyId,
      openid: setting.openid,
      date,
      time,
      type,
      createdAt: Date.now()
    }
  })
}

async function familyName (familyId) {
  if (!familyId) return '宝宝'
  try {
    const result = await families.doc(familyId).get()
    return result.data.babyName || '宝宝'
  } catch {
    return '宝宝'
  }
}

function parseFeedTimestamp (record) {
  const date = record?.date || ''
  const time = record?.time || ''
  if (!date || !time) return 0
  return new Date(`${date}T${time}:00+08:00`).getTime()
}

function recordTimeKey (record) {
  return `${record?.date || ''} ${record?.time || ''}`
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
  let latest = null
  let offset = 0

  while (true) {
    const result = await records
      .where({ familyId, type })
      .skip(offset)
      .limit(pageSize)
      .get()

    for (const record of result.data) {
      if (!latest) {
        latest = record
        continue
      }
      const timeOrder = recordTimeKey(record).localeCompare(recordTimeKey(latest))
      if (timeOrder > 0 || (timeOrder === 0 && Number(record.createdAt || 0) > Number(latest.createdAt || 0))) {
        latest = record
      }
    }

    if (result.data.length < pageSize) break
    offset += pageSize
  }

  return latest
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

async function sendFeedReminder (setting, nowLabel, today, currentTimestamp, babyName, reminderTime) {
  const templateId = resolveTemplateId(setting, 'feed')
  if (!templateId || !setting.items?.feed) return { skipped: true }
  if (await alreadySent(setting.openid, today, reminderTime, 'feed')) return { skipped: true }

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
      thing5: { value: `${babyName}该喂奶啦，记得记录宝宝状态`.slice(0, 20) }
    }
  })
  await markSent(setting, today, 'feed', reminderTime)
  return { skipped: false }
}

async function sendMedicineReminder (setting, nowLabel, today, babyName, reminderTime) {
  const templateId = resolveTemplateId(setting, 'medicine')
  if (!templateId || !setting.items?.medicine) return { skipped: true }
  if (await alreadySent(setting.openid, today, reminderTime, 'medicine')) return { skipped: true }

  const lastMedicine = await latestMedicineRecord(setting.familyId)
  const medicineName = String(lastMedicine?.meta?.name || '按医嘱用药')
  const dose = medicineDoseLabel(lastMedicine)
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
      thing5: { value: String(lastMedicine?.note || '记得按时服药').slice(0, 20) }
    }
  })
  await markSent(setting, today, 'medicine', reminderTime)
  return { skipped: false }
}

async function sendReminder (setting, nowLabel, today, currentTimestamp, nowMinutes) {
  const babyName = await familyName(setting.familyId)
  const tasks = []
  const feedTime = reminderTimeFor(setting, 'feed')
  const medicineTime = reminderTimeFor(setting, 'medicine')
  if (setting.items?.feed && isDueTime(feedTime, nowMinutes)) {
    tasks.push(sendFeedReminder(setting, nowLabel, today, currentTimestamp, babyName, feedTime))
  }
  if (setting.items?.medicine && isDueTime(medicineTime, nowMinutes)) {
    tasks.push(sendMedicineReminder(setting, nowLabel, today, babyName, medicineTime))
  }
  if (tasks.length === 0) return { sent: 0, skipped: 0, due: 0 }
  const results = await Promise.all(tasks)
  return results.reduce((summary, result) => {
    if (result.skipped) summary.skipped += 1
    else summary.sent += 1
    summary.due += 1
    return summary
  }, { sent: 0, skipped: 0, due: 0 })
}

exports.main = async (event = {}) => {
  const currentTimestamp = event.now ? new Date(event.now).getTime() : Date.now()
  const now = chinaNow(event.now)
  const nowMinutes = now.getUTCHours() * 60 + now.getUTCMinutes()
  const today = dateKey(now)
  const nowLabel = `${today} ${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}`
  const allSettings = []
  let offset = 0
  while (true) {
    const result = await reminderSettings
      .where({
        enabled: true,
        subscribeAccepted: true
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
      const sent = await sendReminder(setting, nowLabel, today, currentTimestamp, nowMinutes)
      summary.due += sent.due
      summary.skipped += sent.skipped
      summary.sent += sent.sent
    } catch (error) {
      console.error('发送订阅提醒失败', setting._id, error)
      summary.failed += 1
    }
  }

  return summary
}

const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()
const reminderSettings = db.collection('reminder_settings')
const reminderLogs = db.collection('reminder_logs')
const families = db.collection('families')

const recordTypeLabels = {
  feed: '喂奶',
  diaper: '换尿布',
  sleep: '睡眠',
  pump: '吸奶',
  food: '辅食',
  temperature: '体温'
}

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

function activeRecordLabels (items) {
  return Object.keys(recordTypeLabels)
    .filter(type => items && items[type])
    .map(type => recordTypeLabels[type])
}

async function alreadySent (openid, date, time) {
  const result = await reminderLogs.where({ openid, date, time }).limit(1).get()
  return result.data.length > 0
}

async function markSent (setting, date) {
  await reminderLogs.add({
    data: {
      familyId: setting.familyId,
      openid: setting.openid,
      date,
      time: setting.time,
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

async function sendReminder (setting, nowLabel, today) {
  const templateId = setting.templateId || process.env.RECORD_REMINDER_TEMPLATE_ID || ''
  const labels = activeRecordLabels(setting.items)
  if (!templateId || labels.length === 0) return { skipped: true }
  if (await alreadySent(setting.openid, today, setting.time)) return { skipped: true }

  const babyName = await familyName(setting.familyId)
  await cloud.openapi.subscribeMessage.send({
    touser: setting.openid,
    templateId,
    page: 'pages/index/index',
    data: {
      thing1: { value: labels.join('、').slice(0, 20) },
      time2: { value: nowLabel },
      thing3: { value: `${babyName}的记录提醒`.slice(0, 20) }
    }
  })
  await markSent(setting, today)
  return { skipped: false }
}

exports.main = async (event = {}) => {
  const now = chinaNow(event.now)
  const nowMinutes = now.getUTCHours() * 60 + now.getUTCMinutes()
  const today = dateKey(now)
  const nowLabel = `${today} ${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}`
  const result = await reminderSettings
    .where({
      enabled: true,
      subscribeAccepted: true
    })
    .limit(100)
    .get()

  const dueSettings = result.data.filter(setting => {
    const diff = nowMinutes - minuteOfDay(setting.time)
    return diff >= 0 && diff < 5
  })

  const summary = {
    total: result.data.length,
    due: dueSettings.length,
    sent: 0,
    failed: 0,
    skipped: 0
  }

  for (const setting of dueSettings) {
    try {
      const sent = await sendReminder(setting, nowLabel, today)
      if (sent.skipped) summary.skipped += 1
      else summary.sent += 1
    } catch (error) {
      console.error('发送订阅提醒失败', setting._id, error)
      summary.failed += 1
    }
  }

  return summary
}

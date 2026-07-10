const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()

const records = db.collection('records')
const members = db.collection('family_members')

function assertOpenid (openid) {
  if (!openid) {
    throw new Error('未获取到用户身份')
  }
}

async function getCurrentMember (familyId, openid) {
  if (!familyId) throw new Error('缺少家庭 ID')
  const result = await members.where({ familyId, openid }).limit(1).get()
  const member = result.data[0]
  if (!member) throw new Error('无权访问该家庭记录')
  return member
}

function normalizeRecordInput (record, member, openid) {
  const now = Date.now()
  return {
    familyId: record.familyId,
    type: record.type,
    icon: record.icon || '',
    title: record.title || '',
    detail: record.detail || '',
    date: record.date || '',
    time: record.time || '',
    meta: record.meta || {},
    note: record.note || '',
    authorOpenid: openid,
    authorName: member.name || '我',
    authorRole: member.role || '记录人',
    createdAt: record.createdAt || now,
    updatedAt: now
  }
}

function normalizeRecordOutput (record) {
  return {
    ...record,
    id: record._id
  }
}

async function saveRecord (event, openid) {
  const record = event.record || {}
  const member = await getCurrentMember(record.familyId, openid)
  const data = normalizeRecordInput(record, member, openid)
  const result = await records.add({ data })
  const saved = await records.doc(result._id).get()
  return normalizeRecordOutput(saved.data)
}

async function updateRecord (event, openid) {
  const id = event.id
  const record = event.record || {}
  if (!id) throw new Error('缺少记录 ID')
  const member = await getCurrentMember(record.familyId, openid)
  const data = normalizeRecordInput(record, member, openid)
  await records.doc(id).update({ data })
  const saved = await records.doc(id).get()
  return normalizeRecordOutput(saved.data)
}

async function deleteRecord (event, openid) {
  if (!event.id) throw new Error('缺少记录 ID')
  await getCurrentMember(event.familyId, openid)
  return records.doc(event.id).remove()
}

async function listRecords (event, openid) {
  await getCurrentMember(event.familyId, openid)
  const result = await records
    .where({ familyId: event.familyId })
    .limit(100)
    .get()
  return result.data
    .map(normalizeRecordOutput)
    .sort((a, b) => {
      const dateOrder = `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)
      return dateOrder || b.createdAt - a.createdAt
    })
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext()
  assertOpenid(OPENID)

  const action = event.action
  if (action === 'save') return { record: await saveRecord(event, OPENID) }
  if (action === 'update') return { record: await updateRecord(event, OPENID) }
  if (action === 'delete') return await deleteRecord(event, OPENID)
  if (action === 'list') return { records: await listRecords(event, OPENID) }
  if (action === 'removeAllForFamily') {
    await getCurrentMember(event.familyId, OPENID)
    return records.where({ familyId: event.familyId }).remove()
  }

  throw new Error(`未知记录操作：${action}`)
}

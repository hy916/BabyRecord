const cloud = require('wx-server-sdk')
const crypto = require('crypto')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()

const records = db.collection('records')
const members = db.collection('family_members')
const recordDedupes = db.collection('record_dedupes')
const pageSize = 100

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
  const data = {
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
  return { ...data, dedupeKey: createDedupeKey(data) }
}

function createDedupeKey (record) {
  const source = [record.familyId, record.type, record.date, record.time, record.title, record.detail]
    .map(value => String(value || '').trim())
    .join('\u001f')
  return crypto.createHash('sha256').update(source).digest('hex')
}

function recordDedupeKey (record) {
  return record.dedupeKey || createDedupeKey(record)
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

function normalizeRecordOutput (record) {
  return {
    ...record,
    id: record._id
  }
}

async function fetchAll (query) {
  const items = []
  let offset = 0
  while (true) {
    const result = await query.skip(offset).limit(pageSize).get()
    items.push(...result.data)
    if (result.data.length < pageSize) break
    offset += pageSize
  }
  return items
}

async function removeByQuery (query) {
  let removed = 0
  while (true) {
    const result = await query.limit(pageSize).get()
    if (result.data.length === 0) break
    await Promise.all(result.data.map(item => records.doc(item._id).remove()))
    removed += result.data.length
    if (result.data.length < pageSize) break
  }
  return removed
}

async function removeDedupeByFamily (familyId) {
  let removed = 0
  while (true) {
    const result = await recordDedupes.where({ familyId }).limit(pageSize).get()
    if (result.data.length === 0) break
    await Promise.all(result.data.map(item => recordDedupes.doc(item._id).remove()))
    removed += result.data.length
    if (result.data.length < pageSize) break
  }
  return removed
}

async function saveRecord (event, openid) {
  const record = event.record || {}
  const member = await getCurrentMember(record.familyId, openid)
  const data = normalizeRecordInput(record, member, openid)
  const outcome = await runInTransaction(async transaction => {
    const lock = await transaction.collection('record_dedupes').doc(data.dedupeKey).get().catch(() => null)
    if (lock?.data?.recordId) {
      const existing = await transaction.collection('records').doc(lock.data.recordId).get().catch(() => null)
      if (existing?.data) {
        if (!existing.data.note && data.note) {
          await transaction.collection('records').doc(existing.data._id).update({
            data: { note: data.note, updatedAt: Date.now() }
          })
        }
        return { recordId: existing.data._id, deduplicated: true }
      }
      await transaction.collection('record_dedupes').doc(data.dedupeKey).remove()
    }

    // Backfill the lock for duplicate records created before this protection was added.
    const legacy = await transaction.collection('records').where({
      familyId: data.familyId,
      type: data.type,
      date: data.date,
      time: data.time,
      title: data.title,
      detail: data.detail
    }).limit(1).get()
    if (legacy.data[0]) {
      await transaction.collection('record_dedupes').doc(data.dedupeKey).set({
        data: { recordId: legacy.data[0]._id, familyId: data.familyId, createdAt: Date.now() }
      })
      return { recordId: legacy.data[0]._id, deduplicated: true }
    }

    const result = await transaction.collection('records').add({ data })
    await transaction.collection('record_dedupes').doc(data.dedupeKey).set({
      data: { recordId: result._id, familyId: data.familyId, createdAt: Date.now() }
    })
    return { recordId: result._id, deduplicated: false }
  })
  const saved = await records.doc(outcome.recordId).get()
  return { record: normalizeRecordOutput(saved.data), deduplicated: outcome.deduplicated }
}

async function updateRecord (event, openid) {
  const id = event.id
  const record = event.record || {}
  if (!id) throw new Error('缺少记录 ID')
  const currentResult = await records.doc(id).get()
  const current = currentResult.data
  const member = await getCurrentMember(current.familyId, openid)
  if (record.familyId && record.familyId !== current.familyId) throw new Error('不能修改记录所属家庭')
  const data = normalizeRecordInput({ ...record, familyId: current.familyId }, member, openid)
  const oldDedupeKey = recordDedupeKey(current)

  await runInTransaction(async transaction => {
    if (data.dedupeKey !== oldDedupeKey) {
      const targetLock = await transaction.collection('record_dedupes').doc(data.dedupeKey).get().catch(() => null)
      if (targetLock?.data?.recordId && targetLock.data.recordId !== id) {
        const duplicate = await transaction.collection('records').doc(targetLock.data.recordId).get().catch(() => null)
        if (duplicate?.data) throw new Error('已有相同记录，无法保存修改')
      }
      await transaction.collection('record_dedupes').doc(oldDedupeKey).remove().catch(() => {})
    }
    await transaction.collection('records').doc(id).update({ data })
    await transaction.collection('record_dedupes').doc(data.dedupeKey).set({
      data: { recordId: id, familyId: data.familyId, createdAt: Date.now() }
    })
  })
  const saved = await records.doc(id).get()
  return normalizeRecordOutput(saved.data)
}

async function deleteRecord (event, openid) {
  if (!event.id) throw new Error('缺少记录 ID')
  const currentResult = await records.doc(event.id).get()
  const current = currentResult.data
  await getCurrentMember(current.familyId, openid)
  const dedupeKey = recordDedupeKey(current)
  return runInTransaction(async transaction => {
    await transaction.collection('records').doc(event.id).remove()
    const lock = await transaction.collection('record_dedupes').doc(dedupeKey).get().catch(() => null)
    if (lock?.data?.recordId === event.id) await transaction.collection('record_dedupes').doc(dedupeKey).remove()
  })
}

async function listRecords (event, openid) {
  await getCurrentMember(event.familyId, openid)
  const data = await fetchAll(records.where({ familyId: event.familyId }))
  const seen = new Set()
  return data
    .sort((a, b) => {
      const dateOrder = `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)
      return dateOrder || b.createdAt - a.createdAt
    })
    .filter(record => {
      const key = recordDedupeKey(record)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .map(normalizeRecordOutput)
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext()
  assertOpenid(OPENID)

  const action = event.action
  if (action === 'save') return await saveRecord(event, OPENID)
  if (action === 'update') return { record: await updateRecord(event, OPENID) }
  if (action === 'delete') return await deleteRecord(event, OPENID)
  if (action === 'list') return { records: await listRecords(event, OPENID) }
  if (action === 'removeAllForFamily') {
    await getCurrentMember(event.familyId, OPENID)
    const dedupesRemoved = await removeDedupeByFamily(event.familyId)
    const recordsRemoved = await removeByQuery(records.where({ familyId: event.familyId }))
    return { dedupesRemoved, recordsRemoved }
  }

  throw new Error(`未知记录操作：${action}`)
}

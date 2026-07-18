const cloud = require('wx-server-sdk')
const crypto = require('crypto')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()

const families = db.collection('families')
const records = db.collection('records')
const members = db.collection('family_members')
const familyBindings = db.collection('family_bindings')
const recordDedupes = db.collection('record_dedupes')
const recordActivities = db.collection('record_activities')
const pageSize = 100

function assertOpenid (openid) {
  if (!openid) throw new Error('未获取到用户身份')
}

function randomId () {
  return crypto.randomBytes(16).toString('hex')
}

function familyBindingId (openid) {
  return crypto.createHash('sha256').update(String(openid)).digest('hex')
}

async function getCurrentMember (familyId, openid) {
  if (!familyId) throw new Error('缺少家庭 ID')
  const result = await members.where({ familyId, openid }).limit(1).get()
  const member = result.data[0]
  if (!member) throw new Error('无权访问该家庭记录')
  const binding = await familyBindings.doc(familyBindingId(openid)).get().catch(() => null)
  if (!binding?.data || binding.data.state !== 'active' || binding.data.familyId !== familyId) {
    throw new Error('无权访问该家庭记录')
  }
  return member
}

async function assertFamilyOwner (familyId, openid) {
  const member = await getCurrentMember(familyId, openid)
  const familyResult = await families.doc(familyId).get().catch(() => null)
  const isOwner = familyResult?.data?.ownerOpenid === openid || member.isOwner === true
  if (!isOwner) throw new Error('只有家庭创建者可以清空共享记录')
  return member
}

function recordVersion (record) {
  return Number(record?.updatedAt || record?.createdAt || 0)
}

function normalizeRecordInput (record, member, openid, current) {
  const now = Date.now()
  const clientId = String(record.clientId || current?.clientId || record.id || current?._id || randomId())
  const data = {
    familyId: current?.familyId || record.familyId,
    clientId,
    type: record.type || current?.type || '',
    icon: record.icon || '',
    title: record.title || '',
    detail: record.detail || '',
    date: record.date || '',
    time: record.time || '',
    meta: record.meta || {},
    note: record.note || '',
    // Editing a record does not silently change who originally created it.
    authorOpenid: current?.authorOpenid || openid,
    authorName: current?.authorName || member.name || '我',
    authorRole: current?.authorRole || member.role || '记录人',
    createdAt: current?.createdAt || record.createdAt || now,
    updatedAt: now
  }
  return { ...data, dedupeKey: createDedupeKey(data) }
}

function createDedupeKey (record) {
  // A retry must resolve to the same cloud record; two real, identical events must not.
  const source = [record.familyId, record.clientId || record.id || record._id || '']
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

async function touchFamilyRecordsVersion (transaction, familyId) {
  const familyResult = await transaction.collection('families').doc(familyId).get()
  const currentVersion = Number(familyResult.data?.recordsVersion || 0)
  const recordsVersion = Math.max(Date.now(), currentVersion + 1)
  await transaction.collection('families').doc(familyId).update({
    data: { recordsVersion, updatedAt: Date.now() }
  })
  return recordsVersion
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

async function removeByQuery (query, collection) {
  let removed = 0
  while (true) {
    const result = await query.limit(pageSize).get()
    if (result.data.length === 0) break
    await Promise.all(result.data.map(item => collection.doc(item._id).remove()))
    removed += result.data.length
    if (result.data.length < pageSize) break
  }
  return removed
}

async function addRecordActivity (familyId, record, action, member, openid) {
  await recordActivities.add({
    data: {
      familyId,
      recordId: record._id || record.id || '',
      action,
      title: record.title || '',
      detail: record.detail || '',
      date: record.date || '',
      time: record.time || '',
      actorName: member.name || '我',
      actorRole: member.role || '记录人',
      actorOpenid: openid,
      createdAt: Date.now()
    }
  })
}

async function addRecordActivityBestEffort (familyId, record, action, member, openid) {
  try {
    await addRecordActivity(familyId, record, action, member, openid)
  } catch (error) {
    // Logging must never make an already committed record mutation look like a failure.
    console.error('记录操作日志写入失败', error)
  }
}

function assertExpectedVersion (current, expectedUpdatedAt) {
  const expected = Number(expectedUpdatedAt || 0)
  if (!expected) return
  if (recordVersion(current) !== expected) {
    const error = new Error('记录已被其他成员修改，请刷新后再编辑')
    error.code = 'RECORD_CONFLICT'
    throw error
  }
}

async function saveRecord (event, openid) {
  const record = event.record || {}
  const member = await getCurrentMember(record.familyId, openid)
  const data = normalizeRecordInput(record, member, openid)
  const outcome = await runInTransaction(async transaction => {
    const lock = await transaction.collection('record_dedupes').doc(data.dedupeKey).get().catch(() => null)
    if (lock?.data?.recordId) {
      const existing = await transaction.collection('records').doc(lock.data.recordId).get().catch(() => null)
      if (existing?.data) return { recordId: existing.data._id, deduplicated: true }
      await transaction.collection('record_dedupes').doc(data.dedupeKey).remove()
    }

    const result = await transaction.collection('records').add({ data })
    await transaction.collection('record_dedupes').doc(data.dedupeKey).set({
      data: { recordId: result._id, familyId: data.familyId, clientId: data.clientId, createdAt: Date.now() }
    })
    return {
      recordId: result._id,
      deduplicated: false,
      recordsVersion: await touchFamilyRecordsVersion(transaction, data.familyId)
    }
  })

  const saved = await records.doc(outcome.recordId).get()
  if (!outcome.deduplicated) {
    await addRecordActivityBestEffort(data.familyId, saved.data, 'create', member, openid)
  }
  return { record: normalizeRecordOutput(saved.data), deduplicated: outcome.deduplicated, recordsVersion: outcome.recordsVersion }
}

async function updateRecord (event, openid) {
  const id = event.id
  const patch = event.record || {}
  if (!id) throw new Error('缺少记录 ID')

  const currentResult = await records.doc(id).get()
  const current = currentResult.data
  if (!current) throw new Error('记录不存在或已被删除')
  const member = await getCurrentMember(current.familyId, openid)
  if (patch.familyId && patch.familyId !== current.familyId) throw new Error('不能修改记录所属家庭')

  const recordsVersion = await runInTransaction(async transaction => {
    const latestResult = await transaction.collection('records').doc(id).get()
    const latest = latestResult.data
    if (!latest) throw new Error('记录不存在或已被删除')
    assertExpectedVersion(latest, event.expectedUpdatedAt)
    const data = normalizeRecordInput({ ...latest, ...patch, familyId: latest.familyId }, member, openid, latest)
    await transaction.collection('records').doc(id).update({ data })
    await transaction.collection('record_dedupes').doc(data.dedupeKey).set({
      data: { recordId: id, familyId: data.familyId, clientId: data.clientId, createdAt: Date.now() }
    })
    return touchFamilyRecordsVersion(transaction, latest.familyId)
  })

  const saved = await records.doc(id).get()
  await addRecordActivityBestEffort(current.familyId, saved.data, 'update', member, openid)
  return { record: normalizeRecordOutput(saved.data), recordsVersion }
}

async function deleteRecord (event, openid) {
  if (!event.id) throw new Error('缺少记录 ID')
  const currentResult = await records.doc(event.id).get()
  const current = currentResult.data
  if (!current) return { ok: true, alreadyDeleted: true }
  const member = await getCurrentMember(current.familyId, openid)
  const dedupeKey = recordDedupeKey(current)

  const recordsVersion = await runInTransaction(async transaction => {
    const latestResult = await transaction.collection('records').doc(event.id).get().catch(() => null)
    const latest = latestResult?.data
    if (!latest) return null
    assertExpectedVersion(latest, event.expectedUpdatedAt)
    await transaction.collection('records').doc(event.id).remove()
    const lock = await transaction.collection('record_dedupes').doc(dedupeKey).get().catch(() => null)
    if (lock?.data?.recordId === event.id) await transaction.collection('record_dedupes').doc(dedupeKey).remove()
    return touchFamilyRecordsVersion(transaction, latest.familyId)
  })
  await addRecordActivityBestEffort(current.familyId, current, 'delete', member, openid)
  return { ok: true, recordsVersion }
}

async function listRecords (event, openid) {
  await getCurrentMember(event.familyId, openid)
  const data = await fetchAll(
    records
      .where({ familyId: event.familyId })
      .orderBy('createdAt', 'desc')
  )
  const familyResult = await families.doc(event.familyId).get().catch(() => null)
  return {
    records: data
    .sort((a, b) => {
      const dateOrder = `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)
      return dateOrder || Number(b.createdAt || 0) - Number(a.createdAt || 0)
    })
    .map(normalizeRecordOutput),
    recordsVersion: Number(familyResult?.data?.recordsVersion || 0)
  }
}

function toHistoricalActivity (record) {
  return {
    id: `history-${record._id}`,
    recordId: record._id,
    action: 'create',
    title: record.title || '',
    detail: record.detail || '',
    date: record.date || '',
    time: record.time || '',
    actorName: record.authorName || '记录人',
    actorRole: record.authorRole || '记录人',
    createdAt: Number(record.createdAt) || Date.now(),
    historical: true
  }
}

function toActivityTimestamp (value) {
  if (typeof value === 'number') return value
  if (value instanceof Date) return value.getTime()
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? 0 : parsed
}

function decodeActivityCursor (value, page, size) {
  if (typeof value === 'string' && value) {
    try {
      const parsed = JSON.parse(Buffer.from(value, 'base64').toString('utf8'))
      return {
        recordOffset: Math.max(0, Number(parsed.recordOffset) || 0),
        changeOffset: Math.max(0, Number(parsed.changeOffset) || 0)
      }
    } catch (error) {
      console.warn('操作日志游标无效，已从第一页开始读取', error)
    }
  }
  const legacyOffset = Math.max(0, Number(page) || 0) * size
  return { recordOffset: legacyOffset, changeOffset: legacyOffset }
}

function encodeActivityCursor (cursor) {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64')
}

async function listActivities (event, openid) {
  await getCurrentMember(event.familyId, openid)
  const size = Math.max(1, Math.min(50, Number(event.pageSize) || 20))
  const cursor = decodeActivityCursor(event.cursor, event.page, size)
  const command = db.command
  const [historicalResult, activityResult] = await Promise.all([
    records
      .where({ familyId: event.familyId })
      .orderBy('createdAt', 'desc')
      .skip(cursor.recordOffset)
      .limit(size + 1)
      .get(),
    recordActivities
      .where({ familyId: event.familyId, action: command.in(['update', 'delete']) })
      .orderBy('createdAt', 'desc')
      .skip(cursor.changeOffset)
      .limit(size + 1)
      .get()
  ])
  const merged = [
    ...historicalResult.data.map(record => ({ source: 'record', activity: toHistoricalActivity(record) })),
    ...activityResult.data.map(activity => ({ source: 'change', activity }))
  ].sort((first, second) => {
    const timeOrder = toActivityTimestamp(second.activity.createdAt) - toActivityTimestamp(first.activity.createdAt)
    return timeOrder || String(second.activity.id || second.activity._id || '').localeCompare(String(first.activity.id || first.activity._id || ''))
  })
  const pageItems = merged.slice(0, size)
  const recordOffset = cursor.recordOffset + pageItems.filter(item => item.source === 'record').length
  const changeOffset = cursor.changeOffset + pageItems.filter(item => item.source === 'change').length
  const hasMore = historicalResult.data.length > recordOffset - cursor.recordOffset || activityResult.data.length > changeOffset - cursor.changeOffset
  return {
    activities: pageItems.map(item => item.activity),
    hasMore,
    nextCursor: hasMore ? encodeActivityCursor({ recordOffset, changeOffset }) : null
  }
}

async function getRecordsVersion (event, openid) {
  await getCurrentMember(event.familyId, openid)
  const familyResult = await families.doc(event.familyId).get().catch(() => null)
  return { recordsVersion: Number(familyResult?.data?.recordsVersion || 0) }
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  assertOpenid(OPENID)

  const action = event.action
  if (action === 'save') return saveRecord(event, OPENID)
  if (action === 'update') return updateRecord(event, OPENID)
  if (action === 'delete') return deleteRecord(event, OPENID)
  if (action === 'list') return listRecords(event, OPENID)
  if (action === 'getVersion') return getRecordsVersion(event, OPENID)
  if (action === 'listActivities') return listActivities(event, OPENID)
  if (action === 'removeAllForFamily') {
    await assertFamilyOwner(event.familyId, OPENID)
    const dedupesRemoved = await removeByQuery(recordDedupes.where({ familyId: event.familyId }), recordDedupes)
    const recordsRemoved = await removeByQuery(records.where({ familyId: event.familyId }), records)
    const activitiesRemoved = await removeByQuery(recordActivities.where({ familyId: event.familyId }), recordActivities)
    await families.doc(event.familyId).update({ data: { recordsVersion: Date.now(), updatedAt: Date.now() } })
    return { dedupesRemoved, recordsRemoved, activitiesRemoved }
  }

  throw new Error(`未知记录操作：${action}`)
}

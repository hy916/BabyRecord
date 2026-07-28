const cloud = require('wx-server-sdk')
const crypto = require('crypto')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()

const families = db.collection('families')
const members = db.collection('family_members')
const records = db.collection('records')
const invites = db.collection('invites')
const familyBindings = db.collection('family_bindings')
const reminderSettings = db.collection('reminder_settings')
const userPreferences = db.collection('user_preferences')
const pageSize = 100
const familyBindingLimitError = '一个微信账号只能创建或加入一个家庭'

function randomToken () {
  return crypto.randomBytes(24).toString('hex')
}

function randomFamilyCode () {
  return String(Math.floor(100000 + Math.random() * 900000))
}

function familyBindingId (openid) {
  return crypto.createHash('sha256').update(String(openid)).digest('hex')
}

function reminderSettingsId (openid) {
  return crypto.createHash('sha256').update(`reminder:${String(openid)}`).digest('hex')
}

function userPreferenceId (openid) {
  return crypto.createHash('sha256').update(`preference:${String(openid)}`).digest('hex')
}

async function runInTransaction (work, { retries = 3 } = {}) {
  let lastError
  for (let attempt = 0; attempt <= retries; attempt++) {
    const transaction = await db.startTransaction()
    try {
      const result = await work(transaction)
      await transaction.commit()
      return result
    } catch (error) {
      await transaction.rollback().catch(() => {})
      lastError = error
      // 并发写冲突（同一份 family_bindings 被两个 ensureFamily 同时写）
      // 属于瞬时错误，回退后重试即可，无需上抛失败。
      const message = String((error && error.message) || error)
      if (
        message.includes('TransactionConflict') ||
        message.includes('ResourceUnavailable.TransactionConflict') ||
        message.includes('-501001')
      ) {
        await new Promise(resolve => setTimeout(resolve, 60 + Math.random() * 120))
        continue
      }
      throw error
    }
  }
  throw lastError
}

async function generateUniqueFamilyCode () {
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = randomFamilyCode()
    const existed = await families.where({ familyCode: code }).limit(1).get()
    if (existed.data.length === 0) return code
  }
  throw new Error('无法生成唯一家庭号，请稍后重试')
}

function assertOpenid (openid) {
  if (!openid) throw new Error('未获取到用户身份')
}

async function getFamilyBinding (openid) {
  return familyBindings.doc(familyBindingId(openid)).get().then(result => result.data).catch(() => null)
}

async function isFamilyMember (familyId, openid) {
  if (!familyId || !openid) return false
  const result = await members.where({ familyId, openid }).limit(1).get()
  return result.data.length > 0
}

async function assertFamilyMember (familyId, openid) {
  const binding = await getFamilyBinding(openid)
  if (!binding || binding.state !== 'active' || binding.familyId !== familyId) {
    throw new Error('无权访问该家庭')
  }
  if (!await isFamilyMember(familyId, openid)) throw new Error('无权访问该家庭')
}

async function assertFamilyOwner (familyId, openid) {
  await assertFamilyMember(familyId, openid)
  const familyResult = await families.doc(familyId).get().catch(() => null)
  if (!familyResult?.data || familyResult.data.ownerOpenid !== openid) {
    throw new Error('只有创建者可以执行此操作')
  }
  return familyResult.data
}

async function claimFamilyBinding (transaction, openid, familyId, options = {}) {
  const bindingRef = transaction.collection('family_bindings').doc(familyBindingId(openid))
  const bindingResult = await bindingRef.get().catch(() => null)
  const binding = bindingResult?.data
  const allowLegacyDuplicates = Boolean(options.allowLegacyDuplicates)

  if (binding?.familyId && binding.familyId !== familyId && binding.state !== 'removed') {
    throw new Error(familyBindingLimitError)
  }

  const memberships = await transaction.collection('family_members').where({ openid }).limit(pageSize).get()
  const otherFamily = memberships.data.find(member => member.familyId && member.familyId !== familyId)
  if (otherFamily && !allowLegacyDuplicates) throw new Error(familyBindingLimitError)

  const now = Date.now()
  await bindingRef.set({
    data: {
      openid,
      familyId,
      state: 'active',
      createdAt: binding?.createdAt || now,
      updatedAt: now
    }
  })
}

async function backfillFamilyBinding (openid, familyId) {
  await runInTransaction(transaction => claimFamilyBinding(transaction, openid, familyId, { allowLegacyDuplicates: true }))
}

async function familyHasRecords (familyId) {
  const result = await records.where({ familyId }).limit(1).get().catch(() => null)
  return Boolean(result?.data?.length)
}

function hasBabyProfile (babyInfo) {
  return Boolean(babyInfo && typeof babyInfo === 'object' && Object.values(babyInfo).some(value => String(value || '').trim()))
}

async function findRecoverableFamilyId (openid, excludedFamilyId = '') {
  const binding = await getFamilyBinding(openid)
  if (binding?.state === 'active' && binding.familyId && binding.familyId !== excludedFamilyId && await isFamilyMember(binding.familyId, openid)) {
    return binding.familyId
  }

  const result = await members.where({ openid }).limit(pageSize).get()
  const memberships = result.data
    .filter(member => member.familyId)
    .sort((first, second) => Number(second.joinedAt || 0) - Number(first.joinedAt || 0))
  const candidates = []

  for (const membership of memberships) {
    if (membership.familyId === excludedFamilyId) continue
    const family = await families.doc(membership.familyId).get().catch(() => null)
    if (family?.data) {
      candidates.push({
        familyId: membership.familyId,
        joinedAt: Number(membership.joinedAt || 0),
        hasRecords: await familyHasRecords(membership.familyId),
        hasProfile: Boolean(family.data.babyName || hasBabyProfile(family.data.babyInfo))
      })
    }
  }
  candidates.sort((first, second) => Number(second.hasRecords) - Number(first.hasRecords) || Number(second.hasProfile) - Number(first.hasProfile) || second.joinedAt - first.joinedAt)
  return candidates[0]?.familyId || ''
}

function displayMemberName (member, viewerOpenid) {
  if (member.openid === viewerOpenid) return '我'
  return member.name && member.name !== '我' ? member.name : member.role || '家人'
}

async function fetchAllCollectionItems (query) {
  const data = []
  while (true) {
    const result = await query.skip(data.length).limit(pageSize).get()
    data.push(...result.data)
    if (result.data.length < pageSize) return data
  }
}

async function buildFamily (familyId, openid) {
  const familyResult = await families.doc(familyId).get()
  const family = familyResult.data
  const familyMembers = await fetchAllCollectionItems(members.where({ familyId }))
  if (!family.familyCode) {
    const familyCode = await generateUniqueFamilyCode()
    await families.doc(familyId).update({ data: { familyCode } })
    family.familyCode = familyCode
  }
  return {
    ...family,
    id: family._id,
    members: familyMembers.map(member => ({
      id: member._id,
      name: displayMemberName(member, openid),
      role: member.role || '家人',
      joinedAt: member.joinedAt || Date.now(),
      isOwner: member.openid === family.ownerOpenid,
      isSelf: member.openid === openid
    }))
  }
}

async function removeCollectionItems (collection, query) {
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

async function createFamily (openid, babyName, babyInfo = {}) {
  const now = Date.now()
  const familyCode = await generateUniqueFamilyCode()
  const familyId = await runInTransaction(async transaction => {
    const binding = await transaction.collection('family_bindings').doc(familyBindingId(openid)).get().catch(() => null)
    if (binding?.data?.familyId && binding.data.state !== 'removed') throw new Error(familyBindingLimitError)

    const legacyMemberships = await transaction.collection('family_members').where({ openid }).limit(1).get()
    if (legacyMemberships.data.length > 0) throw new Error(familyBindingLimitError)

    const familyResult = await transaction.collection('families').add({
      data: {
        babyName: babyName || '',
        babyInfo: babyInfo || {},
        familyCode,
        ownerOpenid: openid,
        createdAt: now,
        updatedAt: now
      }
    })
    await transaction.collection('family_members').add({
      data: {
        familyId: familyResult._id,
        openid,
        name: '家人',
        role: '家人',
        joinedAt: now,
        isOwner: true
      }
    })
    await transaction.collection('family_bindings').doc(familyBindingId(openid)).set({
      data: { openid, familyId: familyResult._id, state: 'active', createdAt: now, updatedAt: now }
    })
    return familyResult._id
  })
  return buildFamily(familyId, openid)
}

function mergeBabyProfile (current, incoming) {
  if (!hasBabyProfile(incoming)) return current || {}
  return Object.entries(incoming).reduce((result, [key, value]) => {
    if (String(value || '').trim()) result[key] = value
    return result
  }, { ...(current || {}) })
}

async function isEmptyFamily (family) {
  return !family.babyName && !hasBabyProfile(family.babyInfo) && !(await familyHasRecords(family._id))
}

async function ensureExistingFamily (familyId, event, openid) {
  const familyResult = await families.doc(familyId).get()
  const family = familyResult.data
  const recoverableFamilyId = await isEmptyFamily(family)
    ? await findRecoverableFamilyId(openid, familyId)
    : ''
  if (recoverableFamilyId) {
    await backfillFamilyBinding(openid, recoverableFamilyId)
    return buildFamily(recoverableFamilyId, openid)
  }
  if (family.ownerOpenid === openid && event.babyName) {
    await families.doc(familyId).update({
      data: {
        babyName: event.babyName,
        babyInfo: mergeBabyProfile(family.babyInfo, event.babyInfo),
        updatedAt: Date.now()
      }
    })
  }
  await backfillFamilyBinding(openid, familyId)
  return buildFamily(familyId, openid)
}

async function ensureFamily (event, openid) {
  const localFamilyId = event.familyId
  const binding = await getFamilyBinding(openid)

  if (binding?.state === 'removed' && localFamilyId && binding.familyId === localFamilyId) {
    throw new Error('你已被移出该家庭')
  }

  if (binding?.state === 'active' && binding.familyId && await isFamilyMember(binding.familyId, openid)) {
    return ensureExistingFamily(binding.familyId, event, openid)
  }

  if (localFamilyId && await isFamilyMember(localFamilyId, openid)) {
    return ensureExistingFamily(localFamilyId, event, openid)
  }

  const recoverableFamilyId = await findRecoverableFamilyId(openid)
  if (recoverableFamilyId) {
    await backfillFamilyBinding(openid, recoverableFamilyId)
    return buildFamily(recoverableFamilyId, openid)
  }

  return createFamily(openid, event.babyName, event.babyInfo)
}

async function restoreFamily (openid) {
  const binding = await getFamilyBinding(openid)
  if (binding?.state === 'removed') throw new Error('你已被移出该家庭')
  const recoverableFamilyId = await findRecoverableFamilyId(openid)
  if (!recoverableFamilyId) return null
  await backfillFamilyBinding(openid, recoverableFamilyId)
  return buildFamily(recoverableFamilyId, openid)
}

async function updateBaby (event, openid) {
  await assertFamilyOwner(event.familyId, openid)
  await families.doc(event.familyId).update({
    data: {
      babyName: event.babyName || '',
      babyInfo: event.babyInfo || {},
      updatedAt: Date.now()
    }
  })
  return buildFamily(event.familyId, openid)
}

async function updateMyRole (event, openid) {
  await assertFamilyMember(event.familyId, openid)
  const role = String(event.role || '家人').slice(0, 16)
  const result = await members.where({ familyId: event.familyId, openid }).limit(1).get()
  const member = result.data[0]
  if (!member) throw new Error('无权访问该家庭')
  await members.doc(member._id).update({
    data: {
      role,
      ...(!member.name || member.name === '我' ? { name: role } : {}),
      updatedAt: Date.now()
    }
  })
  return buildFamily(event.familyId, openid)
}

async function removeFamilyMember (event, openid) {
  const family = await assertFamilyOwner(event.familyId, openid)
  if (!event.memberId) throw new Error('缺少成员信息')

  const memberResult = await members.doc(event.memberId).get()
  const member = memberResult.data
  if (member.familyId !== event.familyId || member.openid === family.ownerOpenid) {
    throw new Error('不能移出创建者')
  }

  await runInTransaction(async transaction => {
    await transaction.collection('family_members').doc(event.memberId).remove()
    await transaction.collection('family_bindings').doc(familyBindingId(member.openid)).set({
      data: {
        openid: member.openid,
        familyId: event.familyId,
        state: 'removed',
        createdAt: Date.now(),
        updatedAt: Date.now()
      }
    })
  })
  await removeCollectionItems(reminderSettings, reminderSettings.where({ familyId: event.familyId, openid: member.openid }))
  await removeCollectionItems(invites, invites.where({ familyId: event.familyId }))
  await families.doc(event.familyId).update({
    data: {
      familyCode: await generateUniqueFamilyCode(),
      updatedAt: Date.now()
    }
  })
  return buildFamily(event.familyId, openid)
}

async function leaveFamily (event, openid) {
  const familyId = event.familyId
  await assertFamilyMember(familyId, openid)
  const familyResult = await families.doc(familyId).get().catch(() => null)
  const family = familyResult?.data
  if (!family) throw new Error('家庭不存在')
  if (family.ownerOpenid === openid) {
    throw new Error('创建者请先转让创建者身份，再退出家庭')
  }

  const memberResult = await members.where({ familyId, openid }).limit(1).get()
  const member = memberResult.data[0]
  if (!member) throw new Error('未找到当前家庭成员')

  await runInTransaction(async transaction => {
    await transaction.collection('family_members').doc(member._id).remove()
    await transaction.collection('family_bindings').doc(familyBindingId(openid)).remove()
  })
  await removeCollectionItems(reminderSettings, reminderSettings.where({ familyId, openid }))
  return { ok: true }
}

async function transferFamilyOwnership (event, openid) {
  const family = await assertFamilyOwner(event.familyId, openid)
  const targetMemberId = String(event.memberId || '')
  if (!targetMemberId) throw new Error('请选择要转让的家庭成员')

  const targetResult = await members.doc(targetMemberId).get().catch(() => null)
  const target = targetResult?.data
  if (!target || target.familyId !== event.familyId || target.openid === openid) {
    throw new Error('请选择另一位当前家庭成员')
  }

  await runInTransaction(async transaction => {
    const currentOwner = await transaction.collection('family_members').where({ familyId: event.familyId, openid }).limit(1).get()
    const latestTarget = await transaction.collection('family_members').doc(targetMemberId).get().catch(() => null)
    if (!currentOwner.data[0] || !latestTarget?.data || latestTarget.data.familyId !== event.familyId) {
      throw new Error('家庭成员已变更，请刷新后重试')
    }
    const now = Date.now()
    await transaction.collection('families').doc(event.familyId).update({
      data: { ownerOpenid: latestTarget.data.openid, updatedAt: now }
    })
    await transaction.collection('family_members').doc(currentOwner.data[0]._id).update({ data: { isOwner: false, updatedAt: now } })
    await transaction.collection('family_members').doc(targetMemberId).update({ data: { isOwner: true, updatedAt: now } })
  })
  return buildFamily(event.familyId, openid)
}

async function createInvite (event, openid) {
  await assertFamilyOwner(event.familyId, openid)
  const token = randomToken()
  const now = Date.now()
  await invites.doc(token).set({
    data: {
      token,
      familyId: event.familyId,
      createdBy: openid,
      createdAt: now,
      expiresAt: now + 7 * 24 * 60 * 60 * 1000,
      used: false
    }
  })
  return { token }
}

async function joinFamily (event, openid) {
  const token = String(event.token || '')
  const role = String(event.role || '家人').slice(0, 16)
  if (!token || token.length < 32) throw new Error('邀请已失效')

  const familyId = await runInTransaction(async transaction => {
    const inviteResult = await transaction.collection('invites').doc(token).get().catch(() => null)
    const invite = inviteResult?.data
    if (!invite || invite.used || Number(invite.expiresAt) < Date.now() || !invite.familyId) {
      throw new Error('邀请已失效')
    }

    await claimFamilyBinding(transaction, openid, invite.familyId)
    const existing = await transaction.collection('family_members').where({ familyId: invite.familyId, openid }).limit(1).get()
    if (existing.data.length === 0) {
      await transaction.collection('family_members').add({
        data: {
          familyId: invite.familyId,
          openid,
          name: role,
          role,
          joinedAt: Date.now(),
          isOwner: false
        }
      })
    }
    await transaction.collection('invites').doc(token).update({
      data: { used: true, usedBy: openid, usedAt: Date.now() }
    })
    return invite.familyId
  })
  return buildFamily(familyId, openid)
}

async function updateReminderSettings (event, openid) {
  await assertFamilyMember(event.familyId, openid)
  const now = Date.now()
  const settings = event.settings || {}
  const items = settings.items || {}
  const rawSubscriptionTypes = settings.subscriptionTypes || {}
  const subscriptionTypes = {
    feed: rawSubscriptionTypes.feed === undefined ? Boolean(settings.subscribeAccepted && items.feed) : Boolean(rawSubscriptionTypes.feed),
    medicine: rawSubscriptionTypes.medicine === undefined ? Boolean(settings.subscribeAccepted && items.medicine) : Boolean(rawSubscriptionTypes.medicine)
  }
  const data = {
    familyId: event.familyId,
    openid,
    enabled: Boolean(settings.enabled),
    dailyEnabled: settings.dailyEnabled === undefined ? Boolean(settings.enabled) : Boolean(settings.dailyEnabled),
    time: settings.time || '20:00',
    times: settings.times || {},
    items,
    oneTimeReminders: Array.isArray(settings.oneTimeReminders) ? settings.oneTimeReminders.slice(0, 50) : [],
    subscribeAccepted: subscriptionTypes.feed || subscriptionTypes.medicine,
    subscriptionTypes,
    templateId: event.templateId || '',
    templateIds: event.templateIds || {},
    updatedAt: now
  }
  const id = reminderSettingsId(openid)
  await runInTransaction(async transaction => {
    const canonical = await transaction.collection('reminder_settings').doc(id).get().catch(() => null)
    let existing = canonical?.data
    if (!existing) {
      const legacy = await transaction.collection('reminder_settings').where({ familyId: event.familyId, openid }).limit(1).get()
      existing = legacy.data[0]
      if (existing?._id && existing._id !== id) {
        await transaction.collection('reminder_settings').doc(existing._id).remove()
      }
    }
    await transaction.collection('reminder_settings').doc(id).set({
      data: { ...data, createdAt: existing?.createdAt || now }
    })
  })
  return { ok: true }
}

async function clearReminderSettings (event, openid) {
  await assertFamilyMember(event.familyId, openid)
  await removeCollectionItems(reminderSettings, reminderSettings.where({ familyId: event.familyId, openid }))
  return { ok: true }
}

async function getReminderSettings (event, openid) {
  await assertFamilyMember(event.familyId, openid)
  const canonical = await reminderSettings.doc(reminderSettingsId(openid)).get().catch(() => null)
  if (canonical?.data?.familyId === event.familyId) return { settings: canonical.data }
  const existed = await reminderSettings.where({ familyId: event.familyId, openid }).limit(1).get()
  return { settings: existed.data[0] || null }
}

function normalizeCareData (careData) {
  const data = careData && typeof careData === 'object' ? careData : {}
  return {
    medicinePlans: Array.isArray(data.medicinePlans) ? data.medicinePlans.slice(0, 100) : [],
    growthRecords: Array.isArray(data.growthRecords) ? data.growthRecords.slice(0, 500) : [],
    updatedAt: Number(data.updatedAt) || 0
  }
}

async function getCareData (event, openid) {
  await assertFamilyMember(event.familyId, openid)
  const familyResult = await families.doc(event.familyId).get()
  return { careData: normalizeCareData(familyResult.data.careData) }
}

async function saveCareData (event, openid) {
  await assertFamilyMember(event.familyId, openid)
  return runInTransaction(async transaction => {
    const familyResult = await transaction.collection('families').doc(event.familyId).get()
    const current = normalizeCareData(familyResult.data.careData)
    const hasExpectedVersion = Object.prototype.hasOwnProperty.call(event, 'expectedUpdatedAt')
    const expectedUpdatedAt = Number(event.expectedUpdatedAt || 0)
    if (hasExpectedVersion && expectedUpdatedAt !== current.updatedAt) {
      return { ok: false, conflict: true, careData: current }
    }

    const now = Date.now()
    const careData = { ...normalizeCareData(event.careData), updatedAt: now }
    await transaction.collection('families').doc(event.familyId).update({ data: { careData, updatedAt: now } })
    return { ok: true, careData }
  })
}

async function clearCareData (event, openid) {
  await assertFamilyOwner(event.familyId, openid)
  const now = Date.now()
  const careData = { ...normalizeCareData(), updatedAt: now }
  await families.doc(event.familyId).update({ data: { careData, updatedAt: now } })
  return { ok: true, careData }
}

async function saveQuickActionOrder (event, openid) {
  const order = Array.isArray(event.quickActionOrder) ? event.quickActionOrder : []
  const types = Array.isArray(event.quickActionTypes) ? event.quickActionTypes : []
  const columns = event.quickActionColumns === 4 ? 4 : 3
  if (order.length === 0) throw new Error('快捷操作顺序不能为空')

  const now = Date.now()
  const id = userPreferenceId(openid)
  await runInTransaction(async transaction => {
    const canonical = await transaction.collection('user_preferences').doc(id).get().catch(() => null)
    let existing = canonical?.data
    if (!existing) {
      const legacy = await transaction.collection('user_preferences').where({ openid }).limit(1).get()
      existing = legacy.data[0]
      if (existing?._id && existing._id !== id) {
        await transaction.collection('user_preferences').doc(existing._id).remove()
      }
    }
    await transaction.collection('user_preferences').doc(id).set({
      data: {
        openid,
        quickActionOrder: order,
        quickActionTypes: types,
        quickActionColumns: columns,
        createdAt: existing?.createdAt || now,
        updatedAt: now
      }
    })
  })
  return { ok: true, quickActionOrder: order, quickActionTypes: types, quickActionColumns: columns }
}

async function getQuickActionOrder (event, openid) {
  const canonical = await userPreferences.doc(userPreferenceId(openid)).get().catch(() => null)
  const existing = canonical?.data || (await userPreferences.where({ openid }).limit(1).get()).data[0]
  if (existing && Array.isArray(existing.quickActionOrder)) {
    return {
      quickActionOrder: existing.quickActionOrder,
      quickActionTypes: Array.isArray(existing.quickActionTypes) ? existing.quickActionTypes : undefined,
      quickActionColumns: existing.quickActionColumns === 4 ? 4 : existing.quickActionColumns === 3 ? 3 : undefined
    }
  }
  return { quickActionOrder: [], quickActionTypes: [] }
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  assertOpenid(OPENID)

  const action = event.action
  if (action === 'ensureFamily') return { family: await ensureFamily(event, OPENID) }
  if (action === 'restoreFamily') return { family: await restoreFamily(OPENID) }
  if (action === 'updateBaby') return { family: await updateBaby(event, OPENID) }
  if (action === 'updateMyRole') return { family: await updateMyRole(event, OPENID) }
  if (action === 'removeFamilyMember') return { family: await removeFamilyMember(event, OPENID) }
  if (action === 'leaveFamily') return leaveFamily(event, OPENID)
  if (action === 'transferFamilyOwnership') return { family: await transferFamilyOwnership(event, OPENID) }
  if (action === 'createInvite') return createInvite(event, OPENID)
  if (action === 'joinFamily') return { family: await joinFamily(event, OPENID) }
  if (action === 'updateReminderSettings') return updateReminderSettings(event, OPENID)
  if (action === 'clearReminderSettings') return clearReminderSettings(event, OPENID)
  if (action === 'getReminderSettings') return getReminderSettings(event, OPENID)
  if (action === 'getCareData') return getCareData(event, OPENID)
  if (action === 'saveCareData') return saveCareData(event, OPENID)
  if (action === 'clearCareData') return clearCareData(event, OPENID)
  if (action === 'saveQuickActionOrder') return saveQuickActionOrder(event, OPENID)
  if (action === 'getQuickActionOrder') return getQuickActionOrder(event, OPENID)

  throw new Error(`未知家庭操作：${action}`)
}

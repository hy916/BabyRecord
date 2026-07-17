const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()

const families = db.collection('families')
const members = db.collection('family_members')
const invites = db.collection('invites')
const reminderSettings = db.collection('reminder_settings')
const userPreferences = db.collection('user_preferences')
const pageSize = 100

function randomToken () {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`
}

function randomFamilyCode () {
  return String(Math.floor(100000 + Math.random() * 900000))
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
  if (!openid) {
    throw new Error('未获取到用户身份')
  }
}

async function isFamilyMember (familyId, openid) {
  if (!familyId || !openid) return false
  const result = await members.where({ familyId, openid }).limit(1).get()
  return result.data.length > 0
}

async function assertFamilyMember (familyId, openid) {
  const ok = await isFamilyMember(familyId, openid)
  if (!ok) {
    throw new Error('无权访问该家庭')
  }
}

function displayMemberName (member, viewerOpenid) {
  if (member.openid === viewerOpenid) return '我'
  // 旧版本将所有成员名称都写成“我”，在读取时按身份回退，避免历史家庭继续显示错误名称。
  return member.name && member.name !== '我' ? member.name : member.role || '家人'
}

async function buildFamily (familyId, openid) {
  const familyResult = await families.doc(familyId).get()
  const memberResult = await members.where({ familyId }).get()
  const family = familyResult.data
  // 老家庭可能没有 familyCode，自动补上
  if (!family.familyCode) {
    const familyCode = await generateUniqueFamilyCode()
    await families.doc(familyId).update({ data: { familyCode } })
    family.familyCode = familyCode
  }
  return {
    ...family,
    id: family._id,
    members: memberResult.data.map(member => ({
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
  const familyResult = await families.add({
    data: {
      babyName: babyName || '',
      babyInfo: babyInfo || {},
      familyCode,
      ownerOpenid: openid,
      createdAt: now,
      updatedAt: now
    }
  })
  const familyId = familyResult._id
  await members.add({
    data: {
      familyId,
      openid,
      name: '家人',
      role: '家人',
      joinedAt: now,
      isOwner: true
    }
  })
  return buildFamily(familyId, openid)
}

function hasBabyProfile (babyInfo) {
  return Boolean(babyInfo && typeof babyInfo === 'object' && Object.values(babyInfo).some(value => String(value || '').trim()))
}

function mergeBabyProfile (current, incoming) {
  if (!hasBabyProfile(incoming)) return current || {}
  return Object.entries(incoming).reduce((result, [key, value]) => {
    if (String(value || '').trim()) result[key] = value
    return result
  }, { ...(current || {}) })
}

async function ensureFamily (event, openid) {
  const familyId = event.familyId
  if (familyId && await isFamilyMember(familyId, openid)) {
    const familyResult = await families.doc(familyId).get()
    const family = familyResult.data
    if (family.ownerOpenid === openid && event.babyName) {
      await families.doc(familyId).update({
        data: {
          babyName: event.babyName,
          babyInfo: mergeBabyProfile(family.babyInfo, event.babyInfo),
          updatedAt: Date.now()
        }
      })
    }
    return buildFamily(familyId, openid)
  }
  if (familyId) {
    const familyResult = await families.doc(familyId).get().catch(() => null)
    if (familyResult?.data) throw new Error('你已被移出该家庭')
  }
  return createFamily(openid, event.babyName, event.babyInfo)
}

async function updateBaby (event, openid) {
  await assertFamilyMember(event.familyId, openid)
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
  const role = event.role || '家人'
  const result = await members.where({ familyId: event.familyId, openid }).limit(1).get()
  const member = result.data[0]
  if (!member) throw new Error('无权访问该家庭')
  await members.doc(member._id).update({
    data: {
      role,
      // 仅修复没有名称或由旧版本写入“我”的成员；未来增加昵称时不覆盖真实名称。
      ...(!member.name || member.name === '我' ? { name: role } : {}),
      updatedAt: Date.now()
    }
  })
  return buildFamily(event.familyId, openid)
}

async function removeFamilyMember (event, openid) {
  const familyResult = await families.doc(event.familyId).get()
  const family = familyResult.data
  if (family.ownerOpenid !== openid) throw new Error('只有创建者可以移出成员')
  if (!event.memberId) throw new Error('缺少成员信息')

  const memberResult = await members.doc(event.memberId).get()
  const member = memberResult.data
  if (member.familyId !== event.familyId || member.openid === family.ownerOpenid) {
    throw new Error('不能移出创建者')
  }

  await members.doc(event.memberId).remove()
  await removeCollectionItems(invites, invites.where({ familyId: event.familyId }))
  await families.doc(event.familyId).update({
    data: {
      familyCode: await generateUniqueFamilyCode(),
      updatedAt: Date.now()
    }
  })
  return buildFamily(event.familyId, openid)
}

async function createInvite (event, openid) {
  await assertFamilyMember(event.familyId, openid)
  const token = randomToken()
  const now = Date.now()
  await invites.add({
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
  let familyId = event.familyId
  let role = event.role || '家人'

  if (!event.token) {
    throw new Error('邀请已失效')
  }

  const inviteResult = await invites.where({ token: event.token }).limit(1).get()
  const invite = inviteResult.data[0]
  if (!invite || invite.used || invite.expiresAt < Date.now()) {
    throw new Error('邀请已失效')
  }
  familyId = invite.familyId

  if (!familyId) {
    throw new Error('邀请已失效')
  }

  const existed = await members.where({ familyId, openid }).limit(1).get()
  if (existed.data.length === 0) {
    await members.add({
      data: {
        familyId,
        openid,
        name: role,
        role,
        joinedAt: Date.now(),
        isOwner: false
      }
    })
  }

  await invites.doc(invite._id).update({
    data: {
      used: true,
      usedBy: openid,
      usedAt: Date.now()
    }
  })

  return buildFamily(familyId, openid)
}

async function joinByFamilyCode (event, openid) {
  const familyCode = String(event.familyCode || '').trim()
  if (!familyCode || !/^\d{6}$/.test(familyCode)) {
    throw new Error('请输入6位家庭号')
  }

  const result = await families.where({ familyCode }).limit(1).get()
  if (result.data.length === 0) {
    throw new Error('未找到该家庭号，请检查后重试')
  }

  const family = result.data[0]
  const familyId = family._id
  const role = event.role || '家人'

  const existed = await members.where({ familyId, openid }).limit(1).get()
  if (existed.data.length === 0) {
    await members.add({
      data: {
        familyId,
        openid,
        name: role,
        role,
        joinedAt: Date.now(),
        isOwner: false
      }
    })
  }

  return buildFamily(familyId, openid)
}

async function updateReminderSettings (event, openid) {
  await assertFamilyMember(event.familyId, openid)
  const now = Date.now()
  const settings = event.settings || {}
  const data = {
    familyId: event.familyId,
    openid,
    enabled: Boolean(settings.enabled),
    dailyEnabled: settings.dailyEnabled === undefined ? Boolean(settings.enabled) : Boolean(settings.dailyEnabled),
    time: settings.time || '20:00',
    times: settings.times || {},
    items: settings.items || {},
    oneTimeReminders: Array.isArray(settings.oneTimeReminders) ? settings.oneTimeReminders.slice(0, 50) : [],
    subscribeAccepted: Boolean(settings.subscribeAccepted),
    templateId: event.templateId || '',
    templateIds: event.templateIds || {},
    updatedAt: now
  }
  const existed = await reminderSettings.where({ familyId: event.familyId, openid }).limit(1).get()
  if (existed.data.length > 0) {
    await reminderSettings.doc(existed.data[0]._id).update({ data })
  } else {
    await reminderSettings.add({ data: { ...data, createdAt: now } })
  }
  return { ok: true }
}

async function clearReminderSettings (event, openid) {
  await assertFamilyMember(event.familyId, openid)
  await removeCollectionItems(reminderSettings, reminderSettings.where({ familyId: event.familyId, openid }))
  return { ok: true }
}

async function getReminderSettings (event, openid) {
  await assertFamilyMember(event.familyId, openid)
  const existed = await reminderSettings.where({ familyId: event.familyId, openid }).limit(1).get()
  return { settings: existed.data[0] || null }
}

function normalizeCareData (careData) {
  const data = careData && typeof careData === 'object' ? careData : {}
  return {
    medicinePlans: Array.isArray(data.medicinePlans) ? data.medicinePlans.slice(0, 100) : [],
    growthRecords: Array.isArray(data.growthRecords) ? data.growthRecords.slice(0, 500) : []
  }
}

async function getCareData (event, openid) {
  await assertFamilyMember(event.familyId, openid)
  const familyResult = await families.doc(event.familyId).get()
  return { careData: normalizeCareData(familyResult.data.careData) }
}

async function saveCareData (event, openid) {
  await assertFamilyMember(event.familyId, openid)
  await families.doc(event.familyId).update({
    data: { careData: normalizeCareData(event.careData), updatedAt: Date.now() }
  })
  return { ok: true }
}

async function clearCareData (event, openid) {
  await assertFamilyMember(event.familyId, openid)
  await families.doc(event.familyId).update({
    data: { careData: normalizeCareData(), updatedAt: Date.now() }
  })
  return { ok: true }
}

async function saveQuickActionOrder (event, openid) {
  const order = Array.isArray(event.quickActionOrder) ? event.quickActionOrder : []
  const types = Array.isArray(event.quickActionTypes) ? event.quickActionTypes : []
  const columns = event.quickActionColumns === 4 ? 4 : 3
  if (order.length === 0) {
    throw new Error('快捷操作顺序不能为空')
  }

  const now = Date.now()
  const existed = await userPreferences.where({ openid }).limit(1).get()
  if (existed.data.length > 0) {
    await userPreferences.doc(existed.data[0]._id).update({
      data: { quickActionOrder: order, quickActionTypes: types, quickActionColumns: columns, updatedAt: now }
    })
  } else {
    await userPreferences.add({
      data: { openid, quickActionOrder: order, quickActionTypes: types, quickActionColumns: columns, createdAt: now, updatedAt: now }
    })
  }
  return { ok: true, quickActionOrder: order, quickActionTypes: types, quickActionColumns: columns }
}

async function getQuickActionOrder (event, openid) {
  const existed = await userPreferences.where({ openid }).limit(1).get()
  if (existed.data.length > 0 && Array.isArray(existed.data[0].quickActionOrder)) {
    return {
      quickActionOrder: existed.data[0].quickActionOrder,
      quickActionTypes: Array.isArray(existed.data[0].quickActionTypes) ? existed.data[0].quickActionTypes : undefined,
      quickActionColumns: existed.data[0].quickActionColumns === 4 ? 4 : existed.data[0].quickActionColumns === 3 ? 3 : undefined
    }
  }
  return { quickActionOrder: [], quickActionTypes: [] }
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext()
  assertOpenid(OPENID)

  const action = event.action
  if (action === 'ensureFamily') return { family: await ensureFamily(event, OPENID) }
  if (action === 'updateBaby') return { family: await updateBaby(event, OPENID) }
  if (action === 'updateMyRole') return { family: await updateMyRole(event, OPENID) }
  if (action === 'removeFamilyMember') return { family: await removeFamilyMember(event, OPENID) }
  if (action === 'createInvite') return createInvite(event, OPENID)
  if (action === 'joinFamily') return { family: await joinFamily(event, OPENID) }
  if (action === 'joinByFamilyCode') return { family: await joinByFamilyCode(event, OPENID) }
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

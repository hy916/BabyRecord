import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from '@tarojs/components'
import Taro, { useDidShow, useLoad, useShareAppMessage, useShareTimeline } from '@tarojs/taro'
import { babyStorageKey, isBabyInfoComplete, type BabyInfo } from '../../utils/baby'
import { cacheFamily, createFamilyInvite, ensureCloudFamily, familyStorageKey, fetchCloudQuickActionConfig, joinFamilyByInvite, leaveCloudFamily, removeCloudFamilyMember, restoreCloudFamily, syncQuickActionConfigToCloud, transferCloudFamilyOwnership, updateCloudFamilyBaby, updateCloudFamilyMemberRole, type FamilyBabyInfo, type FamilyInfo } from '../../utils/family'
import { lastMutatedRecordStorageKey, routeForRecordEdit } from '../../utils/record-edit'
import { ReminderSettings, clearCloudReminderSettings, createDefaultReminderSettings, fetchReminderSettingsFromCloud, getReminderSettings, grantReminderSubscriptions, normalizeReminderSettings, reminderStorageKey, requestReminderSubscription, saveReminderSettings, scheduleOneTimeReminder, syncReminderSettingsToCloud, type OneTimeReminder, type OneTimeReminderDraft } from '../../utils/reminder'
import { adoptUnassignedRecordsForFamily, BabyRecord, RecordActivity, RecordType, StatRange, clearPendingRecordMutationsForFamily, currentTimeValue, fetchRecordActivitiesFromCloud, fetchRecordsFromCloud, getLastRecordCloudError, getPendingRecordMutationCount, getRecords, recordsStorageKey, relativeRecordLabel, removeAllRecordsForFamily, retryPendingRecordMutations, watchFamilyRecords } from '../../utils/records'
import { type SpeechResult, type SpeechState } from '../../utils/speech'
import { parseSpeechCommand, buildRouteFromSpeech, type ParsedSpeech } from '../../utils/speech-parser'
import { getSpeechVocabulary, saveSpeechVocabulary, speechVocabularyFromText, speechVocabularyToText, type SpeechVocabularyEntry } from '../../utils/speech-vocabulary'
import { clearSpeechDiagnostics, getSpeechDiagnostics, recordParsedSpeechDiagnostic, recordSpeechDiagnostic, type SpeechDiagnosticEntry } from '../../utils/speech-diagnostics'
import { type VoiceReviewState } from '../../utils/speech-review'
import { getSpeechConfirmationMode, saveSpeechConfirmationMode, shouldShowSpeechReview, type SpeechConfirmationMode } from '../../utils/speech-preferences'
import { createChineseTextPdf } from '../../utils/pdf'
import { careDataStorageKey, clearCareDataFromCloud } from '../../utils/care'
import { breastTimerStorageKey } from '../../utils/feeding-timer'
import FamilyBabySwitcher from '../../components/family-baby-switcher'
import HomeCardGrid from '../../components/home-card-grid'
import QuickRecordPanel from '../../components/quick-record-panel'
import DataMigrationPanel from '../../components/data-migration-panel'
import ReminderPanel from '../../components/reminder-panel'
import FamilyPanel from '../../components/family-panel'
import BabyEditor from '../../components/baby-editor'
import DiagnosticsPanel from '../../components/diagnostics-panel'
import SpeechVocabularyPanel from '../../components/speech-vocabulary-panel'
import VoiceReviewPanel from '../../components/voice-review-panel'
import StatRangeTabs from '../../components/stat-range-tabs'
import RecordTimeline from '../../components/record-timeline'
import './index.scss'
import { type QuickAction, type RecordDisplayMode, actionTemplates, voiceHints, recordTypeLabels, voiceFeedKindLabels, statRanges, quickActionOrderStorageKey, quickActionTypesStorageKey, quickActionColumnsStorageKey, recordDisplayModeStorageKey, genders, gestationalWeekOptions, gestationalDayOptions, deliveryTypes, familyRoles, caregiverRoles, reminderRecordTypes, voiceFeedKinds, defaultQuickActionOrder, defaultQuickActionTypes, createDefaultBaby, toFamilyBabyInfo, createDefaultFamily, oneTimeReminderDraftFrom, scheduledAtFromDraft, normalizeQuickActionOrder, normalizeQuickActionTypes, normalizeQuickActionColumns, moveQuickAction, todayValue, decodeQueryValue, calcAge, recordsByRange, sumMl, sumFoodGram, sumSleepMinutes, formatMinutes, diaperBreakdown, safeJsonParse, normalizeRecordDisplayMode, compactRecordSummary, normalizeImportedRecords, recordMergeKey, mergeRecords, importedRecordRange, normalizeImportedBaby, normalizeImportedFamily, familyJoinErrorMessage, displayFamilyMemberName } from '../../utils/index-helpers'

type QuickGridRect = {
  left: number
  top: number
  width: number
  height: number
}

type BabyDataPackage = {
  app: 'BabyRecord'
  version: 1
  exportedAt: number
  baby: BabyInfo
  family: FamilyInfo
  reminderSettings: ReminderSettings
  quickActionOrder: RecordType[]
  quickActionTypes?: RecordType[]
  quickActionColumns?: 3 | 4
  records: BabyRecord[]
}

function openPage (path: string) {
  Taro.navigateTo({ url: path })
}

export default function Index () {
  const [baby, setBaby] = useState<BabyInfo>(createDefaultBaby())
  const [statusBarHeight, setStatusBarHeight] = useState(0)
  const [navBarHeight, setNavBarHeight] = useState(44)
  useEffect(() => {
    const winInfo = Taro.getWindowInfo()
    const statusBar = winInfo.statusBarHeight || 0
    const menuButton = Taro.getMenuButtonBoundingClientRect?.()
    if (menuButton) {
      const navHeight = menuButton.height + (menuButton.top - statusBar) * 2
      setNavBarHeight(Math.round(navHeight))
    }
    setStatusBarHeight(statusBar)
  }, [])
  const [draft, setDraft] = useState<BabyInfo>(baby)
  const [family, setFamily] = useState<FamilyInfo>(() => createDefaultFamily(baby.name))
  const [familyCloudReady, setFamilyCloudReady] = useState(false)
  const [joinRoleIndex, setJoinRoleIndex] = useState(familyRoles.indexOf('其他家人'))
  const [inviteToken, setInviteToken] = useState('')
  const [reminderSettings, setReminderSettings] = useState<ReminderSettings>(() => createDefaultReminderSettings())
  const [reminderDraft, setReminderDraft] = useState<ReminderSettings>(() => createDefaultReminderSettings())
  const [showEditor, setShowEditor] = useState(false)
  const [editorTab, setEditorTab] = useState<'profile' | 'settings'>('profile')
  const [useCustomCaregiverRole, setUseCustomCaregiverRole] = useState(false)
  const [showFamilyPanel, setShowFamilyPanel] = useState(false)
  const [familyTab, setFamilyTab] = useState(0)
  const [showFamilyCode, setShowFamilyCode] = useState(false)
  const [showReminderPanel, setShowReminderPanel] = useState(false)
  const [reminderManagerType, setReminderManagerType] = useState<OneTimeReminder['type'] | null>(null)
  const [oneTimeReminderDraft, setOneTimeReminderDraft] = useState<OneTimeReminderDraft | null>(null)
  const [showDataPanel, setShowDataPanel] = useState(false)
  const [showDiagnosticsPanel, setShowDiagnosticsPanel] = useState(false)
  const [diagnosticsTab, setDiagnosticsTab] = useState<'speech' | 'activity'>('activity')
  const [recordActivities, setRecordActivities] = useState<RecordActivity[]>([])
  const [activityLogPage, setActivityLogPage] = useState(0)
  const [activityLogCursors, setActivityLogCursors] = useState<Array<string | null>>([null])
  const [activityLogHasMore, setActivityLogHasMore] = useState(false)
  const [activityLogLoading, setActivityLogLoading] = useState(false)
  const [activityLogError, setActivityLogError] = useState('')
  const [showSpeechVocabularyPanel, setShowSpeechVocabularyPanel] = useState(false)
  const [speechVocabulary, setSpeechVocabulary] = useState<SpeechVocabularyEntry[]>(() => getSpeechVocabulary())
  const [speechVocabularyDraft, setSpeechVocabularyDraft] = useState('')
  const [speechDiagnostics, setSpeechDiagnostics] = useState<SpeechDiagnosticEntry[]>([])
  const [speechConfirmationMode, setSpeechConfirmationMode] = useState<SpeechConfirmationMode>(getSpeechConfirmationMode)
  const [voiceReview, setVoiceReview] = useState<VoiceReviewState | null>(null)
  const [recordDisplayCount, setRecordDisplayCount] = useState(5)
  const [recordDisplayMode, setRecordDisplayMode] = useState<RecordDisplayMode>(() => normalizeRecordDisplayMode(Taro.getStorageSync(recordDisplayModeStorageKey)))
  const [records, setRecords] = useState<BabyRecord[]>([])
  const [pendingSyncCount, setPendingSyncCount] = useState(0)
  const [syncingRecords, setSyncingRecords] = useState(false)
  const [recordCloudError, setRecordCloudError] = useState('')
  const [quickExpanded, setQuickExpanded] = useState(false)
  const [quickConfigOpen, setQuickConfigOpen] = useState(false)
  const [quickActionOrder, setQuickActionOrder] = useState<RecordType[]>(defaultQuickActionOrder)
  const [quickActionTypes, setQuickActionTypes] = useState<RecordType[]>(defaultQuickActionTypes)
  const [quickActionColumns, setQuickActionColumns] = useState<3 | 4>(3)
  const [draggingQuickType, setDraggingQuickType] = useState<RecordType | null>(null)
  const [statsExpanded, setStatsExpanded] = useState(false)
  const [selectedRecordType, setSelectedRecordType] = useState<RecordType | null>(null)
  const [voiceState, setVoiceState] = useState<SpeechState>('idle')
  const [voiceHintKey, setVoiceHintKey] = useState(() => Date.now())
  const [voiceHint, setVoiceHint] = useState(voiceHints[0])
  const [statRange, setStatRange] = useState<StatRange>('today')
  const [highlightRecordId, setHighlightRecordId] = useState('')
  const [touchStartY, setTouchStartY] = useState(0)
  const quickGridRectRef = useRef<QuickGridRect | null>(null)
  const quickActionOrderRef = useRef<RecordType[]>(defaultQuickActionOrder)
  const quickActionTypesRef = useRef<RecordType[]>(defaultQuickActionTypes)
  const quickActionColumnsRef = useRef<3 | 4>(3)
  const voiceHintIndexRef = useRef(0)
  const quickDraggingRef = useRef(false)
  const suppressNextQuickClickRef = useRef(false)
  const familySyncVersionRef = useRef(0)
  const quickActionCloudSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fabGestureRef = useRef(false)

  const collapseQuickPanel = () => {
    setQuickExpanded(false)
    setQuickConfigOpen(false)
    quickDraggingRef.current = false
    quickGridRectRef.current = null
    setDraggingQuickType(null)
  }

  const changeRecordDisplayMode = (mode: RecordDisplayMode) => {
    setRecordDisplayMode(mode)
    Taro.setStorageSync(recordDisplayModeStorageKey, mode)
  }

  const refreshPendingSyncCount = useCallback((familyId?: string) => {
    setPendingSyncCount(getPendingRecordMutationCount(familyId))
  }, [])

  const retryRecordSync = async () => {
    if (!familyCloudReady || !family.id || syncingRecords) {
      if (!familyCloudReady) Taro.showToast({ title: '云端家庭未就绪', icon: 'none' })
      return
    }
    setSyncingRecords(true)
    try {
      await retryPendingRecordMutations(family.id)
      const nextRecords = await fetchRecordsFromCloud(family.id)
      setRecords(nextRecords)
      refreshPendingSyncCount(family.id)
      const cloudError = getLastRecordCloudError()
      setRecordCloudError(cloudError)
      Taro.showToast({ title: cloudError ? '云端读取失败，已保留本机记录' : getPendingRecordMutationCount(family.id) ? '仍有记录待同步' : '记录已同步', icon: cloudError ? 'none' : 'success' })
    } finally {
      setSyncingRecords(false)
    }
  }

  const stopModalTouchMove = (event: { stopPropagation?: () => void }) => {
    event.stopPropagation?.()
  }

  const saveFamily = useCallback((next: FamilyInfo) => {
    setFamily(next)
    cacheFamily(next)
  }, [])

  const clearFamilyData = useCallback((title = '已移出家庭', content = '创建者已将你移出该家庭。本地的家庭、宝宝资料、记录、照护计划和提醒已清除。') => {
    familySyncVersionRef.current += 1
    Taro.removeStorageSync(familyStorageKey)
    Taro.removeStorageSync(babyStorageKey)
    Taro.removeStorageSync(recordsStorageKey)
    Taro.removeStorageSync(reminderStorageKey)
    Taro.removeStorageSync(careDataStorageKey)
    Taro.removeStorageSync(breastTimerStorageKey)
    Taro.removeStorageSync(lastMutatedRecordStorageKey)
    clearPendingRecordMutationsForFamily()

    const nextBaby = createDefaultBaby()
    const nextFamily = createDefaultFamily()
    const nextReminder = createDefaultReminderSettings()
    setBaby(nextBaby)
    setDraft(nextBaby)
    setRecords([])
    setRecordActivities([])
    setActivityLogPage(0)
    setActivityLogCursors([null])
    setActivityLogHasMore(false)
    setActivityLogError('')
    setPendingSyncCount(0)
    setRecordCloudError('')
    setReminderSettings(nextReminder)
    setReminderDraft(nextReminder)
    setFamilyCloudReady(false)
    setInviteToken('')
    saveFamily(nextFamily)
    setShowFamilyPanel(false)
    setShowReminderPanel(false)
    setShowDataPanel(false)
    setShowDiagnosticsPanel(false)
    setEditorTab('profile')
    setShowEditor(true)
    Taro.showModal({
      title,
      content,
      showCancel: false,
      confirmColor: '#f75b9c'
    })
  }, [saveFamily])

  const syncFamilyToCloud = (targetFamily: FamilyInfo, babyName: string, babyInfo?: FamilyBabyInfo) => {
    const syncVersion = familySyncVersionRef.current + 1
    familySyncVersionRef.current = syncVersion
    setFamilyCloudReady(false)

    void ensureCloudFamily(targetFamily, babyName, babyInfo)
      .then(cloudFamily => {
        if (familySyncVersionRef.current !== syncVersion) return
        if (!cloudFamily) return

        const recoveredExistingFamily = cloudFamily.id !== targetFamily.id && Boolean(
          cloudFamily.babyName || Object.values(cloudFamily.babyInfo || {}).some(Boolean)
        )
        saveFamily(cloudFamily)
        setFamilyCloudReady(true)
        void adoptUnassignedRecordsForFamily(cloudFamily.id)
          .then(() => fetchRecordsFromCloud(cloudFamily.id))
          .then(nextRecords => {
            if (familySyncVersionRef.current !== syncVersion) return
            setRecords(nextRecords)
            setRecordCloudError(getLastRecordCloudError())
            refreshPendingSyncCount(cloudFamily.id)
          })
        if (recoveredExistingFamily) {
          const selfMember = cloudFamily.members.find(member => member.isSelf)
          const restoredBaby = normalizeImportedBaby({
            ...cloudFamily.babyInfo,
            name: cloudFamily.babyInfo?.name || cloudFamily.babyName
          })
          const nextBaby = {
            ...restoredBaby,
            caregiverRole: selfMember?.role || restoredBaby.caregiverRole
          }
          setBaby(nextBaby)
          setDraft(nextBaby)
          Taro.setStorageSync(babyStorageKey, nextBaby)
          setShowEditor(false)
        }
      })
      .catch(error => {
        if (String(error).includes('你已被移出该家庭')) clearFamilyData()
      })
  }

  const ensureFamily = (babyName = baby.name, babyInfo?: FamilyBabyInfo) => {
    const profile = babyInfo || (isBabyInfoComplete(baby) ? toFamilyBabyInfo(baby) : undefined)
    const saved = Taro.getStorageSync<FamilyInfo>(familyStorageKey)
    if (saved?.id && Array.isArray(saved.members)) {
      const normalized = {
        ...saved,
        babyName: saved.babyName || babyName,
        cloudReady: false,
        members: saved.members.length > 0 ? saved.members : createDefaultFamily(babyName).members
      }
      setFamily(normalized)
      cacheFamily(normalized)
      syncFamilyToCloud(normalized, babyName, profile)
      return normalized
    }

    const next = createDefaultFamily(babyName)
    setFamily(next)
    cacheFamily(next)
    syncFamilyToCloud(next, babyName, profile)
    return next
  }

  const buildInvitePath = (targetFamily = family, token = inviteToken) => {
    const params = [
      `inviteFamilyId=${encodeURIComponent(targetFamily.id)}`,
      `babyName=${encodeURIComponent(baby.name)}`
    ]
    if (token) params.push(`inviteToken=${encodeURIComponent(token)}`)
    return `/pages/index/index?${params.join('&')}`
  }

  const applyJoinedFamily = (joinedFamily: FamilyInfo, fallbackBabyName = '', selfRole = '') => {
    const currentMember = joinedFamily.members.find(member => member.isSelf)
    const sharedBaby = normalizeImportedBaby({
      ...joinedFamily.babyInfo,
      name: joinedFamily.babyInfo?.name || joinedFamily.babyName || fallbackBabyName
    })
    const savedBaby = Taro.getStorageSync<Partial<BabyInfo>>(babyStorageKey)
    const nextBaby = {
      ...sharedBaby,
      caregiverRole: currentMember?.role || selfRole || savedBaby.caregiverRole || ''
    }

    saveFamily(joinedFamily)
    setFamilyCloudReady(true)
    void adoptUnassignedRecordsForFamily(joinedFamily.id)
      .then(() => fetchRecordsFromCloud(joinedFamily.id))
      .then(nextRecords => {
        setRecords(nextRecords)
        setRecordCloudError(getLastRecordCloudError())
        refreshPendingSyncCount(joinedFamily.id)
      })
    setBaby(nextBaby)
    setDraft(nextBaby)
    Taro.setStorageSync(babyStorageKey, nextBaby)
  }

  const acceptFamilyInvite = async (options: Record<string, string | undefined>) => {
    const token = decodeQueryValue(options.inviteToken)
    const inviteFamilyId = decodeQueryValue(options.inviteFamilyId)
    if (!inviteFamilyId && !token) return

    const invitedBabyName = decodeQueryValue(options.babyName)
    let role = '其他家人'
    try {
      const selection = await Taro.showActionSheet({ itemList: familyRoles })
      role = familyRoles[selection.tapIndex] || role
    } catch {
      return
    }
    familySyncVersionRef.current += 1
    setFamilyCloudReady(false)

    const hadCloudFamily = familyCloudReady && Boolean(family.id)
    let joinedFamily: FamilyInfo | null = null
    try {
      joinedFamily = await joinFamilyByInvite(token, inviteFamilyId, role, invitedBabyName)
    } catch (error) {
      setFamilyCloudReady(hadCloudFamily)
      Taro.showModal({
        title: '加入家庭失败',
        content: familyJoinErrorMessage(error, '暂时无法确认你的家庭访问权限，请稍后重新打开邀请链接。'),
        showCancel: false,
        confirmColor: '#f75b9c'
      })
      return
    }
    if (!joinedFamily) {
      Taro.showModal({
        title: '加入家庭失败',
        content: '暂时无法确认你的家庭访问权限，请稍后重新打开邀请链接。',
        showCancel: false,
        confirmColor: '#f75b9c'
      })
      return
    }

    const nextFamily = joinedFamily
    applyJoinedFamily(nextFamily, invitedBabyName, role)

    setShowFamilyPanel(true)
    Taro.showModal({
      title: '已加入家庭记录',
      content: `你已加入${nextFamily.babyName || invitedBabyName || '宝宝'}的记录家庭，可以和家人一起记录宝宝日常。`,
      showCancel: false,
      confirmColor: '#f75b9c'
    })
  }

  useShareAppMessage(() => ({
    title: '宝宝记录 - 轻松记录宝宝成长日常',
    path: showFamilyPanel && inviteToken ? buildInvitePath() : '/pages/index/index'
  }))

  useShareTimeline(() => ({
    title: '宝宝记录 - 轻松记录宝宝成长日常',
    query: ''
  }))

  useLoad((options) => {
    const hasFamilyInvite = Boolean((options as Record<string, string | undefined>).inviteFamilyId || (options as Record<string, string | undefined>).inviteToken)
    const familyCodeParam = decodeQueryValue((options as Record<string, string | undefined>).familyCode)
    const shouldEditBaby = Boolean((options as Record<string, string | undefined>).editBaby)
    const saved = Taro.getStorageSync<Partial<BabyInfo>>(babyStorageKey)
    const hasSavedBaby = Boolean(saved && Object.values(saved).some(Boolean))
    if (hasSavedBaby) {
      const normalized: BabyInfo = {
        ...saved,
        name: saved.name || '',
        gender: saved.gender || '',
        birthday: saved.birthday || '',
        birthTime: saved.birthTime || '',
        birthWeight: saved.birthWeight && Number(saved.birthWeight) < 20
          ? String(Math.round(Number(saved.birthWeight) * 1000))
          : saved.birthWeight || '',
        birthLength: saved.birthLength || '',
        gestationalWeeks: saved.gestationalWeeks || '',
        gestationalDays: saved.gestationalDays || '',
        deliveryType: saved.deliveryType || '',
        caregiverRole: saved.caregiverRole || ''
      }
      setBaby(normalized)
      setDraft(normalized)
      if ((!isBabyInfoComplete(normalized) || shouldEditBaby) && !hasFamilyInvite) setShowEditor(true)
    } else if (!hasFamilyInvite || shouldEditBaby) {
      setShowEditor(true)
    }
    if (!hasFamilyInvite) {
      const savedBaby = normalizeImportedBaby(saved)
      if (isBabyInfoComplete(savedBaby)) {
        ensureFamily(savedBaby.name || baby.name, toFamilyBabyInfo(savedBaby))
      } else {
        void restoreCloudFamily().then(cloudFamily => {
          if (!cloudFamily) return
          applyJoinedFamily(cloudFamily)
          const restoredBaby = normalizeImportedBaby({
            ...cloudFamily.babyInfo,
            name: cloudFamily.babyInfo?.name || cloudFamily.babyName
          })
          if (isBabyInfoComplete(restoredBaby)) setShowEditor(false)
        }).catch(error => {
          if (String(error).includes('你已被移出该家庭')) {
            clearFamilyData()
            return
          }
          console.warn('恢复云端家庭失败', error)
          Taro.showToast({ title: '云端家庭读取失败，请稍后重试', icon: 'none' })
        })
      }
    }
    const savedReminder = normalizeReminderSettings(Taro.getStorageSync<Partial<ReminderSettings>>(reminderStorageKey))
    setReminderSettings(savedReminder)
    setReminderDraft(savedReminder)
    const savedQuickActionOrder = normalizeQuickActionOrder(Taro.getStorageSync<RecordType[]>(quickActionOrderStorageKey))
    const savedQuickActionTypes = normalizeQuickActionTypes(Taro.getStorageSync<RecordType[]>(quickActionTypesStorageKey), savedQuickActionOrder)
    const savedQuickActionColumns = normalizeQuickActionColumns(Taro.getStorageSync<unknown>(quickActionColumnsStorageKey))
    quickActionOrderRef.current = savedQuickActionOrder
    quickActionTypesRef.current = savedQuickActionTypes
    quickActionColumnsRef.current = savedQuickActionColumns
    setQuickActionOrder(savedQuickActionOrder)
    setQuickActionTypes(savedQuickActionTypes)
    setQuickActionColumns(savedQuickActionColumns)
    void acceptFamilyInvite(options as Record<string, string | undefined>)

    if (familyCodeParam) {
      Taro.showModal({
        title: '请使用新的邀请二维码',
        content: '家庭号仅用于核对，不再具备加入权限。请让家庭创建者重新分享邀请二维码或邀请链接。',
        showCancel: false,
        confirmColor: '#f75b9c'
      })
    }
  })

  useEffect(() => {
    if (!family.id || !familyCloudReady) return undefined

    void fetchRecordsFromCloud(family.id).then(nextRecords => {
      const cloudError = getLastRecordCloudError()
      if (/无权访问该家庭记录|你已被移出该家庭/.test(cloudError)) {
        clearFamilyData()
        return
      }
      setRecords(nextRecords)
      setRecordCloudError(cloudError)
      refreshPendingSyncCount(family.id)
    })
    const watcher = watchFamilyRecords(family.id, nextRecords => {
      setRecords(nextRecords)
      setRecordCloudError(getLastRecordCloudError())
      refreshPendingSyncCount(family.id)
    }, error => {
      const message = error instanceof Error ? error.message : String(error || '')
      if (/无权访问该家庭记录|你已被移出该家庭/.test(message)) {
        clearFamilyData()
        return
      }
      setRecordCloudError(message)
    })
    return () => {
      void watcher?.close()
    }
  }, [clearFamilyData, family.id, familyCloudReady, refreshPendingSyncCount])

  useEffect(() => {
    if (!familyCloudReady) return
    void fetchCloudQuickActionConfig().then(cloudConfig => {
      if (!cloudConfig || cloudConfig.quickActionOrder.length === 0) return
      const order = normalizeQuickActionOrder(cloudConfig.quickActionOrder)
      const columns = normalizeQuickActionColumns(cloudConfig.quickActionColumns)
      const types = normalizeQuickActionTypes(cloudConfig.quickActionTypes, order)
      if (order.join(',') !== quickActionOrderRef.current.join(',') || types.join(',') !== quickActionTypesRef.current.join(',') || columns !== quickActionColumnsRef.current) {
        quickActionOrderRef.current = order
        quickActionTypesRef.current = types
        quickActionColumnsRef.current = columns
        setQuickActionOrder(order)
        setQuickActionTypes(types)
        setQuickActionColumns(columns)
        Taro.setStorageSync(quickActionOrderStorageKey, order)
        Taro.setStorageSync(quickActionTypesStorageKey, types)
        Taro.setStorageSync(quickActionColumnsStorageKey, columns)
      }
    })
  }, [familyCloudReady])

  useDidShow(() => {
    collapseQuickPanel()
    let nextHintIndex = Math.floor(Math.random() * voiceHints.length)
    if (voiceHints.length > 1 && nextHintIndex === voiceHintIndexRef.current) {
      nextHintIndex = (nextHintIndex + 1) % voiceHints.length
    }
    voiceHintIndexRef.current = nextHintIndex
    setVoiceHint(voiceHints[nextHintIndex])
    setVoiceHintKey(Date.now())
    const savedReminder = normalizeReminderSettings(Taro.getStorageSync<Partial<ReminderSettings>>(reminderStorageKey))
    if (familyCloudReady && family.id) {
      void fetchRecordsFromCloud(family.id).then(nextRecords => {
        setRecords(nextRecords)
        setRecordCloudError(getLastRecordCloudError())
        refreshPendingSyncCount(family.id)
      })
    } else {
      setRecords(getRecords())
      setRecordCloudError('')
      refreshPendingSyncCount(family.id)
    }
    setReminderSettings(savedReminder)
    setReminderDraft(savedReminder)
    const lastMutatedRecordId = Taro.getStorageSync<string>(lastMutatedRecordStorageKey)
    if (lastMutatedRecordId) {
      setHighlightRecordId(lastMutatedRecordId)
      Taro.removeStorageSync(lastMutatedRecordStorageKey)
      setTimeout(() => setHighlightRecordId(''), 2400)
    }
  })

  const openBabyEditor = () => {
    setDraft(baby)
    setUseCustomCaregiverRole(Boolean(baby.caregiverRole && !caregiverRoles.includes(baby.caregiverRole)))
    setEditorTab('profile')
    setShowEditor(true)
  }

  const saveBaby = async () => {
    const next = {
      ...draft,
      name: draft.name.trim(),
      caregiverRole: draft.caregiverRole.trim()
    }
    if (!isBabyInfoComplete(next)) {
      Taro.showToast({ title: '请填写宝宝姓名和出生日期', icon: 'none' })
      return
    }
    const selfMember = family.members.find(member => member.isSelf)
    const isOwner = Boolean(selfMember?.isOwner)
    if (familyCloudReady && family.id && !isOwner) {
      const roleFamily = await updateCloudFamilyMemberRole(family.id, next.caregiverRole)
      if (!roleFamily) {
        Taro.showToast({ title: '身份保存失败，请稍后重试', icon: 'none' })
        return
      }
      const localBaby = { ...baby, caregiverRole: next.caregiverRole }
      setBaby(localBaby)
      setDraft(localBaby)
      Taro.setStorageSync(babyStorageKey, localBaby)
      saveFamily(roleFamily)
      setShowEditor(false)
      Taro.showToast({ title: '身份已保存，共享宝宝资料仅创建者可修改', icon: 'none' })
      return
    }
    const nextFamily = {
      ...family,
      babyName: next.name,
      members: family.members.map(member => member.isSelf ? { ...member, role: next.caregiverRole } : member)
    }
    const cloudFamily = await ensureCloudFamily(nextFamily, next.name, toFamilyBabyInfo(next))
    if (!cloudFamily) {
      const localFamily = { ...nextFamily, cloudReady: false }
      setBaby(next)
      setDraft(next)
      Taro.setStorageSync(babyStorageKey, next)
      saveFamily(localFamily)
      setFamilyCloudReady(false)
      setShowEditor(false)
      Taro.showToast({ title: '已保存本机，云端未同步', icon: 'none' })
      return
    }

    const cloudSelf = cloudFamily.members.find(member => member.isSelf)
    if (!cloudSelf?.isOwner) {
      saveFamily(cloudFamily)
      setFamilyCloudReady(true)
      Taro.showToast({ title: '当前账号无权修改共享宝宝资料', icon: 'none' })
      return
    }
    const updatedFamily = await updateCloudFamilyBaby(cloudFamily.id, next.name, toFamilyBabyInfo(next))
    if (!updatedFamily) {
      Taro.showToast({ title: '宝宝信息云端保存失败', icon: 'none' })
      return
    }
    const roleFamily = await updateCloudFamilyMemberRole(updatedFamily.id, next.caregiverRole)
    setBaby(next)
    setDraft(next)
    Taro.setStorageSync(babyStorageKey, next)
    saveFamily(roleFamily || updatedFamily)
    setFamilyCloudReady(true)
    setShowEditor(false)
    Taro.showToast({ title: '宝宝信息已保存', icon: 'success' })
  }

  const resetLocalData = () => {
    Taro.clearStorageSync()
    const nextBaby = createDefaultBaby()
    setBaby(nextBaby)
    setDraft(nextBaby)
    setRecords([])
    setSelectedRecordType(null)
    setEditorTab('profile')
    setShowEditor(true)
    setShowReminderPanel(false)
    setShowDataPanel(false)
    setStatsExpanded(false)
    quickActionOrderRef.current = defaultQuickActionOrder
    quickActionTypesRef.current = defaultQuickActionTypes
    quickActionColumnsRef.current = 3
    setQuickActionOrder(defaultQuickActionOrder)
    setQuickActionTypes(defaultQuickActionTypes)
    setQuickActionColumns(3)
    const nextReminder = createDefaultReminderSettings()
    setReminderSettings(nextReminder)
    setReminderDraft(nextReminder)
    const nextFamily = createDefaultFamily(nextBaby.name)
    setFamilyCloudReady(false)
    saveFamily(nextFamily)
  }

  const clearCache = async () => {
    const isOwner = family.members.some(member => member.isSelf && member.isOwner)
    const canClearCloud = Boolean(familyCloudReady && family.id && isOwner)
    let clearCloud = false

    if (canClearCloud) {
      try {
        const action = await Taro.showActionSheet({
          itemList: ['仅清除本机数据', '清除本机和云端记录'],
          itemColor: '#f75b9c'
        })
        clearCloud = action.tapIndex === 1
      } catch {
        return
      }
    }

    Taro.showModal({
      title: '清除所有数据',
      content: clearCloud
        ? '将清除本机数据、当前家庭云端记录和云端提醒设置，是否继续？'
        : '将清除本机宝宝信息、提醒设置和本地记录，云端家庭记录会保留。',
      confirmColor: '#f75b9c',
      success: result => {
        if (!result.confirm) return
        void (async () => {
          if (clearCloud) {
            const [recordsCleared, remindersCleared, careCleared] = await Promise.all([
              removeAllRecordsForFamily(family.id),
              clearCloudReminderSettings(family.id),
              clearCareDataFromCloud()
            ])
            if (!recordsCleared || !remindersCleared || !careCleared.ok) {
              Taro.showModal({
                title: '云端数据未清除',
                content: '为避免本机显示与云端不一致，本机数据没有被清除。请检查网络或家庭创建者权限后重试。',
                showCancel: false,
                confirmColor: '#f75b9c'
              })
              return
            }
          }
          resetLocalData()
          Taro.showToast({ title: '已清除', icon: 'success' })
        })()
      }
    })
  }

  const refreshInviteToken = async (targetFamily = family) => {
    if (!targetFamily.members.some(member => member.isSelf && member.isOwner)) {
      Taro.showToast({ title: '只有家庭创建者可以创建邀请', icon: 'none' })
      return ''
    }
    const syncVersion = familySyncVersionRef.current + 1
    familySyncVersionRef.current = syncVersion
    setFamilyCloudReady(false)

    const cloudFamily = await ensureCloudFamily(targetFamily, baby.name)
    if (familySyncVersionRef.current !== syncVersion) return ''
    if (!cloudFamily) {
      setInviteToken('')
      Taro.showToast({ title: '云端家庭未就绪', icon: 'none' })
      return ''
    }

    saveFamily(cloudFamily)
    setFamilyCloudReady(true)
    const token = await createFamilyInvite(cloudFamily.id)
    setInviteToken(token)
    return token
  }

  const openFamilyPanel = () => {
    if (!familyCloudReady && !isBabyInfoComplete(baby)) {
      setFamilyTab(1)
      setShowEditor(false)
      setShowFamilyPanel(true)
      return
    }
    const nextFamily = ensureFamily(baby.name)
    setShowEditor(false)
    setShowFamilyPanel(true)
    const isOwner = nextFamily.members.some(member => member.isSelf && member.isOwner)
    setFamilyTab(nextFamily.cloudReady || isOwner ? 0 : 1)
    if (isOwner) void refreshInviteToken(nextFamily)
  }

  const openReminderPanel = () => {
    const next = getReminderSettings()
    setReminderSettings(next)
    setReminderDraft(next)
    setShowEditor(false)
    setShowReminderPanel(true)
    if (familyCloudReady && family.id) {
      void fetchReminderSettingsFromCloud(family.id).then(cloudSettings => {
        if (!cloudSettings) return
        setReminderSettings(cloudSettings)
        setReminderDraft(cloudSettings)
        saveReminderSettings(cloudSettings)
      })
    }
  }

  const openDataPanel = () => {
    setShowEditor(false)
    setShowDataPanel(true)
  }

  const returnToSettings = () => {
    setShowFamilyPanel(false)
    setShowReminderPanel(false)
    setShowDataPanel(false)
    setShowDiagnosticsPanel(false)
    setShowSpeechVocabularyPanel(false)
    setEditorTab('settings')
    setShowEditor(true)
  }

  const loadActivityLogPage = async (page: number, cursor: string | null = null) => {
    if (!familyCloudReady || !family.id) return
    setActivityLogLoading(true)
    Taro.showLoading({ title: '正在读取日志' })
    try {
      const result = await fetchRecordActivitiesFromCloud(family.id, cursor)
      if (result.error) {
        setActivityLogError('操作日志读取失败，请检查网络后重试。')
        Taro.showToast({ title: '操作日志读取失败', icon: 'none' })
        return
      }
      setActivityLogError('')
      setRecordActivities(result.activities)
      setActivityLogPage(page)
      setActivityLogHasMore(result.hasMore)
      setActivityLogCursors(current => {
        const next = current.slice(0, page + 1)
        if (result.nextCursor) next[page + 1] = result.nextCursor
        return next
      })
    } finally {
      setActivityLogLoading(false)
      Taro.hideLoading()
    }
  }

  const resetAndLoadActivityLog = () => {
    setActivityLogPage(0)
    setActivityLogCursors([null])
    setActivityLogHasMore(false)
    setRecordActivities([])
    setActivityLogError('')
    void loadActivityLogPage(0, null)
  }

  const openSpeechVocabularyPanel = () => {
    setSpeechVocabularyDraft(speechVocabularyToText(speechVocabulary))
    setShowEditor(false)
    setShowSpeechVocabularyPanel(true)
  }

  const saveSpeechVocabularyDraft = () => {
    const next = speechVocabularyFromText(speechVocabularyDraft)
    saveSpeechVocabulary(next)
    setSpeechVocabulary(next)
    setShowSpeechVocabularyPanel(false)
    Taro.showToast({ title: '语音偏好已保存', icon: 'success' })
  }

  const openDiagnosticsPanel = () => {
    setSpeechDiagnostics(getSpeechDiagnostics())
    setDiagnosticsTab('speech')
    setShowEditor(false)
    setShowDiagnosticsPanel(true)
  }

  const changeDiagnosticsTab = (key: string) => {
    const nextTab = key === 'activity' ? 'activity' : 'speech'
    setDiagnosticsTab(nextTab)
    if (nextTab === 'speech') {
      setSpeechDiagnostics(getSpeechDiagnostics())
      return
    }
    resetAndLoadActivityLog()
  }

  const copySpeechDiagnostics = () => {
    Taro.setClipboardData({
      data: JSON.stringify(speechDiagnostics, null, 2),
      success: () => Taro.showToast({ title: '诊断日志已复制', icon: 'success' })
    })
  }

  const removeSpeechDiagnostics = () => {
    clearSpeechDiagnostics()
    setSpeechDiagnostics([])
    Taro.showToast({ title: '诊断日志已清空', icon: 'success' })
  }

  const changeSpeechConfirmationMode = (mode: SpeechConfirmationMode) => {
    const saved = saveSpeechConfirmationMode(mode)
    setSpeechConfirmationMode(saved)
  }

  // 微信限制：shareFileMessage 必须在用户 TAP 手势的同步调用栈内触发，
  // 不能在 await 之后调用（否则报 can only be invoked by user TAP gesture）。
  // 因此数据准备与写文件都改为同步，且在点击处理函数内同步调用 shareFileMessage。
  const buildDataPackage = (): BabyDataPackage => ({
    app: 'BabyRecord',
    version: 1,
    exportedAt: Date.now(),
    baby,
    family: ensureFamily(baby.name),
    reminderSettings,
    quickActionOrder,
    quickActionTypes,
    quickActionColumns,
    records
  })

  const shareGeneratedFile = (fileName: string, content: string) => {
    const filePath = `${Taro.env.USER_DATA_PATH}/${fileName}`
    Taro.getFileSystemManager().writeFileSync(filePath, content, 'utf8')
    Taro.shareFileMessage({ filePath, fileName })
  }

  // 微信限制：shareFileMessage 必须在用户 TAP 手势的同步调用栈内触发，
  // 且不能在 modal 弹窗层内调用（iOS 原生分享面板会被弹窗遮挡不弹出）。
  // 因此先同步关闭数据迁移弹窗，再在同一 TAP 同步栈内调起分享。
  const exportBackup = () => {
    setShowDataPanel(false)
    try {
      const data = JSON.stringify(buildDataPackage(), null, 2)
      const date = todayValue().replace(/-/g, '')
      shareGeneratedFile(`baby-record-backup-${date}.json`, data)
    } catch (error) {
      console.error('[exportBackup] failed:', error)
      Taro.showToast({ title: '导出失败，请稍后重试', icon: 'none', duration: 2000 })
    }
  }

  const buildDoctorSummary = () => {
    const data = buildDataPackage()
    const lines = [
      `${data.baby.name || '宝宝'}记录摘要`,
      `导出时间：${new Date(data.exportedAt).toLocaleString()}`,
      `出生：${data.baby.birthday || '未填写'} ${data.baby.birthTime || ''}`,
      `性别：${data.baby.gender || '未填写'}`,
      `出生体重：${data.baby.birthWeight || '未填写'}g`,
      `出生身长：${data.baby.birthLength || '未填写'}cm`,
      `孕周：${data.baby.gestationalWeeks || '未填写'}+${data.baby.gestationalDays || ''}`,
      `分娩方式：${data.baby.deliveryType || '未填写'}`,
      '',
      `记录总数：${data.records.length}`,
      ''
    ]

    data.records.forEach(record => {
      lines.push(`${record.date} ${record.time}｜${record.title}｜${record.detail}${record.note ? `｜备注：${record.note}` : ''}`)
    })
    return lines.join('\n')
  }

  const exportDoctorSummary = () => {
    setShowDataPanel(false)
    try {
      const summary = buildDoctorSummary()
      const date = todayValue().replace(/-/g, '')
      shareGeneratedFile(`baby-record-summary-${date}.pdf`, createChineseTextPdf(summary.split('\n')))
    } catch (error) {
      console.error('[exportDoctorSummary] failed:', error)
      Taro.showToast({ title: '导出失败，请稍后重试', icon: 'none', duration: 2000 })
    }
  }

  const applyImportedData = (content: string) => {
    const parsed = safeJsonParse(content) as Partial<BabyDataPackage> | null
    if (!parsed || parsed.app !== 'BabyRecord' || !Array.isArray(parsed.records)) {
      Taro.showToast({ title: '导入文件格式不正确', icon: 'none' })
      return
    }

    const nextBaby = normalizeImportedBaby(parsed.baby)
    const nextFamily = normalizeImportedFamily(parsed.family, nextBaby.name)
    const nextReminder = normalizeReminderSettings(parsed.reminderSettings)
    const nextQuickOrder = normalizeQuickActionOrder(parsed.quickActionOrder)
    const nextQuickColumns = normalizeQuickActionColumns(parsed.quickActionColumns)
    const nextQuickTypes = normalizeQuickActionTypes(parsed.quickActionTypes, nextQuickOrder)
    const nextRecords = normalizeImportedRecords(parsed.records)

    void Taro.showActionSheet({ itemList: ['合并到当前记录', '覆盖当前本机数据'] }).then(action => {
      const merge = action.tapIndex === 0
      const currentRecords = getRecords()
      const importedRecords = mergeRecords(currentRecords, nextRecords)
      Taro.showModal({
        title: merge ? '合并导入' : '覆盖导入',
        content: `宝宝：${nextBaby.name || '未填写'}\n记录：${nextRecords.length} 条（${importedRecordRange(nextRecords)}）\n${merge ? `合并后共 ${importedRecords.length} 条，保留当前宝宝资料和设置。` : '将替换当前本机资料、设置和记录；不会带入备份里的家庭身份。'}`,
        confirmText: merge ? '合并导入' : '确认覆盖',
        confirmColor: '#f75b9c',
        success: result => {
          if (!result.confirm) return
          const targetFamily = familyCloudReady && family.id ? family : (merge ? family : nextFamily)
          const targetHasCloudFamily = Boolean(familyCloudReady && family.id)
          const targetBaby = merge ? baby : nextBaby
          const targetReminder = merge ? reminderSettings : nextReminder
          const targetOrder = merge ? quickActionOrder : nextQuickOrder
          const targetTypes = merge ? quickActionTypes : nextQuickTypes
          const targetColumns = merge ? quickActionColumns : nextQuickColumns
          const currentKeys = new Set(currentRecords.map(recordMergeKey))
          const mergedRecords = merge
            ? [...currentRecords, ...nextRecords.filter(record => !currentKeys.has(recordMergeKey(record)))]
            : nextRecords
          const targetRecords = mergedRecords.map(record => currentKeys.has(recordMergeKey(record))
            ? record
            : {
                ...record,
                // Every imported record is explicitly rebound after the target family is confirmed.
                familyId: undefined,
                clientId: record.clientId || record.id
              })

          Taro.setStorageSync(babyStorageKey, targetBaby)
          Taro.setStorageSync(familyStorageKey, targetFamily)
          Taro.setStorageSync(reminderStorageKey, targetReminder)
          Taro.setStorageSync(quickActionOrderStorageKey, targetOrder)
          Taro.setStorageSync(quickActionTypesStorageKey, targetTypes)
          Taro.setStorageSync(quickActionColumnsStorageKey, targetColumns)
          Taro.setStorageSync(recordsStorageKey, targetRecords)
          setBaby(targetBaby)
          setDraft(targetBaby)
          saveFamily(targetFamily)
          setFamilyCloudReady(targetHasCloudFamily)
          setReminderSettings(targetReminder)
          setReminderDraft(targetReminder)
          quickActionOrderRef.current = targetOrder
          quickActionTypesRef.current = targetTypes
          quickActionColumnsRef.current = targetColumns
          setQuickActionOrder(targetOrder)
          setQuickActionTypes(targetTypes)
          setQuickActionColumns(targetColumns)
          setRecords(targetRecords)
          setRecordDisplayCount(5)
          setSelectedRecordType(null)
          setShowDataPanel(false)
          refreshPendingSyncCount(targetFamily.id)

          void (async () => {
            const cloudFamily = targetHasCloudFamily
              ? targetFamily
              : await ensureCloudFamily(targetFamily, targetBaby.name, isBabyInfoComplete(targetBaby) ? toFamilyBabyInfo(targetBaby) : undefined)
            if (!cloudFamily?.id) {
              Taro.showToast({ title: '已导入本机，云端待同步', icon: 'none' })
              return
            }
            saveFamily(cloudFamily)
            setFamilyCloudReady(true)
            await adoptUnassignedRecordsForFamily(cloudFamily.id)
            const syncedRecords = await fetchRecordsFromCloud(cloudFamily.id)
            setRecords(syncedRecords)
            const cloudError = getLastRecordCloudError()
            setRecordCloudError(cloudError)
            refreshPendingSyncCount(cloudFamily.id)
            Taro.showToast({ title: cloudError ? '已导入本机，云端待同步' : '导入并同步完成', icon: cloudError ? 'none' : 'success' })
          })()
        }
      })
    }).catch(() => {})
  }

  const importFromFile = async () => {
    try {
      const result = await Taro.chooseMessageFile({
        count: 1,
        type: 'file',
        extension: ['json']
      })
      const file = result.tempFiles[0]
      if (!file?.path) return
      const content = Taro.getFileSystemManager().readFileSync(file.path, 'utf8')
      applyImportedData(String(content))
    } catch {
      Taro.showToast({ title: '未选择导入文件', icon: 'none' })
    }
  }

  const importFromClipboard = async () => {
    try {
      const result = await Taro.getClipboardData()
      applyImportedData(result.data)
    } catch {
      Taro.showToast({ title: '读取剪贴板失败', icon: 'none' })
    }
  }

  const toggleReminderItem = (type: RecordType) => {
    setReminderDraft({
      ...reminderDraft,
      items: {
        ...reminderDraft.items,
        [type]: !reminderDraft.items[type]
      }
    })
  }

  const updateReminderItemTime = (type: RecordType, time: string) => {
    setReminderDraft({
      ...reminderDraft,
      time: type === 'feed' ? time : reminderDraft.time,
      times: {
        ...reminderDraft.times,
        [type]: time
      }
    })
  }

  const openReminderTimeManager = (type: OneTimeReminder['type']) => {
    if (!reminderDraft.enabled) {
      Taro.showToast({ title: '请先开启订阅消息提醒', icon: 'none' })
      return
    }
    setReminderManagerType(type)
  }

  const saveReminder = async () => {
    const activeTypes = reminderRecordTypes.filter(type => reminderDraft.items[type])
    if (reminderDraft.enabled && activeTypes.length === 0) {
      Taro.showToast({ title: '请选择提醒项目', icon: 'none' })
      return
    }

    let targetFamily: FamilyInfo | null = family
    if (reminderDraft.enabled) {
      targetFamily = familyCloudReady && family.id
        ? family
        : await ensureCloudFamily(ensureFamily(baby.name), baby.name, isBabyInfoComplete(baby) ? toFamilyBabyInfo(baby) : undefined)
      if (!targetFamily?.cloudReady || !targetFamily.id) {
        Taro.showModal({
          title: '云端提醒未就绪',
          content: '提醒设置尚未同步到云端，暂不能申请微信订阅。请检查网络和云开发部署后重试。',
          showCancel: false,
          confirmColor: '#f75b9c'
        })
        return
      }
    }

    const subscribeAccepted = reminderDraft.enabled
      ? await requestReminderSubscription(activeTypes)
      : false
    if (reminderDraft.enabled && !subscribeAccepted) return

    const next = reminderDraft.enabled
      ? grantReminderSubscriptions({
          ...reminderDraft,
          dailyEnabled: true,
          subscribeAccepted
        }, activeTypes)
      : normalizeReminderSettings({
          ...reminderDraft,
          dailyEnabled: false,
          subscribeAccepted: false,
          subscriptionTypes: {}
        })
    if (next.enabled) {
      const synced = await syncReminderSettingsToCloud(targetFamily.id, next)
      if (!synced) {
        Taro.showModal({
          title: '提醒未保存',
          content: '微信已收到本次授权，但提醒设置未同步到云端，因此不会发送消息。请检查网络和云函数部署后重新开启提醒。',
          showCancel: false,
          confirmColor: '#f75b9c'
        })
        return
      }
      saveFamily(targetFamily)
      setFamilyCloudReady(true)
    } else if (familyCloudReady && family.id) {
      const synced = await syncReminderSettingsToCloud(family.id, next)
      if (!synced) {
        Taro.showToast({ title: '关闭提醒同步失败', icon: 'none' })
        return
      }
    }
    setReminderSettings(next)
    setReminderDraft(next)
    saveReminderSettings(next)
    setShowReminderPanel(false)
    Taro.showToast({ title: next.enabled ? '已预约下一次提醒' : '提醒已关闭', icon: 'success' })
  }

  const saveOneTimeReminderSettings = async (next: ReminderSettings) => {
    if (!familyCloudReady || !family.id) {
      Taro.showModal({
        title: '云端提醒未就绪',
        content: '一次性提醒需要先同步到云端，暂时不能修改。请检查网络后重试。',
        showCancel: false,
        confirmColor: '#f75b9c'
      })
      return false
    }

    const synced = await syncReminderSettingsToCloud(family.id, next)
    if (!synced) {
      Taro.showToast({ title: '云端同步失败', icon: 'none' })
      return false
    }

    setReminderSettings(next)
    setReminderDraft(current => normalizeReminderSettings({
      ...current,
      items: next.items,
      subscriptionTypes: next.subscriptionTypes,
      subscribeAccepted: next.subscribeAccepted,
      oneTimeReminders: next.oneTimeReminders
    }))
    saveReminderSettings(next)
    return true
  }

  const startOneTimeReminderCreation = (type: OneTimeReminder['type']) => {
    setOneTimeReminderDraft({
      id: '',
      type,
      title: '',
      date: todayValue(),
      time: currentTimeValue()
    })
  }

  const saveOneTimeReminderEdit = async () => {
    if (!oneTimeReminderDraft) return

    const isNewReminder = !oneTimeReminderDraft.id
    const title = oneTimeReminderDraft.title.trim().slice(0, 20) || (oneTimeReminderDraft.type === 'feed' ? '下一次喂奶' : '按时用药')
    const scheduledAt = scheduledAtFromDraft(oneTimeReminderDraft)
    if (!Number.isFinite(scheduledAt) || scheduledAt <= Date.now()) {
      Taro.showToast({ title: '请设置未来的提醒时间', icon: 'none' })
      return
    }

    const needsSubscription = isNewReminder || !reminderSettings.subscriptionTypes?.[oneTimeReminderDraft.type]
    if (needsSubscription && !await requestReminderSubscription([oneTimeReminderDraft.type])) return

    const createdReminder: OneTimeReminder = {
      id: `manual-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      type: oneTimeReminderDraft.type,
      title,
      scheduledAt,
      createdAt: Date.now()
    }

    const base: ReminderSettings = {
      ...reminderSettings,
      enabled: isNewReminder ? true : reminderSettings.enabled,
      dailyEnabled: reminderSettings.dailyEnabled,
      items: isNewReminder ? { ...reminderSettings.items, [oneTimeReminderDraft.type]: true } : reminderSettings.items,
      oneTimeReminders: isNewReminder
        ? [...(reminderSettings.oneTimeReminders || []), createdReminder]
        : (reminderSettings.oneTimeReminders || []).map(item => item.id === oneTimeReminderDraft.id
            ? { ...item, title, scheduledAt, status: 'pending' as const, sentAt: undefined, failedAt: undefined, failureReason: undefined }
            : item)
    }
    const next = needsSubscription
      ? grantReminderSubscriptions(base, [oneTimeReminderDraft.type])
      : normalizeReminderSettings(base)
    if (!await saveOneTimeReminderSettings(next)) return
    setOneTimeReminderDraft(null)
    Taro.showToast({ title: isNewReminder ? '提醒已创建' : '提醒已更新', icon: 'success' })
  }

  const retryOneTimeReminder = async (reminder: OneTimeReminder) => {
    if (!await requestReminderSubscription([reminder.type])) return
    const retryAt = new Date(Date.now() + 5 * 60 * 1000)
    const next = grantReminderSubscriptions({
      ...reminderSettings,
      enabled: true,
      items: { ...reminderSettings.items, [reminder.type]: true },
      oneTimeReminders: (reminderSettings.oneTimeReminders || []).map(item => item.id === reminder.id
        ? { ...item, scheduledAt: retryAt.getTime(), status: 'pending', sentAt: undefined, failedAt: undefined, failureReason: undefined }
        : item)
    }, [reminder.type])
    if (!await saveOneTimeReminderSettings(next)) return
    Taro.showToast({ title: '已安排 5 分钟后重试', icon: 'success' })
  }

  const removeOneTimeReminder = async () => {
    if (!oneTimeReminderDraft) return

    const confirmed = await Taro.showModal({
      title: '删除提醒',
      content: `不再提醒“${oneTimeReminderDraft.title || (oneTimeReminderDraft.type === 'feed' ? '下一次喂奶' : '按时用药')}”。`,
      confirmText: '删除',
      confirmColor: '#e75b68'
    })
    if (!confirmed.confirm) return

    const next = normalizeReminderSettings({
      ...reminderSettings,
      oneTimeReminders: (reminderSettings.oneTimeReminders || []).filter(item => item.id !== oneTimeReminderDraft.id)
    })
    if (!await saveOneTimeReminderSettings(next)) return
    setOneTimeReminderDraft(null)
    Taro.showToast({ title: '提醒已删除', icon: 'success' })
  }

  const copyFamilyCode = () => {
    const code = family.familyCode || family.id
    Taro.setClipboardData({
      data: code,
      success: () => Taro.showToast({ title: '家庭号已复制', icon: 'success' })
    })
  }

  const handleVoiceReminder = async (type: 'feed' | 'medicine', reminderAt: string, title: string) => {
    const scheduledAt = Number(reminderAt)
    if (!Number.isFinite(scheduledAt) || scheduledAt <= Date.now()) {
      Taro.showToast({ title: '提醒时间无效', icon: 'none' })
      return
    }

    try {
      // 预约订阅消息授权（WeChat 原生系统弹窗，用于推送；不阻塞提醒创建）
      await requestReminderSubscription([type]).catch(() => {})

      const synced = await scheduleOneTimeReminder({ type, scheduledAt, title })
      if (synced) {
        const next = getReminderSettings()
        setReminderSettings(next)
        setReminderDraft(next)
      }
      Taro.showToast({
        title: synced ? '提醒已创建' : '云端同步失败',
        icon: synced ? 'success' : 'none'
      })
    } catch {
      Taro.showToast({ title: '提醒创建失败', icon: 'none' })
    }
  }

  const executeVoiceCommand = async (
    parsed: ParsedSpeech,
    context: { requestId?: string, provider?: string, rawText?: string } = {}
  ) => {
    if ((parsed.type === 'feed' || parsed.type === 'medicine') && parsed.params.reminderAt) {
      recordParsedSpeechDiagnostic('confirmed', parsed, context)
      await handleVoiceReminder(parsed.type, parsed.params.reminderAt, parsed.params.reminderTitle || (parsed.type === 'feed' ? '下一次喂奶' : '按时用药'))
      return
    }

    const tracedParsed: ParsedSpeech = context.requestId
      ? { ...parsed, params: { ...parsed.params, voiceRequestId: context.requestId } }
      : parsed
    const route = buildRouteFromSpeech(tracedParsed)
    recordParsedSpeechDiagnostic('confirmed', parsed, { ...context, route })
    await Taro.navigateTo({ url: route })
  }

  const updateVoiceReviewText = (text: string) => {
    setVoiceReview(current => current
      ? {
          ...current,
          text,
          parsed: parseSpeechCommand(text, speechVocabulary)
        }
      : null)
  }

  const updateVoiceReviewParam = (key: string, value: string) => {
    setVoiceReview(current => current?.parsed
      ? {
          ...current,
          parsed: {
            ...current.parsed,
            params: { ...current.parsed.params, [key]: value }
          }
        }
      : current)
  }

  const confirmVoiceReview = async () => {
    if (!voiceReview) return
    let parsed = voiceReview.parsed
    const correctionFrom = voiceReview.correctionFrom.trim()
    const correctionTo = voiceReview.correctionTo.trim()

    if (correctionFrom && correctionTo && correctionFrom !== correctionTo) {
      saveSpeechVocabulary([...speechVocabulary, { from: correctionFrom, to: correctionTo }])
      const nextVocabulary = getSpeechVocabulary()
      setSpeechVocabulary(nextVocabulary)
      parsed = parseSpeechCommand(voiceReview.text, nextVocabulary)
    }

    if (!parsed) {
      Taro.showToast({ title: '请修改语音内容后再试', icon: 'none' })
      return
    }

    recordParsedSpeechDiagnostic('reviewed', parsed, {
      requestId: voiceReview.requestId,
      provider: voiceReview.provider,
      rawText: voiceReview.text
    })
    setVoiceReview(null)
    await executeVoiceCommand(parsed, {
      requestId: voiceReview.requestId,
      provider: voiceReview.provider,
      rawText: voiceReview.text
    })
  }

  const handleVoiceComplete = async (result: SpeechResult) => {
    if (result.cancelled) {
      Taro.showToast({ title: result.error || '录音已取消', icon: 'none' })
      return
    }
    if (!result.success || !result.result) {
      const error = result.errors?.map(item => item.error).join('；') || result.error || '识别失败'
      Taro.showModal({
        title: '语音识别失败',
        content: error,
        showCancel: false,
        confirmColor: '#f75b9c'
      })
      return
    }

    const parsed = parseSpeechCommand(result.result, speechVocabulary)
    if (parsed) {
      recordParsedSpeechDiagnostic('recognized', parsed, {
        requestId: result.requestId,
        provider: result.provider,
        rawText: result.result
      })
    } else {
      recordSpeechDiagnostic({
        stage: 'parse-failed',
        requestId: result.requestId,
        provider: result.provider,
        rawText: result.result
      })
    }

    if (!shouldShowSpeechReview(speechConfirmationMode, Boolean(parsed)) && parsed) {
      void executeVoiceCommand(parsed, {
        requestId: result.requestId,
        provider: result.provider,
        rawText: result.result
      })
      return
    }

    setVoiceReview({
      text: result.result,
      parsed,
      requestId: result.requestId,
      provider: result.provider,
      correctionFrom: '',
      correctionTo: ''
    })
  }

  const scanToJoinFamily = () => {
    Taro.scanCode({
      onlyFromCamera: false,
      scanType: ['qrCode'],
      success: async (res) => {
        const result = res.result || ''
        const token = decodeQueryValue(result.match(/(?:^|[?&])inviteToken=([^&\s]+)/)?.[1])
        const inviteFamilyId = decodeQueryValue(result.match(/(?:^|[?&])inviteFamilyId=([^&\s]+)/)?.[1])
        const invitedBabyName = decodeQueryValue(result.match(/(?:^|[?&])babyName=([^&\s]+)/)?.[1])
        if (!token || !inviteFamilyId) {
          Taro.showToast({ title: '请扫描创建者分享的邀请二维码', icon: 'none' })
          return
        }
        const role = familyRoles[joinRoleIndex] || '其他家人'
        const hadCloudFamily = familyCloudReady && Boolean(family.id)
        familySyncVersionRef.current += 1
        setFamilyCloudReady(false)
        Taro.showLoading({ title: '正在加入…' })
        try {
          const joined = await joinFamilyByInvite(token, inviteFamilyId, role, invitedBabyName)
          if (joined) {
            applyJoinedFamily(joined, invitedBabyName, role)
            Taro.showToast({ title: '已加入家庭记录', icon: 'success' })
          } else {
            throw new Error('邀请已失效')
          }
        } catch (error) {
          setFamilyCloudReady(hadCloudFamily)
          Taro.showModal({
            title: '加入失败',
            content: familyJoinErrorMessage(error, '邀请已失效，请让创建者重新分享新的邀请二维码。'),
            showCancel: false,
            confirmColor: '#f75b9c'
          })
        } finally {
          Taro.hideLoading()
        }
      },
      fail: () => {}
    })
  }

  const refreshFamilyMembers = async () => {
    const cloudFamily = await ensureCloudFamily(family, baby.name)
    if (cloudFamily) {
      saveFamily(cloudFamily)
      setFamilyCloudReady(true)
      Taro.showToast({ title: '已刷新', icon: 'success' })
    } else {
      Taro.showToast({ title: '云端家庭未就绪', icon: 'none' })
    }
  }

  const removeFamilyMember = (member: FamilyInfo['members'][number]) => {
    const displayName = displayFamilyMemberName(member)
    Taro.showModal({
      title: '移出家庭成员',
      content: `确定将${displayName}移出家庭吗？对方下次打开小程序时会收到提示，并清除本地家庭数据。`,
      confirmText: '移出',
      confirmColor: '#e75b68',
      success: result => {
        if (!result.confirm) return
        void removeCloudFamilyMember(family.id, member.id)
          .then(nextFamily => {
            if (!nextFamily) return
            saveFamily(nextFamily)
            Taro.showToast({ title: '已移出', icon: 'success' })
          })
          .catch(error => {
            const err = error as Error
            Taro.showToast({ title: err.message || '移出失败', icon: 'none' })
          })
      }
    })
  }

  const transferFamilyOwnership = (member: FamilyInfo['members'][number]) => {
    const displayName = displayFamilyMemberName(member)
    Taro.showModal({
      title: '转让创建者身份',
      content: `确定将创建者身份转让给${displayName}吗？转让后你将不能再管理宝宝资料、成员和用药计划。`,
      confirmText: '转让',
      confirmColor: '#f75b9c',
      success: result => {
        if (!result.confirm) return
        void transferCloudFamilyOwnership(family.id, member.id)
          .then(nextFamily => {
            if (!nextFamily) throw new Error('转让未完成')
            saveFamily(nextFamily)
            Taro.showToast({ title: '已转让创建者身份', icon: 'success' })
          })
          .catch(error => {
            const err = error as Error
            Taro.showToast({ title: err.message || '转让失败', icon: 'none' })
          })
      }
    })
  }

  const leaveCurrentFamily = () => {
    if (isFamilyOwner) {
      Taro.showToast({ title: '请先转让创建者身份', icon: 'none' })
      return
    }
    Taro.showModal({
      title: '退出当前家庭',
      content: '退出后，本机的家庭、宝宝资料、记录、照护计划和提醒会一并清除。',
      confirmText: '退出',
      confirmColor: '#e75b68',
      success: result => {
        if (!result.confirm) return
        void leaveCloudFamily(family.id)
          .then(left => {
            if (!left) throw new Error('退出未完成')
            clearFamilyData('已退出家庭', '你已退出当前家庭。本机的家庭、宝宝资料、记录、照护计划和提醒已清除。')
          })
          .catch(error => {
            const err = error as Error
            Taro.showToast({ title: err.message || '退出失败', icon: 'none' })
          })
      }
    })
  }

  const copyInvitePath = async () => {
    if (!family.members.some(member => member.isSelf && member.isOwner)) {
      Taro.showToast({ title: '只有家庭创建者可以分享邀请', icon: 'none' })
      return
    }
    const targetFamily = familyCloudReady ? family : ensureFamily(baby.name)
    const token = inviteToken || await refreshInviteToken(targetFamily)
    if (!token) return
    Taro.setClipboardData({
      data: buildInvitePath(targetFamily, token),
      success: () => Taro.showToast({ title: '邀请路径已复制', icon: 'success' })
    })
  }

  const toggleRecordFilter = (type: RecordType) => {
    setSelectedRecordType(selectedRecordType === type ? null : type)
    setRecordDisplayCount(5)
  }

  const persistQuickActionConfig = (nextOrder: RecordType[], nextTypes = quickActionTypesRef.current, nextColumns = quickActionColumnsRef.current) => {
    quickActionOrderRef.current = nextOrder
    quickActionTypesRef.current = nextTypes
    quickActionColumnsRef.current = nextColumns
    setQuickActionOrder(nextOrder)
    setQuickActionTypes(nextTypes)
    setQuickActionColumns(nextColumns)
    Taro.setStorageSync(quickActionOrderStorageKey, nextOrder)
    Taro.setStorageSync(quickActionTypesStorageKey, nextTypes)
    Taro.setStorageSync(quickActionColumnsStorageKey, nextColumns)
    if (quickActionCloudSyncTimerRef.current) clearTimeout(quickActionCloudSyncTimerRef.current)
    quickActionCloudSyncTimerRef.current = setTimeout(() => {
      void syncQuickActionConfigToCloud(nextOrder, nextTypes, nextColumns)
    }, 1500)
  }

  const toggleQuickActionType = (type: RecordType) => {
    const selected = quickActionTypesRef.current
    if (selected.includes(type)) {
      if (selected.length === 1) {
        Taro.showToast({ title: '请至少保留一个快捷记录', icon: 'none' })
        return
      }
      const nextTypes = selected.filter(item => item !== type)
      if (selectedRecordType === type) setSelectedRecordType(null)
      if (nextTypes.length <= quickActionColumnsRef.current) setStatsExpanded(false)
      persistQuickActionConfig(quickActionOrderRef.current, nextTypes)
      return
    }
    const nextTypes = [...selected, type]
    const nextOrder = [...nextTypes, ...quickActionOrderRef.current.filter(item => !nextTypes.includes(item))]
    persistQuickActionConfig(nextOrder, nextTypes)
  }

  const changeQuickActionColumns = (columns: 3 | 4) => {
    if (quickActionTypesRef.current.length <= columns) setStatsExpanded(false)
    persistQuickActionConfig(quickActionOrderRef.current, quickActionTypesRef.current, columns)
  }

  const getTouchPoint = (event: unknown) => {
    return ((event as { changedTouches?: Array<{ clientX: number; clientY: number }> }).changedTouches || [])[0]
  }

  const measureQuickGrid = () => {
    Taro.createSelectorQuery()
      .select('.quick-grid')
      .boundingClientRect(rect => {
        const box = rect as QuickGridRect | null
        if (box?.width && box?.height) quickGridRectRef.current = box
      })
      .exec()
  }

  const startQuickDrag = (type: RecordType) => {
    if (!quickExpanded) return

    quickDraggingRef.current = true
    suppressNextQuickClickRef.current = true
    setDraggingQuickType(type)
    measureQuickGrid()
    Taro.vibrateShort({ type: 'light' })
  }

  const finishQuickDrag = () => {
    if (!quickDraggingRef.current) return

    quickDraggingRef.current = false
    quickGridRectRef.current = null
    setDraggingQuickType(null)
  }

  const dragQuickAction = (event: unknown) => {
    if (!quickExpanded || !draggingQuickType || !quickDraggingRef.current) return

    const point = getTouchPoint(event)
    const box = quickGridRectRef.current
    if (!point || !box) return

    const columns = quickActionColumnsRef.current
    const column = Math.max(0, Math.min(columns - 1, Math.floor(((point.clientX - box.left) / box.width) * columns)))
    const currentOrder = quickActionOrderRef.current.filter(type => quickActionTypesRef.current.includes(type))
    const rowCount = Math.max(1, Math.ceil(currentOrder.length / columns))
    const row = Math.max(0, Math.min(rowCount - 1, Math.floor(((point.clientY - box.top) / box.height) * rowCount)))
    const targetType = currentOrder[Math.min(currentOrder.length - 1, row * columns + column)]
    if (!targetType || targetType === draggingQuickType) return

    const nextSelectedOrder = moveQuickAction(currentOrder, draggingQuickType, targetType)
    const nextOrder = [...nextSelectedOrder, ...quickActionOrderRef.current.filter(type => !quickActionTypesRef.current.includes(type))]
    persistQuickActionConfig(nextOrder)
  }

  const openQuickAction = (item: QuickAction) => {
    if (suppressNextQuickClickRef.current) {
      suppressNextQuickClickRef.current = false
      return
    }
    openPage(item.path)
  }

  const openRecordDetail = (record: BabyRecord) => {
    openPage(routeForRecordEdit(record))
  }

  const lastByType = (type: RecordType) => records.find(record => record.type === type)
  const actions = quickActionOrder
    .filter(type => quickActionTypes.includes(type))
    .map(type => actionTemplates.find(item => item.recordType === type))
    .filter((item): item is QuickAction => Boolean(item))
    .map(item => ({
      ...item,
      desc: relativeRecordLabel(lastByType(item.recordType))
    }))
  const quickActionRows = Math.max(1, Math.ceil(actions.length / quickActionColumns))
  const rangedRecords = recordsByRange(records, statRange)
  const feedCount = rangedRecords.filter(record => record.type === 'feed').length
  const diaperCount = rangedRecords.filter(record => record.type === 'diaper').length
  const sleepCount = rangedRecords.filter(record => record.type === 'sleep').length
  const pumpCount = rangedRecords.filter(record => record.type === 'pump').length
  const foodCount = rangedRecords.filter(record => record.type === 'food').length
  const temperatureCount = rangedRecords.filter(record => record.type === 'temperature').length
  const medicineCount = rangedRecords.filter(record => record.type === 'medicine').length
  const vaccineCount = rangedRecords.filter(record => record.type === 'vaccine').length
  const illnessCount = rangedRecords.filter(record => record.type === 'illness').length
  const growthCount = rangedRecords.filter(record => record.type === 'growth').length
  const rangeFeedRecords = rangedRecords.filter(record => record.type === 'feed')
  const rangeDiaperRecords = rangedRecords.filter(record => record.type === 'diaper')
  const rangePumpRecords = rangedRecords.filter(record => record.type === 'pump')
  const rangeFoodRecords = rangedRecords.filter(record => record.type === 'food')
  const rangeSleepRecords = rangedRecords.filter(record => record.type === 'sleep')
  const rangeTemperatureRecords = rangedRecords.filter(record => record.type === 'temperature')
  const rangeMedicineRecords = rangedRecords.filter(record => record.type === 'medicine')
  const rangeVaccineRecords = rangedRecords.filter(record => record.type === 'vaccine')
  const rangeIllnessRecords = rangedRecords.filter(record => record.type === 'illness')
  const rangeGrowthRecords = rangedRecords.filter(record => record.type === 'growth')
  const latestTemperature = rangeTemperatureRecords[0]?.detail.match(/\d+(?:\.\d+)?°C/)?.[0] || '--'
  const diaperSummary = diaperBreakdown(rangeDiaperRecords)
  const visibleRecords = selectedRecordType
    ? rangedRecords.filter(record => record.type === selectedRecordType)
    : rangedRecords
  const displayedRecords = visibleRecords.slice(0, recordDisplayCount)
  const displayedRecordGroups = displayedRecords.reduce<Array<{ date: string; records: BabyRecord[] }>>((groups, record) => {
    const lastGroup = groups[groups.length - 1]
    if (lastGroup?.date === record.date) {
      lastGroup.records.push(record)
    } else {
      groups.push({ date: record.date, records: [record] })
    }
    return groups
  }, [])
  const hasMoreRecords = visibleRecords.length > displayedRecords.length
  const selectedRecordLabel = selectedRecordType ? recordTypeLabels[selectedRecordType] : ''
  const rangeLabel = statRanges.find(item => item.key === statRange)?.label || '今日'
  const emptyRangeLabel = statRange === 'all' ? '' : rangeLabel
  const recordListTitle = selectedRecordType ? `${rangeLabel}${selectedRecordLabel}记录` : `${rangeLabel}记录`
  const babyDisplayName = baby.name || '宝宝信息未填写'

  const statCardMap: Record<RecordType, { title: string; count: number; extra: string; numClass: string }> = {
    feed: { title: '喂奶统计', count: feedCount, extra: `${sumMl(rangeFeedRecords)}mL`, numClass: 'stat-num--feed' },
    diaper: { title: '尿布统计', count: diaperCount, extra: `小${diaperSummary.pee}次·大${diaperSummary.stool}次·混${diaperSummary.mixed}次`, numClass: 'stat-num--diaper' },
    sleep: { title: '睡眠统计', count: sleepCount, extra: formatMinutes(sumSleepMinutes(rangeSleepRecords)), numClass: 'stat-num--sleep' },
    pump: { title: '吸奶统计', count: pumpCount, extra: `${sumMl(rangePumpRecords)}mL`, numClass: 'stat-num--pump' },
    food: { title: '辅食统计', count: foodCount, extra: `${sumFoodGram(rangeFoodRecords)}g`, numClass: 'stat-num--food' },
    temperature: { title: '体温统计', count: temperatureCount, extra: latestTemperature, numClass: 'stat-num--temperature' },
    medicine: { title: '吃药统计', count: medicineCount, extra: rangeMedicineRecords[0]?.detail || '暂无记录', numClass: 'stat-num--pump' },
    vaccine: { title: '疫苗统计', count: vaccineCount, extra: rangeVaccineRecords[0]?.detail || '暂无记录', numClass: 'stat-num--feed' },
    illness: { title: '生病统计', count: illnessCount, extra: rangeIllnessRecords[0]?.detail || '暂无记录', numClass: 'stat-num--temperature' },
    growth: { title: '成长统计', count: growthCount, extra: rangeGrowthRecords[0]?.detail || '暂无记录', numClass: 'stat-num--feed' }
  }
  const selectedStatTypes = quickActionOrder.filter(type => quickActionTypes.includes(type))
  const primaryStatTypes = selectedStatTypes.slice(0, quickActionColumns)
  const extraStatTypes = selectedStatTypes.slice(quickActionColumns)

  const topBarHeight = statusBarHeight + navBarHeight
  const managedOneTimeReminders = (reminderSettings.oneTimeReminders || [])
    .filter(item => item.scheduledAt > Date.now() - 7 * 24 * 60 * 60 * 1000)
    .sort((first, second) => first.scheduledAt - second.scheduledAt)
  const activityItems = recordActivities
  const isFamilyOwner = family.members.some(member => member.isSelf && member.isOwner)
  const familyPanelTabs = familyCloudReady || (isFamilyOwner && isBabyInfoComplete(baby))
    ? [{ label: '当前家庭', id: 0 }, { label: '扫一扫加入', id: 1 }]
    : [{ label: '扫一扫加入', id: 1 }]

  return (
    <View className='home-page'>
      <FamilyBabySwitcher
        displayName={babyDisplayName}
        ageText={calcAge(baby.birthday, baby.birthTime)}
        statusBarHeight={statusBarHeight}
        navBarHeight={navBarHeight}
        onOpenBabyEditor={openBabyEditor}
      />

      <View className='home-main' style={{ paddingTop: `${topBarHeight}px` }}>
        <StatRangeTabs
          value={statRange}
          items={statRanges}
          onChange={(key) => { setStatRange(key); setRecordDisplayCount(5) }}
        />

        <HomeCardGrid
          statCardMap={statCardMap}
          primaryStatTypes={primaryStatTypes}
          extraStatTypes={extraStatTypes}
          selectedRecordType={selectedRecordType}
          statsExpanded={statsExpanded}
          quickActionColumns={quickActionColumns}
          pendingSyncCount={pendingSyncCount}
          syncingRecords={syncingRecords}
          recordCloudError={recordCloudError}
          familyCloudReady={familyCloudReady}
          onToggleStatCard={toggleRecordFilter}
          onToggleExpand={() => setStatsExpanded(!statsExpanded)}
          onOpenReport={() => openPage('/pages/report/index')}
          onRetrySync={() => void retryRecordSync()}
        />

        <RecordTimeline
          recordListTitle={recordListTitle}
          recordDisplayMode={recordDisplayMode}
          onChangeDisplayMode={changeRecordDisplayMode}
          groups={displayedRecordGroups}
          visibleRecords={visibleRecords}
          displayedRecords={displayedRecords}
          hasMoreRecords={hasMoreRecords}
          familyCloudReady={familyCloudReady}
          selectedRecordType={selectedRecordType}
          emptyRangeLabel={emptyRangeLabel}
          selectedRecordLabel={selectedRecordLabel}
          rangeLabel={rangeLabel}
          highlightRecordId={highlightRecordId}
          compactSummary={compactRecordSummary}
          onOpenRecord={openRecordDetail}
          onLoadMore={() => setRecordDisplayCount(current => current + 20)}
        />
      </View>

      <QuickRecordPanel
        quickExpanded={quickExpanded}
        quickConfigOpen={quickConfigOpen}
        quickActionColumns={quickActionColumns}
        quickActionRows={quickActionRows}
        voiceState={voiceState}
        voiceHint={voiceHint}
        voiceHintKey={voiceHintKey}
        draggingQuickType={draggingQuickType}
        touchStartY={touchStartY}
        actions={actions}
        quickActionOrder={quickActionOrder}
        quickActionTypes={quickActionTypes}
        recordTypeLabels={recordTypeLabels}
        fabGestureRef={fabGestureRef}
        quickDraggingRef={quickDraggingRef}
        onCollapse={collapseQuickPanel}
        onSetExpanded={setQuickExpanded}
        onSetConfigOpen={setQuickConfigOpen}
        onSetTouchStartY={setTouchStartY}
        onFinishDrag={finishQuickDrag}
        onVoiceComplete={handleVoiceComplete}
        onSetVoiceState={setVoiceState}
        onStartDrag={startQuickDrag}
        onDrag={dragQuickAction}
        onOpenAction={openQuickAction}
        onToggleType={toggleQuickActionType}
        onChangeColumns={changeQuickActionColumns}
      />

      {showDataPanel && (
        <DataMigrationPanel
          recordCount={records.length}
          babyName={baby.name || '宝宝'}
          onExportBackup={exportBackup}
          onExportDoctorSummary={exportDoctorSummary}
          onImportFromFile={importFromFile}
          onImportFromClipboard={importFromClipboard}
          onBackToSettings={returnToSettings}
          onClose={() => setShowDataPanel(false)}
          onStopTouchMove={stopModalTouchMove}
        />
      )}

      {showDiagnosticsPanel && (
        <DiagnosticsPanel
          diagnosticsTab={diagnosticsTab}
          onDiagnosticsTabChange={changeDiagnosticsTab}
          speechDiagnostics={speechDiagnostics}
          recordTypeLabels={recordTypeLabels}
          onCopySpeechDiagnostics={copySpeechDiagnostics}
          onRemoveSpeechDiagnostics={removeSpeechDiagnostics}
          familyCloudReady={familyCloudReady}
          activityLogLoading={activityLogLoading}
          activityLogError={activityLogError}
          activityItems={activityItems}
          activityLogPage={activityLogPage}
          activityLogCursors={activityLogCursors}
          activityLogHasMore={activityLogHasMore}
          loadActivityLogPage={loadActivityLogPage}
          returnToSettings={returnToSettings}
          onClose={() => setShowDiagnosticsPanel(false)}
          onStopTouchMove={stopModalTouchMove}
        />
      )}
	
      {showReminderPanel && (
        <ReminderPanel
          reminderDraft={reminderDraft}
          onReminderDraftChange={setReminderDraft}
          reminderManagerType={reminderManagerType}
          onCloseManager={() => setReminderManagerType(null)}
          oneTimeReminderDraft={oneTimeReminderDraft}
          onOneTimeReminderDraftChange={setOneTimeReminderDraft}
          managedOneTimeReminders={managedOneTimeReminders}
          recordTypeLabels={recordTypeLabels}
          reminderRecordTypes={reminderRecordTypes}
          buildOneTimeReminderDraft={oneTimeReminderDraftFrom}
          onToggleItem={toggleReminderItem}
          onOpenTimeManager={openReminderTimeManager}
          onReturnToSettings={returnToSettings}
          onClose={() => setShowReminderPanel(false)}
          onSave={saveReminder}
          onUpdateTime={updateReminderItemTime}
          onRetry={retryOneTimeReminder}
          onAddOneTime={startOneTimeReminderCreation}
          onRemoveOneTime={removeOneTimeReminder}
          onSaveOneTime={saveOneTimeReminderEdit}
          onStopTouchMove={stopModalTouchMove}
        />
      )}

      {showFamilyPanel && (
        <FamilyPanel
          family={family}
          babyName={baby.name}
          familyCloudReady={familyCloudReady}
          isFamilyOwner={isFamilyOwner}
          familyTab={familyTab}
          onFamilyTabChange={setFamilyTab}
          showFamilyCode={showFamilyCode}
          onToggleFamilyCode={setShowFamilyCode}
          inviteToken={inviteToken}
          joinRoleIndex={joinRoleIndex}
          onJoinRoleIndexChange={setJoinRoleIndex}
          familyPanelTabs={familyPanelTabs}
          familyRoles={familyRoles}
          displayMemberName={displayFamilyMemberName}
          onCopyInvitePath={copyInvitePath}
          onRefreshMembers={refreshFamilyMembers}
          onCopyFamilyCode={copyFamilyCode}
          onReturnToSettings={returnToSettings}
          onClose={() => setShowFamilyPanel(false)}
          onLeaveFamily={leaveCurrentFamily}
          onScanJoin={scanToJoinFamily}
          onTransferOwnership={transferFamilyOwnership}
          onRemoveMember={removeFamilyMember}
          onStopTouchMove={stopModalTouchMove}
        />
      )}

      {showSpeechVocabularyPanel && (
        <SpeechVocabularyPanel
          speechConfirmationMode={speechConfirmationMode}
          onChangeSpeechConfirmationMode={changeSpeechConfirmationMode}
          speechVocabularyDraft={speechVocabularyDraft}
          onSpeechVocabularyDraftChange={setSpeechVocabularyDraft}
          returnToSettings={returnToSettings}
          onClose={() => setShowSpeechVocabularyPanel(false)}
          onSave={saveSpeechVocabularyDraft}
          onStopTouchMove={stopModalTouchMove}
        />
      )}

      {voiceReview && (
        <VoiceReviewPanel
          voiceReview={voiceReview}
          onVoiceReviewChange={setVoiceReview}
          recordTypeLabels={recordTypeLabels}
          voiceFeedKinds={voiceFeedKinds}
          voiceFeedKindLabels={voiceFeedKindLabels}
          todayValue={todayValue}
          speechConfirmationMode={speechConfirmationMode}
          onUpdateVoiceReviewText={updateVoiceReviewText}
          onUpdateVoiceReviewParam={updateVoiceReviewParam}
          onChangeSpeechConfirmationMode={changeSpeechConfirmationMode}
          onConfirmVoiceReview={confirmVoiceReview}
          onClose={() => setVoiceReview(null)}
          onStopTouchMove={stopModalTouchMove}
        />
      )}

      {showEditor && (
        <BabyEditor
          draft={draft}
          onDraftChange={setDraft}
          editorTab={editorTab}
          onEditorTabChange={setEditorTab}
          useCustomCaregiverRole={useCustomCaregiverRole}
          onUseCustomCaregiverRoleChange={setUseCustomCaregiverRole}
          genders={genders}
          gestationalWeekOptions={gestationalWeekOptions}
          gestationalDayOptions={gestationalDayOptions}
          deliveryTypes={deliveryTypes}
          caregiverRoles={caregiverRoles}
          todayValue={todayValue}
          onClose={() => setShowEditor(false)}
          onSave={saveBaby}
          onClearCache={clearCache}
          onOpenFamilyPanel={openFamilyPanel}
          onOpenReminderPanel={openReminderPanel}
          onOpenSpeechVocabularyPanel={openSpeechVocabularyPanel}
          onOpenDataPanel={openDataPanel}
          onOpenDiagnosticsPanel={openDiagnosticsPanel}
          onStopTouchMove={stopModalTouchMove}
        />
      )}
    </View>
  )
}


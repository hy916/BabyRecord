import { useEffect, useRef, useState } from 'react'
import { Picker, Text, View } from '@tarojs/components'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import { Card, DateTimeRow, NoteCard, PageShell, SelectRow, Tabs } from '../../components/ui'
import { backAfterMutation, confirmDeleteRecord, getEditRecord, parseEditId } from '../../utils/record-edit'
import { enableFeedingReminderSubscription, getReminderSettings, saveFeedingReminderSettings } from '../../utils/reminder'
import { DateTimeValue, saveRecord, updateRecord } from '../../utils/records'
import { useAppShare } from '../../utils/app-share'
import { clearBreastTimerSession, controlBreastTimer, getBreastTimerSession, saveBreastTimerSession, type BreastTimerAction, type BreastTimerSide } from '../../utils/feeding-timer'
import { dateTimeFromVoiceParams, decodeVoiceParams } from '../../utils/voice-date-time'
import { useVoicePageDiagnostics } from '../../utils/speech-diagnostics'
import { isFeedKind, resolveFeedInitialKind } from '../../utils/voice-routing'
import './index.scss'

const tabs = [
  { key: 'formula', label: '奶粉喂养' },
  { key: 'breast', label: '母乳亲喂' },
  { key: 'bottle', label: '母乳瓶喂' }
]

const lastFeedKindStorageKey = 'baby-last-feed-kind'

function normalizeFeedKind (value: unknown): string {
  return tabs.some(item => item.key === value) ? String(value) : 'formula'
}

const milkOptions = Array.from({ length: 60 }, (_, index) => String((index + 1) * 5))
const durationOptions = Array.from({ length: 121 }, (_, index) => String(index))

function formatDuration (seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const remainSeconds = seconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainSeconds).padStart(2, '0')}`
}

function durationDetail (leftSeconds: number, rightSeconds: number) {
  const totalSeconds = leftSeconds + rightSeconds
  const totalMinutes = Math.floor(totalSeconds / 60)
  const remainSeconds = totalSeconds % 60
  const totalLabel = totalMinutes > 0 || remainSeconds > 0
    ? `${totalMinutes}分${remainSeconds > 0 ? `${remainSeconds}秒` : ''}`
    : '0分'
  const sideLabel = (seconds: number) => {
    const minutes = Math.floor(seconds / 60)
    const sideRemainSeconds = seconds % 60
    return `${minutes}分钟${sideRemainSeconds > 0 ? `${sideRemainSeconds}秒` : ''}`
  }
  return `总时长${totalLabel} · 左${sideLabel(leftSeconds)} · 右${sideLabel(rightSeconds)}`
}

function feedKindFromRecord (record?: { title: string; meta?: Record<string, string | number | boolean | undefined> }) {
  const kind = String(record?.meta?.feedKind || '')
  if (tabs.some(item => item.key === kind)) return kind
  if (record?.title.includes('母乳亲喂')) return 'breast'
  if (record?.title.includes('母乳瓶喂')) return 'bottle'
  return 'formula'
}

function durationSecondsFromDetail (detail: string, side: '左' | '右') {
  const clockMatch = detail.match(new RegExp(`${side}(\\d{2}):(\\d{2})`))
  if (clockMatch) return Number(clockMatch[1]) * 60 + Number(clockMatch[2])
  const readableMatch = detail.match(new RegExp(`${side}(\\d+)分钟(?:(\\d+)秒)?`))
  return readableMatch ? Number(readableMatch[1]) * 60 + Number(readableMatch[2] || 0) : 0
}

export default function FeedPage () {
  useAppShare()
  const router = useRouter()
  const editId = parseEditId(router.params.editId)
  const editingRecord = getEditRecord(editId, 'feed')
  const editFeedKind = feedKindFromRecord(editingRecord)
  const voiceParams = !editingRecord ? decodeVoiceParams(router.params) : {}
  const requestedTimerAction = ['start', 'pause', 'switch', 'resume', 'finish', 'reset'].includes(String(voiceParams.breastAction))
    ? String(voiceParams.breastAction) as BreastTimerAction
    : undefined
  const requestedTimerSide = voiceParams.startSide === 'left' || voiceParams.startSide === 'right'
    ? voiceParams.startSide as BreastTimerSide
    : undefined
  const voiceDateTime = editingRecord
    ? { date: editingRecord.date, time: editingRecord.time }
    : dateTimeFromVoiceParams(voiceParams)
  const [bootSession] = useState(() => editingRecord ? null : getBreastTimerSession())
  const hasUnfinishedBreast = Boolean(bootSession && (bootSession.activeSide || bootSession.leftSeconds > 0 || bootSession.rightSeconds > 0))
  const explicitVoiceKind = isFeedKind(voiceParams.tab) ? voiceParams.tab : ''
  const initial = resolveFeedInitialKind({
    editingKind: editingRecord ? editFeedKind : undefined,
    explicitVoiceKind,
    hasUnfinishedBreast,
    lastKind: normalizeFeedKind(Taro.getStorageSync(lastFeedKindStorageKey))
  })
  const [initialTimerSession] = useState(() => {
    if (editingRecord) return null
    if (initial !== 'breast') return null
    if (requestedTimerAction) {
      return controlBreastTimer(requestedTimerAction, requestedTimerSide)
    }
    return hasUnfinishedBreast
      ? bootSession
      : getBreastTimerSession()
  })
  const voiceAmountMl = voiceParams.amountMl ? Number(voiceParams.amountMl) : 0
  const editingAmountMl = Number(editingRecord?.meta?.amountMl || Number.parseFloat(editingRecord?.detail || '')) || (voiceAmountMl || 150)
  const milkInitial = Math.max(0, Math.min(milkOptions.length - 1, Math.round(editingAmountMl / 5) - 1))
  const [active, setActive] = useState(tabs.some(item => item.key === initial) ? initial : 'formula')
  const [time, setTime] = useState<DateTimeValue>(voiceDateTime)
  const [milk, setMilk] = useState(`${editingAmountMl} mL`)
  const [note, setNote] = useState(editingRecord?.note || String(voiceParams.note || ''))
  const initialBreastMode = editingRecord && editFeedKind === 'breast'
    ? 'manual'
    : voiceParams.breastMode === 'auto' || voiceParams.breastMode === 'manual'
      ? voiceParams.breastMode
      : voiceParams.tab === 'breast' ? 'manual' : 'auto'
  const initialActiveSide = !editingRecord && initial === 'breast' && initialBreastMode === 'auto'
    ? (initialTimerSession?.activeSide || (voiceParams.startSide === 'left' || voiceParams.startSide === 'right' ? voiceParams.startSide : null))
    : null
  const [breastMode, setBreastMode] = useState<'auto' | 'manual'>(initialBreastMode)
  const [activeSide, setActiveSide] = useState<'left' | 'right' | null>(initialActiveSide)
  const [lastActiveSide, setLastActiveSide] = useState<BreastTimerSide | null>(initialTimerSession?.lastSide || initialActiveSide)
  const [leftSeconds, setLeftSeconds] = useState(Number(editingRecord?.meta?.leftSeconds || 0) || durationSecondsFromDetail(editingRecord?.detail || '', '左') || initialTimerSession?.leftSeconds || (voiceParams.leftMinutes ? Number(voiceParams.leftMinutes) * 60 : 0))
  const [rightSeconds, setRightSeconds] = useState(Number(editingRecord?.meta?.rightSeconds || 0) || durationSecondsFromDetail(editingRecord?.detail || '', '右') || initialTimerSession?.rightSeconds || (voiceParams.rightMinutes ? Number(voiceParams.rightMinutes) * 60 : 0))
  const voiceConflictPromptedRef = useRef(false)
  const [reminderTime, setReminderTime] = useState(() => {
    const settings = getReminderSettings()
    return settings.times.feed || settings.time
  })
  const [feedingReminderEnabled, setFeedingReminderEnabled] = useState(() => {
    const settings = getReminderSettings()
    return settings.enabled && settings.items.feed && Boolean(settings.subscribeAccepted)
  })
  const isBreast = active === 'breast'
  const label = tabs.find(item => item.key === active)?.label || '奶粉喂养'
  const isEditing = Boolean(editingRecord)
  useVoicePageDiagnostics('feed', voiceParams, {
    date: time.date,
    time: time.time,
    tab: active,
    amountMl: Number.parseFloat(milk) || 0
  })

  const timingActiveRef = useRef(false)
  timingActiveRef.current = activeSide != null && breastMode === 'auto' && !isEditing

  useEffect(() => {
    if (
      voiceConflictPromptedRef.current ||
      editingRecord ||
      !bootSession ||
      !hasUnfinishedBreast ||
      !explicitVoiceKind ||
      explicitVoiceKind === 'breast'
    ) return

    voiceConflictPromptedRef.current = true
    void Taro.showModal({
      title: '发现未完成的亲喂',
      content: '已优先按本次语音打开新的喂奶记录。是否改为恢复之前的亲喂计时？',
      confirmText: '继续本次',
      cancelText: '恢复亲喂',
      confirmColor: '#f75b9c'
    }).then(result => {
      if (result.confirm) return
      setActive('breast')
      setBreastMode('auto')
      setLeftSeconds(bootSession.leftSeconds)
      setRightSeconds(bootSession.rightSeconds)
      setActiveSide(bootSession.activeSide)
      setLastActiveSide(bootSession.lastSide)
    })
  }, [bootSession, editingRecord, explicitVoiceKind, hasUnfinishedBreast])

  useEffect(() => {
    if (!activeSide || breastMode !== 'auto' || isEditing) return undefined

    const timer = setInterval(() => {
      if (activeSide === 'left') {
        setLeftSeconds(value => value + 1)
      } else {
        setRightSeconds(value => value + 1)
      }
    }, 1000)

    return () => clearInterval(timer)
  }, [activeSide, breastMode, isEditing])

  useEffect(() => {
    if (isEditing || !activeSide || breastMode !== 'auto') return
    saveBreastTimerSession({
      leftSeconds,
      rightSeconds,
      activeSide,
      lastSide: lastActiveSide,
      updatedAt: Date.now()
    })
  }, [activeSide, breastMode, isEditing, lastActiveSide, leftSeconds, rightSeconds])

  useDidShow(() => {
    if (!timingActiveRef.current) return
    const session = getBreastTimerSession()
    if (!session) return
    setLeftSeconds(session.leftSeconds)
    setRightSeconds(session.rightSeconds)
    setActiveSide(session.activeSide)
    setLastActiveSide(session.lastSide)
  })

  useEffect(() => {
    if (timingActiveRef.current) {
      Taro.enableAlertBeforeUnload({ message: '返回其他页面或后台仍可持续自动计时' })
    } else {
      Taro.disableAlertBeforeUnload?.()
    }
    return () => { Taro.disableAlertBeforeUnload?.() }
  }, [isBreast, breastMode, activeSide, isEditing])

  const save = async () => {
    Taro.disableAlertBeforeUnload?.()
    const nextRecord = {
      type: 'feed' as const,
      icon: '🍼',
      title: label,
      detail: isBreast ? durationDetail(leftSeconds, rightSeconds) : milk,
      date: time.date,
      time: time.time,
      meta: isBreast
        ? { feedKind: active, leftSeconds, rightSeconds, totalSeconds }
        : { feedKind: active, amountMl: Number.parseFloat(milk) || 0 },
      note
    }
    const saved = editingRecord
      ? await updateRecord(editingRecord.id, nextRecord)
      : await saveRecord(nextRecord)
    if (!saved) {
      Taro.showToast({ title: '记录已被其他成员修改，请刷新后重试', icon: 'none' })
      return
    }
    if (isBreast) clearBreastTimerSession()
    if (editingRecord) {
      Taro.showToast({ title: '已更新', icon: 'success' })
    } else {
      Taro.showToast({ title: '已保存', icon: 'success' })
    }
    backAfterMutation(saved?.id)
  }
  const changeFeedKind = (key: string) => {
    if (!isFeedKind(key)) return
    setActive(key)
    Taro.setStorageSync(lastFeedKindStorageKey, key)
  }
  const handleBack = () => {
    if (!timingActiveRef.current) {
      Taro.navigateBack()
      return
    }
    Taro.showModal({
      title: '提示',
      content: '返回其他页面或后台仍可持续自动计时',
      confirmText: '确认',
      cancelText: '取消',
      confirmColor: '#f75b9c'
    }).then(res => {
      if (res.confirm) {
        Taro.disableAlertBeforeUnload?.()
        Taro.navigateBack()
      }
      // 取消 = 留在页面，继续计时（与系统弹窗「留下」一致）
    })
  }
  const totalSeconds = leftSeconds + rightSeconds
  const toggleSide = (side: 'left' | 'right') => {
    if (breastMode !== 'auto') return
    const session = activeSide === side
      ? controlBreastTimer('pause')
      : controlBreastTimer(activeSide ? 'switch' : 'start', side)
    if (!session) return
    setLeftSeconds(session.leftSeconds)
    setRightSeconds(session.rightSeconds)
    setActiveSide(session.activeSide)
    setLastActiveSide(session.lastSide)
  }
  const enableFeedingReminder = async () => {
    const accepted = await enableFeedingReminderSubscription(reminderTime)
    if (!accepted) {
      Taro.showToast({ title: '提醒保存失败，请稍后重试', icon: 'none' })
      return
    }
    setFeedingReminderEnabled(true)
    Taro.showToast({ title: `${reminderTime} 提醒已开启`, icon: 'success' })
  }
  const changeFeedingReminderTime = async (nextTime: string) => {
    const previousTime = reminderTime
    setReminderTime(nextTime)
    if (feedingReminderEnabled) {
      const saved = await saveFeedingReminderSettings(nextTime, true)
      if (!saved) {
        setReminderTime(previousTime)
        Taro.showToast({ title: '提醒时间保存失败', icon: 'none' })
        return
      }
      Taro.showToast({ title: '提醒时间已更新', icon: 'success' })
    }
  }

  return (
    <PageShell
      title={isEditing ? '编辑喂奶' : '记录喂奶'}
      onBack={handleBack}
      tabs={<Tabs items={tabs} active={active} onChange={changeFeedKind} />}
      onSave={save}
      saveText={isEditing ? '保存修改' : '保存记录'}
      onDelete={editingRecord ? () => confirmDeleteRecord(editingRecord) : undefined}
    >
      {isBreast ? (
        <Card className='timer-card'>
          <DateTimeRow label='开始时间' initialDate={time.date} initialTime={time.time} onChange={setTime} last />
          <View className='timer-mode'>
            <View
              className={`timer-mode-item ${breastMode === 'auto' ? 'timer-mode-item--active' : ''}`}
              onClick={() => {
                setBreastMode('auto')
                setActiveSide(null)
                controlBreastTimer('pause')
              }}
            >
              自动计时
            </View>
            <View
              className={`timer-mode-item ${breastMode === 'manual' ? 'timer-mode-item--active' : ''}`}
              onClick={() => {
                setBreastMode('manual')
                setActiveSide(null)
                controlBreastTimer('pause')
              }}
            >
              手动记录
            </View>
          </View>
          {breastMode === 'auto' ? (
            <>
              <Text className='total-label'>总时长</Text>
              <Text className='total-time'>{formatDuration(totalSeconds)}</Text>
              <Text className='timer-help'>点击左侧或右侧开始计时，切换侧边会自动暂停另一侧。</Text>
              <View className='breast-timers'>
                <View
                  className={`breast-circle ${activeSide === 'left' ? 'breast-circle--active' : ''}`}
                  onClick={() => toggleSide('left')}
                >
                  <Text className='breast-side'>左侧</Text>
                  <Text className='play'>{activeSide === 'left' ? 'Ⅱ' : '▶'}</Text>
                  <Text className='breast-time'>{formatDuration(leftSeconds)}</Text>
                </View>
                <View
                  className='timer-reset-center'
                  onClick={() => {
                    setActiveSide(null)
                    setLeftSeconds(0)
                    setRightSeconds(0)
                    setLastActiveSide(null)
                    clearBreastTimerSession()
                  }}
                >
                  重置
                </View>
                <View
                  className={`breast-circle ${activeSide === 'right' ? 'breast-circle--active' : ''}`}
                  onClick={() => toggleSide('right')}
                >
                  <Text className='breast-side'>右侧</Text>
                  <Text className='play'>{activeSide === 'right' ? 'Ⅱ' : '▶'}</Text>
                  <Text className='breast-time'>{formatDuration(rightSeconds)}</Text>
                </View>
              </View>
            </>
          ) : (
            <View className='manual-panel'>
              <SelectRow
                label='左侧时长'
                options={durationOptions}
                initial={Math.floor(leftSeconds / 60)}
                suffix=' 分钟'
                onChange={value => setLeftSeconds(Number.parseInt(value, 10) * 60)}
              />
              <SelectRow
                label='右侧时长'
                options={durationOptions}
                initial={Math.floor(rightSeconds / 60)}
                suffix=' 分钟'
                onChange={value => setRightSeconds(Number.parseInt(value, 10) * 60)}
                last
              />
              <Text className='manual-summary'>总时长 {formatDuration(totalSeconds)}</Text>
            </View>
          )}
        </Card>
      ) : (
        <Card className='feed-basic-card'>
          <DateTimeRow label='开始时间' initialDate={time.date} initialTime={time.time} onChange={setTime} />
          <SelectRow
            label='奶量'
            options={milkOptions}
            initial={milkInitial}
            suffix=' mL'
            onChange={setMilk}
            last
          />
        </Card>
      )}

      {!isEditing ? (
        <Card className='feed-reminder-card'>
          <View className='feed-reminder-main'>
            <Text className='feed-reminder-title'>下一次喂养提醒</Text>
            <Text className='feed-reminder-desc'>{feedingReminderEnabled ? `${reminderTime} 微信订阅提醒` : '选择时间后开启订阅消息'}</Text>
          </View>
          <Picker
            mode='time'
            value={reminderTime}
            onChange={(event) => changeFeedingReminderTime(String(event.detail.value))}
          >
            <View className='feed-reminder-time'>
              <Text>{reminderTime}</Text>
              <Text className='feed-reminder-time-arrow'>›</Text>
            </View>
          </Picker>
          <View
            className={`feed-reminder-action ${feedingReminderEnabled ? 'feed-reminder-action--done' : ''}`}
            onClick={() => {
              if (!feedingReminderEnabled) void enableFeedingReminder()
            }}
          >
            {feedingReminderEnabled ? '已开启' : '开启'}
          </View>
        </Card>
      ) : null}

      <NoteCard placeholder='选填，比如宝宝是否有吐奶、肠胀气等不适情况' initialValue={note} onChange={setNote} />
    </PageShell>
  )
}

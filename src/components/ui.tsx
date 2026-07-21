import { ReactNode, useEffect, useRef, useState } from 'react'
import { Image, Picker, Text, Textarea, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { isBabyInfoComplete } from '../utils/baby'
import { appIcons } from '../utils/icons'
import { DateTimeValue, currentTimeValue, formatDateLabel, todayValue } from '../utils/records'
import { speechManager, type SpeechResult, type SpeechState } from '../utils/speech'

type Children = {
  children: ReactNode
}

type TabItem = {
  key: string
  label: string
}

const cx = (...names: Array<string | false | undefined>) => names.filter(Boolean).join(' ')

export function Capsule () {
  return (
    <View className='capsule'>
      <Text className='capsule-dots'>•••</Text>
      <View className='capsule-divider' />
      <View className='capsule-circle' />
    </View>
  )
}

export function StatusLine ({ compact = false }: { compact?: boolean }) {
  return (
    <View className={cx('status-line', compact && 'status-line--compact')}>
      <Text className='status-time'>{compact ? '01:31' : '01:32'}</Text>
      <View className='status-icons'>
        {compact && <Text className='speed'>0.02{'\n'}KB/S</Text>}
        {compact && <Text className='wifi'>⌒</Text>}
        <Text>5G ▮▮▮</Text>
        <Text>5G ▮▮▮</Text>
        <Text className='battery'>{compact ? '49' : '52'}</Text>
        <Text>↯</Text>
      </View>
    </View>
  )
}

export function NavBar ({ title }: { title: string }) {
  return (
    <>
      <StatusLine />
      <View className='nav-bar'>
        <Text className='back' onClick={() => Taro.navigateBack()}>‹</Text>
        <Text className='nav-title'>{title}</Text>
        <Capsule />
      </View>
    </>
  )
}

let cachedStatusBarHeight: number | null = null
function getStatusBarHeight () {
  if (cachedStatusBarHeight != null) return cachedStatusBarHeight
  try {
    cachedStatusBarHeight = (Taro.getWindowInfo?.() || Taro.getSystemInfoSync()).statusBarHeight || 20
  } catch {
    cachedStatusBarHeight = 20
  }
  return cachedStatusBarHeight
}

export function PageShell ({
  title,
  tabs,
  children,
  onSave,
  saveText = '保存记录',
  onDelete,
  onBack
}: Children & { title: string; tabs?: ReactNode; onSave?: () => void | Promise<void>; saveText?: string; onDelete?: () => void | Promise<void>; onBack?: () => void }) {
  return (
    <View className='page-shell'>
      {onBack ? (
        <View className='sb-nav' style={{ paddingTop: `${getStatusBarHeight()}px` }}>
          <View className='sb-nav-bar'>
            <View className='sb-back' onClick={onBack}>
              <Text className='sb-back-arrow'>‹</Text>
            </View>
            <Text className='sb-nav-title'>{title}</Text>
          </View>
        </View>
      ) : (
        <View className='sr-title'>{title}</View>
      )}
      {tabs}
      <View className='record-content'>{children}</View>
      <SaveButton onSave={onSave} saveText={saveText} onDelete={onDelete} />
    </View>
  )
}

export function Tabs ({
  items,
  active,
  onChange
}: {
  items: TabItem[]
  active: string
  onChange: (key: string) => void
}) {
  const activeIndex = Math.max(0, items.findIndex(item => item.key === active))
  return (
    <View className='tabs'>
      <View
        className='tab-line'
        style={{
          width: `calc((100% - 14rpx) / ${items.length})`,
          transform: `translateX(${activeIndex * 100}%)`
        }}
      />
      {items.map(item => (
        <View
          key={item.key}
          className={cx('tab-item', active === item.key && 'tab-item--active')}
          onClick={() => onChange(item.key)}
        >
          <Text>{item.label}</Text>
        </View>
      ))}
    </View>
  )
}

export function Card ({ children, className }: Children & { className?: string }) {
  return <View className={cx('card', className)}>{children}</View>
}

export function FieldRow ({
  label,
  value,
  muted = false,
  status,
  last = false
}: {
  label: string
  value: ReactNode
  muted?: boolean
  status?: ReactNode
  last?: boolean
}) {
  return (
    <View className={cx('field-row', last && 'field-row--last')}>
      <Text className='field-label'>{label}</Text>
      <View className='row-right'>
        <View className={cx('value-pill', muted && 'value-pill--muted')}>
          <Text>{value}</Text>
          <Text className='chevron'>›</Text>
        </View>
        {status}
      </View>
    </View>
  )
}

export function DateTimeRow ({
  label,
  initialDate = todayValue(),
  initialTime = currentTimeValue(),
  optional = false,
  onChange,
  last = false
}: {
  label: string
  initialDate?: string
  initialTime?: string
  optional?: boolean
  onChange?: (value: DateTimeValue) => void
  last?: boolean
}) {
  const [date, setDate] = useState(optional ? '' : initialDate)
  const [time, setTime] = useState(optional ? '' : initialTime)
  useEffect(() => {
    if (optional) return
    setDate(initialDate)
    setTime(initialTime)
  }, [initialDate, initialTime, optional])
  const empty = optional && (!date || !time)
  const currentDate = date || todayValue()
  const currentTime = time || currentTimeValue()

  const fillNow = () => {
    const next = { date: todayValue(), time: currentTimeValue() }
    setDate(next.date)
    setTime(next.time)
    onChange?.(next)
  }

  const changeDate = (nextDate: string) => {
    setDate(nextDate)
    onChange?.({ date: nextDate, time: currentTime })
  }

  const changeTime = (nextTime: string) => {
    setTime(nextTime)
    onChange?.({ date: currentDate, time: nextTime })
  }

  return (
    <View className={cx('field-row', last && 'field-row--last')}>
      <Text className='field-label'>{label}</Text>
      <View className='row-right'>
        {empty ? (
          <View className='value-pill value-pill--muted' onClick={fillNow}>
            <Text>稍后填写</Text>
            <Text className='chevron'>›</Text>
          </View>
        ) : (
          <View className='date-time-picker'>
            <Picker mode='date' value={currentDate} end={todayValue()} onChange={(event) => changeDate(String(event.detail.value))}>
              <View className='value-pill date-picker-pill'>
                <Text className='date-part'>{formatDateLabel(currentDate)}</Text>
                <Text className='chevron'>›</Text>
              </View>
            </Picker>
            <Picker mode='time' value={currentTime} onChange={(event) => changeTime(String(event.detail.value))}>
              <View className='value-pill time-picker-pill'>
                <Text className='time-part'>{currentTime}</Text>
                <Text className='chevron'>›</Text>
              </View>
            </Picker>
          </View>
        )}
      </View>
    </View>
  )
}

export function SelectRow ({
  label,
  options,
  initial = 0,
  suffix = '',
  muted = false,
  status,
  onChange,
  last = false
}: {
  label: string
  options: string[]
  initial?: number
  suffix?: string
  muted?: boolean
  status?: ReactNode
  onChange?: (value: string, index: number) => void
  last?: boolean
}) {
  const safeInitial = Math.max(0, Math.min(initial, options.length - 1))
  const [index, setIndex] = useState(safeInitial)
  const optionsKey = options.join('\u0000')
  useEffect(() => {
    setIndex(Math.max(0, Math.min(initial, options.length - 1)))
  }, [initial, optionsKey, options.length])
  const changeValue = (nextIndex: number) => {
    setIndex(nextIndex)
    onChange?.(`${options[nextIndex]}${suffix}`, nextIndex)
  }

  return (
    <View className={cx('field-row', last && 'field-row--last')}>
      <Text className='field-label'>{label}</Text>
      <View className='row-right'>
        <Picker
          mode='selector'
          range={options}
          value={index}
          onChange={(event) => changeValue(Number(event.detail.value))}
        >
          <View className={cx('value-pill', muted && 'value-pill--muted')}>
            <Text>{options[index]}{suffix}</Text>
            <Text className='chevron'>›</Text>
          </View>
        </Picker>
        {status}
      </View>
    </View>
  )
}

export function VoiceFab ({
  placement = 'page',
  onComplete,
  onStateChange,
  onGestureChange,
  hint,
  hintKey
}: {
  placement?: 'panel' | 'page'
  onComplete: (result: SpeechResult) => void
  onStateChange?: (state: SpeechState) => void
  onGestureChange?: (active: boolean) => void
  hint?: string
  hintKey?: string | number
}) {
  const [state, setState] = useState<SpeechState>('idle')
  const [left, setLeft] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)
  const [hintVisible, setHintVisible] = useState(Boolean(hint))
  const leftRef = useRef<number | null>(null)
  const dragStartRef = useRef<{ pointerX: number; baseLeft: number; width: number } | null>(null)
  const movedRef = useRef(false)

  useEffect(() => {
    leftRef.current = left
  }, [left])

  useEffect(() => {
    if (!hint) {
      setHintVisible(false)
      return undefined
    }
    setHintVisible(true)
    const timer = setTimeout(() => setHintVisible(false), 4200)
    return () => clearTimeout(timer)
  }, [hint, hintKey])

  useEffect(() => () => {
    speechManager.off('stateChange')
    if (speechManager.getState() === 'recording') {
      void speechManager.cancelRecording()
    }
  }, [])

  const setVoiceState = (next: SpeechState) => {
    setState(next)
    if (next !== 'idle') setHintVisible(false)
    onStateChange?.(next)
  }

  const defaultLeft = () => {
    const width = Taro.getWindowInfo().windowWidth
    const rpx = width / 750
    return placement === 'panel' ? width / 2 : width - 94 * rpx
  }

  const stopTouchPropagation = (event: any) => event.stopPropagation?.()

  const handleTouchStart = (event: any) => {
    stopTouchPropagation(event)
    setHintVisible(false)
    onGestureChange?.(true)
    movedRef.current = false
    const touches = event.touches as Array<{ clientX: number }> | undefined
    const touch = touches && touches[0]
    if (!touch) return
    const width = Taro.getWindowInfo().windowWidth
    dragStartRef.current = {
      pointerX: touch.clientX,
      baseLeft: leftRef.current ?? defaultLeft(),
      width
    }
    setDragging(true)
  }

  const handleTouchMove = (event: any) => {
    stopTouchPropagation(event)
    const start = dragStartRef.current
    const touches = event.touches as Array<{ clientX: number }> | undefined
    const touch = touches && touches[0]
    if (!start || !touch) return
    const rpx = start.width / 750
    const minLeft = 80 * rpx
    const maxLeft = start.width - 80 * rpx
    const delta = touch.clientX - start.pointerX
    if (Math.abs(delta) > 4) movedRef.current = true
    setLeft(Math.max(minLeft, Math.min(maxLeft, start.baseLeft + delta)))
  }

  const handleTouchEnd = (event: any) => {
    stopTouchPropagation(event)
    setDragging(false)
    dragStartRef.current = null
    setTimeout(() => onGestureChange?.(false), 0)
  }

  const handleClick = async () => {
    if (movedRef.current) {
      movedRef.current = false
      return
    }
    if (state === 'processing') return
    setHintVisible(false)

    if (state === 'recording') {
      setVoiceState('processing')
      try {
        onComplete(await speechManager.stopRecording())
      } catch (error) {
        const err = error as Error
        onComplete({ success: false, error: err.message || '语音识别失败' })
      } finally {
        setVoiceState('idle')
      }
      return
    }

    speechManager.on('stateChange', setVoiceState)
    try {
      await speechManager.startRecording()
      setVoiceState('recording')
    } catch (error) {
      const err = error as Error
      Taro.showToast({ title: err.message, icon: 'none' })
      setVoiceState('idle')
    }
  }

  return (
    <>
      {state === 'processing' ? (
        <View className='voice-loading-mask' catchMove>
          <View className='voice-loading-spinner' />
          <Text className='voice-loading-text'>识别中...</Text>
        </View>
      ) : null}
      <View
        className={`voice-fab voice-fab--${placement} ${left != null ? 'voice-fab--placed' : ''} ${dragging ? 'voice-fab--dragging' : ''} ${state === 'recording' ? 'voice-fab--recording' : ''}`}
        style={left != null ? { left: `${left}px` } : undefined}
        catchMove
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onClick={() => void handleClick()}
      >
        {hint && hintVisible && state === 'idle' && !dragging ? (
          <View className='voice-fab-hint'><Text>{hint}</Text></View>
        ) : null}
        <Image className='voice-fab__icon' src={appIcons.voice} mode='aspectFit' />
      </View>
    </>
  )
}

export function NoteCard ({ placeholder, initialValue = '', onChange }: { placeholder: string; initialValue?: string; onChange?: (value: string) => void }) {
  const [value, setValue] = useState(initialValue)

  useEffect(() => {
    setValue(initialValue)
  }, [initialValue])

  const clearValue = () => {
    if (!value) return
    setValue('')
    onChange?.('')
  }

  const handleVoiceComplete = (result: SpeechResult) => {
    if (result.success && result.result) {
      const next = value ? `${value}${result.result}` : result.result
      setValue(next)
      onChange?.(next)
      Taro.showToast({ title: '识别成功', icon: 'success' })
      return
    }

    if (result.cancelled) {
      Taro.showToast({ title: result.error || '录音已取消', icon: 'none' })
      return
    }

    const error = result.errors?.map(item => item.error).join('；') || result.error || '识别失败'
    Taro.showToast({ title: error, icon: 'none', duration: 3000 })
  }

  return (
    <>
      <Card className='note-card'>
        <View className='note-header'>
          <Text className='section-title'>备注</Text>
          <View className={`note-clear ${value ? '' : 'note-clear--disabled'}`} onClick={clearValue}>
            <Text>清空</Text>
          </View>
        </View>
        <Textarea
          className='note-input'
          placeholder={placeholder}
          placeholderClass='note-placeholder'
          value={value}
          maxlength={200}
          onInput={(event) => {
            const next = String(event.detail.value)
            setValue(next)
            onChange?.(next)
            return event.detail.value
          }}
        />
      </Card>
      <VoiceFab onComplete={handleVoiceComplete} />
    </>
  )
}

export function SaveButton ({ onSave, saveText = '保存记录', onDelete }: { onSave?: () => void | Promise<void>; saveText?: string; onDelete?: () => void | Promise<void> }) {
  const [saving, setSaving] = useState(false)
  const handleSave = async () => {
    if (saving) return
    if (!isBabyInfoComplete()) {
      Taro.showModal({
        title: '请先填写宝宝资料',
        content: '填写宝宝姓名和出生日期后，即可开始保存记录。',
        cancelText: '取消',
        confirmText: '去填写',
        confirmColor: '#f75b9c',
        success: result => {
          if (result.confirm) {
            Taro.navigateTo({ url: '/pages/index/index?editBaby=1' })
          }
        }
      })
      return
    }

    setSaving(true)
    if (onSave) {
      try {
        await onSave()
      } finally {
        setSaving(false)
      }
      return
    }
    Taro.showToast({ title: '已保存', icon: 'success' })
    setSaving(false)
  }

  return (
    <View className={`save-wrap ${onDelete ? 'save-wrap--dual' : ''}`} catchMove>
      {onDelete ? (
        <View
          className='delete-button'
          onClick={() => {
            if (!saving) void onDelete()
          }}
        >
          删除记录
        </View>
      ) : null}
      <View
        className='save-button'
        onClick={handleSave}
      >
        {saving ? '保存中...' : saveText}
      </View>
    </View>
  )
}

export function TipCard ({
  icon,
  children,
  tone = 'blue'
}: Children & { icon: string; tone?: 'blue' | 'pink' }) {
  return (
    <View className={cx('tip-card', tone === 'pink' && 'tip-card--pink')}>
      <Text className='tip-icon'>{icon}</Text>
      <Text className='tip-text'>{children}</Text>
    </View>
  )
}

export function Segment ({
  items,
  active,
  onChange
}: {
  items: TabItem[]
  active: string
  onChange: (key: string) => void
}) {
  const activeIndex = Math.max(0, items.findIndex(item => item.key === active))
  return (
    <View className='segment'>
      <View
        className='segment-indicator'
        style={{
          width: `calc((100% - 14rpx) / ${items.length})`,
          transform: `translateX(${activeIndex * 100}%)`
        }}
      />
      {items.map(item => (
        <View
          key={item.key}
          className={cx('segment-item', active === item.key && 'segment-item--active')}
          onClick={() => onChange(item.key)}
        >
          {item.label}
        </View>
      ))}
    </View>
  )
}

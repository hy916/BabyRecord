import { MutableRefObject } from 'react'
import { Image, Text, View } from '@tarojs/components'
import { VoiceFab } from '../../components/ui'
import { appIcons, iconForRecordType, recordIconVisualScale } from '../../utils/icons'
import { RecordType } from '../../utils/records'
import { SpeechResult, SpeechState } from '../../utils/speech'

export interface QuickAction {
  title: string
  desc: string
  icon: string
  path: string
  tone: string
  recordType: RecordType
}

interface QuickRecordPanelProps {
  quickExpanded: boolean
  quickConfigOpen: boolean
  quickActionColumns: 3 | 4
  quickActionRows: number
  voiceState: SpeechState
  voiceHint: string
  voiceHintKey: number
  draggingQuickType: RecordType | null
  touchStartY: number
  actions: QuickAction[]
  quickActionOrder: RecordType[]
  quickActionTypes: RecordType[]
  recordTypeLabels: Record<RecordType, string>
  fabGestureRef: MutableRefObject<boolean>
  quickDraggingRef: MutableRefObject<boolean>
  onCollapse: () => void
  onSetExpanded: (value: boolean) => void
  onSetConfigOpen: (value: boolean) => void
  onSetTouchStartY: (value: number) => void
  onFinishDrag: () => void
  onVoiceComplete: (result: SpeechResult) => void
  onSetVoiceState: (state: SpeechState) => void
  onStartDrag: (type: RecordType) => void
  onDrag: (event: unknown) => void
  onOpenAction: (item: QuickAction) => void
  onToggleType: (type: RecordType) => void
  onChangeColumns: (columns: 3 | 4) => void
}

/**
 * 首页「快捷记录」面板展示组件。
 * 所有 state / handler / ref 仍由 Index 持有（快捷配置被 HomeCardGrid、导入流程、useDidShow、
 * 快捷云同步 effect 共享），本组件仅按 props 渲染并回调，保证不破坏既有数据流与生命周期。
 */
export default function QuickRecordPanel (props: QuickRecordPanelProps) {
  const {
    quickExpanded,
    quickConfigOpen,
    quickActionColumns,
    quickActionRows,
    voiceState,
    voiceHint,
    voiceHintKey,
    draggingQuickType,
    touchStartY,
    actions,
    quickActionOrder,
    quickActionTypes,
    recordTypeLabels,
    fabGestureRef,
    quickDraggingRef,
    onCollapse,
    onSetExpanded,
    onSetConfigOpen,
    onSetTouchStartY,
    onFinishDrag,
    onVoiceComplete,
    onSetVoiceState,
    onStartDrag,
    onDrag,
    onOpenAction,
    onToggleType,
    onChangeColumns
  } = props

  return (
    <>
      {quickExpanded ? (
        <View className='quick-dismiss-mask' catchMove onClick={onCollapse} />
      ) : null}

      <View
        className={`quick-panel ${quickExpanded ? 'quick-panel--expanded' : 'quick-panel--collapsed'} quick-panel--rows-${quickActionRows} quick-panel--columns-${quickActionColumns} ${quickConfigOpen ? 'quick-panel--configuring' : ''} ${voiceState !== 'idle' ? 'quick-panel--voice-active' : ''}`}
        catchMove
        onTouchStart={(event) => {
          if (voiceState !== 'idle' || fabGestureRef.current) return
          const t = (event as any).changedTouches
          onSetTouchStartY(t && t[0] ? t[0].clientY : 0)
        }}
        onTouchEnd={(event) => {
          if (voiceState !== 'idle' || fabGestureRef.current) return
          if (quickDraggingRef.current) {
            onFinishDrag()
            return
          }
          const t = (event as any).changedTouches
          const endY = t && t[0] ? t[0].clientY : 0
          if (touchStartY - endY > 30) onSetExpanded(true)
          if (endY - touchStartY > 30) onCollapse()
        }}
        onTouchCancel={voiceState !== 'idle' ? undefined : () => {
          if (!fabGestureRef.current) onFinishDrag()
        }}
      >
        <VoiceFab
          placement='panel'
          hint={voiceHint}
          hintKey={voiceHintKey}
          onComplete={onVoiceComplete}
          onStateChange={(state) => {
            onSetVoiceState(state)
            if (state === 'recording') onCollapse()
          }}
          onGestureChange={(active) => {
            fabGestureRef.current = active
          }}
        />
        <View className='panel-handle-row'>
          <View className='panel-handle' onClick={() => voiceState === 'idle' && (quickExpanded ? onCollapse() : onSetExpanded(true))} />
        </View>
        {!quickConfigOpen ? (
          <View className='quick-grid-wrap'>
            <View className={`quick-grid quick-grid--${quickActionColumns}`} onTouchMove={onDrag}>
              {actions.map(item => (
                <View
                  key={item.title}
                  className={`quick-card quick-card--${item.tone} ${draggingQuickType === item.recordType ? 'quick-card--dragging' : ''}`}
                  onLongPress={() => onStartDrag(item.recordType)}
                  onClick={() => onOpenAction(item)}
                >
                  <Image className='quick-icon' style={{ transform: `scale(${recordIconVisualScale[item.recordType]})` }} src={item.icon} mode='aspectFit' />
                  <Text className='quick-title'>{item.title}</Text>
                  <Text className='quick-desc'>{item.desc}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
        {quickExpanded ? (
          <View className={`quick-config-trigger ${quickConfigOpen ? 'quick-config-trigger--active' : ''}`}>
            <View
              className='quick-config-toggle'
              onClick={() => {
                const opening = !quickConfigOpen
                onSetConfigOpen(opening)
                onSetExpanded(opening || actions.length > quickActionColumns)
              }}
            >
              <Image className='quick-config-trigger-icon' src={appIcons.settings} mode='aspectFit' />
              <Text>配置</Text>
            </View>
            <View className='quick-config-divider' />
            <View className='quick-config-columns'>
              {[3, 4].map(columns => (
                <View
                  key={columns}
                  className={`quick-config-column ${quickActionColumns === columns ? 'quick-config-column--active' : ''}`}
                  onClick={() => onChangeColumns(columns as 3 | 4)}
                >
                  {columns}列
                </View>
              ))}
            </View>
          </View>
        ) : null}
        {quickExpanded && quickConfigOpen ? (
          <View className='quick-config-list'>
            <Text className='quick-config-title'>快捷项目</Text>
            <View className='quick-config-chips'>
              {quickActionOrder.map(type => {
                const selected = quickActionTypes.includes(type)
                return (
                  <View
                    key={type}
                    className={`quick-config-chip ${selected ? 'quick-config-chip--selected' : ''}`}
                    onClick={() => onToggleType(type)}
                  >
                    <Image className='quick-config-chip-icon' style={{ transform: `scale(${recordIconVisualScale[type]})` }} src={iconForRecordType(type)} mode='aspectFit' />
                    <Text className='quick-config-chip-label'>{recordTypeLabels[type]}</Text>
                    <Text className='quick-config-chip-mark'>{selected ? '−' : '+'}</Text>
                  </View>
                )
              })}
            </View>
          </View>
        ) : null}
      </View>
    </>
  )
}

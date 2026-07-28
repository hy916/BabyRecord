import { Input, Picker, ScrollView, Text, View } from '@tarojs/components'
import { feedKindLabel, speechCommandReviewFields, type VoiceReviewState } from '../../utils/speech-review'
import { currentTimeValue, type RecordType } from '../../utils/records'

export interface VoiceReviewPanelProps {
  /** 当前待确认的语音记录（由 Index 控制条件渲染，非 null 才传入） */
  voiceReview: VoiceReviewState
  /** 整体替换 voiceReview（对应 Index 的 setVoiceReview） */
  onVoiceReviewChange: (next: VoiceReviewState | null) => void
  /** 记录类型中文标签映射 */
  recordTypeLabels: Record<RecordType, string>
  /** 喂养方式枚举 */
  voiceFeedKinds: string[]
  /** 喂养方式中文标签（与 voiceFeedKinds 对应） */
  voiceFeedKindLabels: string[]
  /** 默认日期（今天） */
  todayValue: () => string
  /** 识别后确认模式：'confirm' 每次弹窗确认 / 'direct' 直接跳转新增页面 */
  speechConfirmationMode: 'confirm' | 'direct'
  /** 修改识别文字（对应 Index 的 updateVoiceReviewText） */
  onUpdateVoiceReviewText: (text: string) => void
  /** 修改解析参数（对应 Index 的 updateVoiceReviewParam） */
  onUpdateVoiceReviewParam: (key: string, value: string) => void
  /** 切换确认模式（对应 Index 的 changeSpeechConfirmationMode） */
  onChangeSpeechConfirmationMode: (mode: 'confirm' | 'direct') => void
  /** 确认填写（对应 Index 的 confirmVoiceReview） */
  onConfirmVoiceReview: () => void
  /** 关闭面板（对应 Index 的 setVoiceReview(null)） */
  onClose: () => void
  /** 阻止面板内滚动穿透到首页（对应 Index 的 stopModalTouchMove） */
  onStopTouchMove: (event: any) => void
}

/**
 * 语音确认弹层。展示语音解析结果，允许修改原句重解析、调整常用字段、设置确认模式与同音词纠错。
 * 状态与处理逻辑全部保留在首页 Index，本组件只负责渲染。
 */
export default function VoiceReviewPanel (props: VoiceReviewPanelProps) {
  const {
    voiceReview,
    onVoiceReviewChange,
    recordTypeLabels,
    voiceFeedKinds,
    voiceFeedKindLabels,
    todayValue,
    speechConfirmationMode,
    onUpdateVoiceReviewText,
    onUpdateVoiceReviewParam,
    onChangeSpeechConfirmationMode,
    onConfirmVoiceReview,
    onClose,
    onStopTouchMove
  } = props

  const parsed = voiceReview.parsed

  return (
    <View className='editor-mask'>
      <View className='modal-backdrop' catchMove />
      <View className='baby-editor voice-review-panel' onTouchMove={onStopTouchMove}>
        <Text className='editor-title'>确认语音记录</Text>
        <ScrollView className='voice-review-scroll' scrollY enableFlex showScrollbar={false}>
          <Text className='voice-vocabulary-hint'>
            请确认解析后的类型、日期和时间；可修改原句重新解析，也可直接调整常用字段。
          </Text>
          <Input
            className='voice-review-input'
            value={voiceReview.text}
            maxlength={160}
            placeholder='请修改识别文字'
            placeholderClass='note-placeholder'
            onInput={(event) => {
              onUpdateVoiceReviewText(String(event.detail.value))
              return event.detail.value
            }}
          />

          {parsed ? (
            <>
              <View className='voice-review-summary'>
                <View className='voice-review-summary-row'>
                  <Text className='voice-review-summary-label'>记录类型</Text>
                  <Text className='voice-review-summary-value'>{recordTypeLabels[parsed.type]}</Text>
                </View>
                {speechCommandReviewFields(parsed).map(field => (
                  <View className='voice-review-summary-row' key={field.key}>
                    <Text className='voice-review-summary-label'>{field.label}</Text>
                    <Text className='voice-review-summary-value'>{field.value}</Text>
                  </View>
                ))}
              </View>

              <View className='voice-review-edit-grid'>
                <Picker
                  mode='date'
                  value={parsed.params.date || todayValue()}
                  onChange={(event) => onUpdateVoiceReviewParam('date', String(event.detail.value))}
                >
                  <View className='voice-review-edit-field'>
                    <Text className='voice-review-edit-label'>调整日期</Text>
                    <Text>{parsed.params.date || '选择日期'} ›</Text>
                  </View>
                </Picker>
                <Picker
                  mode='time'
                  value={parsed.params.time || currentTimeValue()}
                  onChange={(event) => onUpdateVoiceReviewParam('time', String(event.detail.value))}
                >
                  <View className='voice-review-edit-field'>
                    <Text className='voice-review-edit-label'>调整时间</Text>
                    <Text>{parsed.params.time || '选择时间'} ›</Text>
                  </View>
                </Picker>
                {parsed.type === 'feed' ? (
                  <Picker
                    mode='selector'
                    range={voiceFeedKindLabels}
                    value={Math.max(0, voiceFeedKinds.indexOf(parsed.params.tab))}
                    onChange={(event) => onUpdateVoiceReviewParam('tab', voiceFeedKinds[Number(event.detail.value)] || 'formula')}
                  >
                    <View className='voice-review-edit-field'>
                      <Text className='voice-review-edit-label'>喂养方式</Text>
                      <Text>{feedKindLabel(parsed.params.tab)} ›</Text>
                    </View>
                  </Picker>
                ) : null}
                {parsed.type === 'feed' && parsed.params.tab !== 'breast' ? (
                  <View className='voice-review-edit-field voice-review-edit-field--input'>
                    <Text className='voice-review-edit-label'>奶量</Text>
                    <Input
                      type='digit'
                      value={parsed.params.amountMl || ''}
                      placeholder='mL'
                      onInput={(event) => {
                        onUpdateVoiceReviewParam('amountMl', String(event.detail.value))
                        return event.detail.value
                      }}
                    />
                  </View>
                ) : null}
              </View>
            </>
          ) : (
            <View className='voice-review-warning'>
              暂时无法判断记录类型，请修改上方文字，例如“昨天8点母乳瓶喂80毫升”。
            </View>
          )}

          <Text className='voice-review-correction-title'>以后识别成功后</Text>
          <View className='voice-confirmation-mode'>
            <View
              className={`voice-confirmation-mode-item ${speechConfirmationMode === 'confirm' ? 'voice-confirmation-mode-item--active' : ''}`}
              onClick={() => onChangeSpeechConfirmationMode('confirm')}
            >
              <Text className='voice-confirmation-mode-title'>每次弹窗确认</Text>
              <Text className='voice-confirmation-mode-desc'>适合优先保证准确</Text>
            </View>
            <View
              className={`voice-confirmation-mode-item ${speechConfirmationMode === 'direct' ? 'voice-confirmation-mode-item--active' : ''}`}
              onClick={() => onChangeSpeechConfirmationMode('direct')}
            >
              <Text className='voice-confirmation-mode-title'>直接跳转页面</Text>
              <Text className='voice-confirmation-mode-desc'>解析失败时仍会弹窗</Text>
            </View>
          </View>

          <Text className='voice-review-correction-title'>可选：添加同音词纠错</Text>
          <View className='voice-review-correction'>
            <Input
              className='voice-review-word'
              value={voiceReview.correctionFrom}
              placeholder='误识别词'
              placeholderClass='note-placeholder'
              maxlength={20}
              onInput={(event) => {
                onVoiceReviewChange({ ...voiceReview, correctionFrom: String(event.detail.value) })
                return event.detail.value
              }}
            />
            <Text className='voice-review-arrow'>→</Text>
            <Input
              className='voice-review-word'
              value={voiceReview.correctionTo}
              placeholder='正确词'
              placeholderClass='note-placeholder'
              maxlength={20}
              onInput={(event) => {
                onVoiceReviewChange({ ...voiceReview, correctionTo: String(event.detail.value) })
                return event.detail.value
              }}
            />
          </View>
          <Text className='voice-review-meta'>
            {voiceReview.provider ? `服务：${voiceReview.provider}` : ''}{voiceReview.requestId ? ` · ${voiceReview.requestId}` : ''}
          </Text>
        </ScrollView>
        <View className='editor-actions voice-review-actions'>
          <View className='editor-btn editor-btn--ghost' onClick={onClose}>取消</View>
          <View className='editor-btn' onClick={onConfirmVoiceReview}>确认填写</View>
        </View>
      </View>
    </View>
  )
}

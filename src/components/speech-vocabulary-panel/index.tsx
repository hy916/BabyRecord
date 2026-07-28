import { Switch, Text, Textarea, View } from '@tarojs/components'

export interface SpeechVocabularyPanelProps {
  /** 识别后确认模式：'confirm' 每次弹窗确认 / 'direct' 直接跳转新增页面 */
  speechConfirmationMode: 'confirm' | 'direct'
  /** 切换确认模式（对应 Index 的 changeSpeechConfirmationMode） */
  onChangeSpeechConfirmationMode: (mode: 'confirm' | 'direct') => void
  /** 自定义词库草稿文本 */
  speechVocabularyDraft: string
  /** 更新草稿（对应 Index 的 setSpeechVocabularyDraft） */
  onSpeechVocabularyDraftChange: (text: string) => void
  /** 返回设置（回到宝宝编辑弹层的设置 tab） */
  returnToSettings: () => void
  /** 关闭面板（对应 Index 的 setShowSpeechVocabularyPanel(false)） */
  onClose: () => void
  /** 保存词库（对应 Index 的 saveSpeechVocabularyDraft） */
  onSave: () => void
  /** 阻止面板内滚动穿透到首页（对应 Index 的 stopModalTouchMove） */
  onStopTouchMove: (event: any) => void
}

/**
 * 语音偏好弹层。配置语音识别后是否弹窗确认，以及自定义同音词纠错词库。
 * 状态与处理逻辑全部保留在首页 Index，本组件只负责渲染。
 */
export default function SpeechVocabularyPanel (props: SpeechVocabularyPanelProps) {
  const {
    speechConfirmationMode,
    onChangeSpeechConfirmationMode,
    speechVocabularyDraft,
    onSpeechVocabularyDraftChange,
    returnToSettings,
    onClose,
    onSave,
    onStopTouchMove
  } = props

  return (
    <View className='editor-mask'>
      <View className='modal-backdrop' catchMove />
      <View className='baby-editor voice-vocabulary-panel' onTouchMove={onStopTouchMove}>
        <Text className='editor-title'>语音偏好</Text>
        <View className='voice-preference-confirmation'>
          <View className='settings-text-wrap'>
            <Text className='voice-preference-title'>识别后确认</Text>
            <Text className='settings-subtext'>{speechConfirmationMode === 'confirm' ? '每次弹窗确认' : '直接跳转新增页面'}</Text>
          </View>
          <Switch
            checked={speechConfirmationMode === 'confirm'}
            color='#f75b9c'
            onChange={(event) => onChangeSpeechConfirmationMode(event.detail.value ? 'confirm' : 'direct')}
          />
        </View>
        <Text className='voice-preference-section-title'>自定义词库</Text>
        <Text className='voice-vocabulary-hint'>已预置常用纠错词；每行可填写“误识别=正确词”，例如：医生菌=益生菌</Text>
        <Textarea
          className='voice-vocabulary-input'
          value={speechVocabularyDraft}
          maxlength={600}
          placeholder='医生菌=益生菌\n维生素阿弟=维生素AD'
          placeholderClass='note-placeholder'
          onInput={event => {
            onSpeechVocabularyDraftChange(String(event.detail.value))
            return event.detail.value
          }}
        />
        <View className='editor-actions editor-actions--three'>
          <View className='editor-btn editor-btn--ghost' onClick={returnToSettings}>返回设置</View>
          <View className='editor-btn editor-btn--ghost' onClick={onClose}>取消</View>
          <View className='editor-btn' onClick={onSave}>保存</View>
        </View>
      </View>
    </View>
  )
}

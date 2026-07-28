import { Button, Image, Input, Picker, ScrollView, Text, View } from '@tarojs/components'
import { Tabs } from '../../components/ui'
import { currentTimeValue } from '../../utils/records'
import { appIcons } from '../../utils/icons'
import type { BabyInfo } from '../../utils/baby'

export interface BabyEditorProps {
  draft: BabyInfo
  onDraftChange: (next: BabyInfo) => void
  editorTab: 'profile' | 'settings'
  onEditorTabChange: (tab: 'profile' | 'settings') => void
  useCustomCaregiverRole: boolean
  onUseCustomCaregiverRoleChange: (value: boolean) => void
  genders: BabyInfo['gender'][]
  gestationalWeekOptions: string[]
  gestationalDayOptions: string[]
  deliveryTypes: BabyInfo['deliveryType'][]
  caregiverRoles: string[]
  todayValue: () => string
  onClose: () => void
  onSave: () => void
  onClearCache: () => void
  onOpenFamilyPanel: () => void
  onOpenReminderPanel: () => void
  onOpenSpeechVocabularyPanel: () => void
  onOpenDataPanel: () => void
  onOpenDiagnosticsPanel: () => void
  /** 阻止面板内滚动穿透到首页（对应 Index 的 stopModalTouchMove） */
  onStopTouchMove: (event?: any) => void
}

export default function BabyEditor (props: BabyEditorProps) {
  const {
    draft, onDraftChange, editorTab, onEditorTabChange, useCustomCaregiverRole,
    onUseCustomCaregiverRoleChange, genders, gestationalWeekOptions, gestationalDayOptions,
    deliveryTypes, caregiverRoles, todayValue, onClose, onSave, onClearCache,
    onOpenFamilyPanel, onOpenReminderPanel, onOpenSpeechVocabularyPanel, onOpenDataPanel,
    onOpenDiagnosticsPanel, onStopTouchMove
  } = props

  return (
    <View className='editor-mask'>
      <View className='modal-backdrop' catchMove />
      <View className='baby-editor' onTouchMove={onStopTouchMove}>
        <Tabs
          items={[
            { key: 'profile', label: '宝宝信息' },
            { key: 'settings', label: '设置' }
          ]}
          active={editorTab}
          onChange={(key) => onEditorTabChange(key as 'profile' | 'settings')}
        />
        {editorTab === 'profile' ? (
          <ScrollView className='editor-tab-content' scrollY enableFlex showScrollbar={false} onTouchMove={onStopTouchMove}>
            <View className='editor-row'>
              <Text className='editor-label'><Text className='required-star'>*</Text>宝宝姓名</Text>
              <Input
                className='editor-input'
                value={draft.name}
                maxlength={12}
                placeholder='请输入宝宝姓名'
                placeholderClass='note-placeholder'
                onInput={(event: any) => {
                  onDraftChange({ ...draft, name: String(event.detail.value) })
                  return event.detail.value
                }}
              />
            </View>
            <View className='editor-row'>
              <Text className='editor-label'>宝宝性别</Text>
              <Picker
                mode='selector'
                range={genders}
                value={Math.max(0, genders.indexOf(draft.gender))}
                onChange={(event: any) => onDraftChange({ ...draft, gender: genders[Number(event.detail.value)] })}
              >
                <View className={`editor-picker ${!draft.gender ? 'editor-picker--placeholder' : ''}`}>
                  {draft.gender || '请选择'}<Text className='editor-chevron'>›</Text>
                </View>
              </Picker>
            </View>
            <View className='editor-row'>
              <Text className='editor-label'><Text className='required-star'>*</Text>出生日期</Text>
              <View className={`birth-datetime-picker ${!draft.birthday ? 'birth-datetime-picker--placeholder' : ''}`}>
                <Picker
                  mode='date'
                  value={draft.birthday || todayValue()}
                  end={todayValue()}
                  onChange={(event: any) => onDraftChange({ ...draft, birthday: String(event.detail.value) })}
                >
                  <View className='birth-datetime-picker__date'>
                    {draft.birthday || '请选择日期'}
                  </View>
                </Picker>
                <View className='birth-datetime-picker__divider' />
                <Picker
                  mode='time'
                  value={draft.birthTime || currentTimeValue()}
                  onChange={(event: any) => onDraftChange({ ...draft, birthTime: String(event.detail.value) })}
                >
                  <View className='birth-datetime-picker__time'>
                    {draft.birthTime || '请选择时间'}
                  </View>
                </Picker>
                <Text className='birth-datetime-picker__chevron'>›</Text>
              </View>
            </View>
            <View className='editor-row'>
              <Text className='editor-label'>出生体重</Text>
              <View className='editor-input-wrap'>
                <Input
                  className='editor-input editor-input--short'
                  type='digit'
                  value={draft.birthWeight}
                  placeholder='请输入体重'
                  placeholderClass='note-placeholder'
                  onInput={(event: any) => {
                    onDraftChange({ ...draft, birthWeight: String(event.detail.value) })
                    return event.detail.value
                  }}
                />
                <Text className='editor-unit'>g</Text>
              </View>
            </View>
            <View className='editor-row'>
              <Text className='editor-label'>出生身长</Text>
              <View className='editor-input-wrap'>
                <Input
                  className='editor-input editor-input--short'
                  type='digit'
                  value={draft.birthLength}
                  placeholder='请输入身长'
                  placeholderClass='note-placeholder'
                  onInput={(event: any) => {
                    onDraftChange({ ...draft, birthLength: String(event.detail.value) })
                    return event.detail.value
                  }}
                />
                <Text className='editor-unit'>cm</Text>
              </View>
            </View>
            <View className='editor-row'>
              <Text className='editor-label'>出生孕周</Text>
              <Picker
                mode='multiSelector'
                range={[gestationalWeekOptions, gestationalDayOptions]}
                value={[
                  Math.max(0, gestationalWeekOptions.indexOf(draft.gestationalWeeks)),
                  Math.max(0, gestationalDayOptions.indexOf(draft.gestationalDays))
                ]}
                onChange={(event: any) => {
                  const [weekIndex, dayIndex] = event.detail.value as number[]
                  onDraftChange({
                    ...draft,
                    gestationalWeeks: gestationalWeekOptions[weekIndex],
                    gestationalDays: gestationalDayOptions[dayIndex]
                  })
                }}
              >
                <View className={`editor-picker ${!(draft.gestationalWeeks && draft.gestationalDays) ? 'editor-picker--placeholder' : ''}`}>
                  {draft.gestationalWeeks && draft.gestationalDays ? `孕${draft.gestationalWeeks}+${draft.gestationalDays}` : '请选择'}
                  <Text className='editor-chevron'>›</Text>
                </View>
              </Picker>
            </View>
            <View className='editor-row'>
              <Text className='editor-label'>分娩方式</Text>
              <Picker
                mode='selector'
                range={deliveryTypes}
                value={Math.max(0, deliveryTypes.indexOf(draft.deliveryType))}
                onChange={(event: any) => onDraftChange({ ...draft, deliveryType: deliveryTypes[Number(event.detail.value)] })}
              >
                <View className={`editor-picker ${!draft.deliveryType ? 'editor-picker--placeholder' : ''}`}>
                  {draft.deliveryType || '请选择'}<Text className='editor-chevron'>›</Text>
                </View>
              </Picker>
            </View>
            <View className='editor-row editor-row--relation'>
              <Text className='editor-label'>你是宝宝的</Text>
              <View className='relation-controls'>
                <Picker
                  mode='selector'
                  range={caregiverRoles}
                  value={useCustomCaregiverRole ? caregiverRoles.indexOf('其他') : Math.max(0, caregiverRoles.indexOf(draft.caregiverRole))}
                  onChange={(event: any) => {
                    const role = caregiverRoles[Number(event.detail.value)]
                    onUseCustomCaregiverRoleChange(role === '其他')
                    onDraftChange({ ...draft, caregiverRole: role === '其他' ? '' : role })
                  }}
                >
                  <View className={`editor-picker editor-picker--relation ${!draft.caregiverRole && !useCustomCaregiverRole ? 'editor-picker--placeholder' : ''}`}>
                    {useCustomCaregiverRole ? '其他' : draft.caregiverRole || '请选择'}<Text className='editor-chevron'>›</Text>
                  </View>
                </Picker>
                {useCustomCaregiverRole ? (
                  <Input
                    className='editor-input editor-input--relation'
                    value={draft.caregiverRole}
                    maxlength={8}
                    placeholder='如姑姑'
                    placeholderClass='note-placeholder'
                    onInput={(event: any) => {
                      onDraftChange({ ...draft, caregiverRole: String(event.detail.value) })
                      return event.detail.value
                    }}
                  />
                ) : null}
              </View>
            </View>
          </ScrollView>
        ) : (
          <ScrollView className='editor-tab-content' scrollY enableFlex showScrollbar={false} onTouchMove={onStopTouchMove}>
            <View className='settings-row' onClick={onOpenFamilyPanel}>
              <Image className='settings-icon settings-icon--image' src={appIcons.family} mode='aspectFit' />
              <Text className='settings-text'>家庭记录</Text>
              <Text className='settings-chevron'>›</Text>
            </View>
            <View className='settings-row' onClick={onOpenReminderPanel}>
              <Image className='settings-icon settings-icon--image' src={appIcons.reminder} mode='aspectFit' />
              <Text className='settings-text'>提醒功能</Text>
              <Text className='settings-chevron'>›</Text>
            </View>
            <View className='settings-row' onClick={onOpenSpeechVocabularyPanel}>
              <Image className='settings-icon settings-icon--image' src={appIcons.voice} mode='aspectFit' />
              <Text className='settings-text'>语音偏好</Text>
              <Text className='settings-chevron'>›</Text>
            </View>
            <View className='settings-row' onClick={onOpenDataPanel}>
              <Image className='settings-icon settings-icon--image' src={appIcons.data} mode='aspectFit' />
              <Text className='settings-text'>数据迁移</Text>
              <Text className='settings-chevron'>›</Text>
            </View>
            <Button className='settings-row' openType='contact'>
              <Image className='settings-icon settings-icon--image' src={appIcons.service} mode='aspectFit' />
              <Text className='settings-text'>联系客服</Text>
              <Text className='settings-chevron'>›</Text>
            </Button>
            <View className='settings-row' onClick={onOpenDiagnosticsPanel}>
              <Image className='settings-icon settings-icon--image' src={appIcons.family} mode='aspectFit' />
              <Text className='settings-text'>诊断日志</Text>
              <Text className='settings-chevron'>›</Text>
            </View>
          </ScrollView>
        )}
        <View className='editor-actions'>
          {editorTab === 'profile' ? (
            <>
              <View className='editor-btn editor-btn--ghost' onClick={onClose}>取消</View>
              <View className='editor-btn' onClick={onSave}>保存</View>
            </>
          ) : (
            <>
              <View className='editor-btn editor-btn--ghost' onClick={onClose}>关闭</View>
              <View className='editor-btn editor-btn--danger' onClick={onClearCache}>清除所有数据</View>
            </>
          )}
        </View>
      </View>
    </View>
  )
}

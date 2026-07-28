import { Input, Picker, ScrollView, Switch, Text, View } from '@tarojs/components'
import { formatDateLabel, type RecordType } from '../../utils/records'
import type { OneTimeReminder, OneTimeReminderDraft, ReminderSettings } from '../../utils/reminder'

export interface ReminderPanelProps {
  /** 提醒草稿（来自 Index 的 reminderDraft state） */
  reminderDraft: ReminderSettings
  onReminderDraftChange: (next: ReminderSettings) => void
  /** 当前打开的时间管理面板类型（null 表示未打开） */
  reminderManagerType: OneTimeReminder['type'] | null
  onCloseManager: () => void
  /** 一次性提醒编辑草稿（null 表示未打开） */
  oneTimeReminderDraft: OneTimeReminderDraft | null
  onOneTimeReminderDraftChange: (next: OneTimeReminderDraft | null) => void
  /** 已保存的一次性提醒列表（来自 reminderSettings.oneTimeReminders） */
  managedOneTimeReminders: OneTimeReminder[]
  recordTypeLabels: Record<RecordType, string>
  reminderRecordTypes: OneTimeReminder['type'][]
  /** Index 的 oneTimeReminderDraftFrom，把云端提醒转成编辑草稿 */
  buildOneTimeReminderDraft: (reminder: OneTimeReminder) => OneTimeReminderDraft
  onToggleItem: (type: OneTimeReminder['type']) => void
  onOpenTimeManager: (type: OneTimeReminder['type']) => void
  onReturnToSettings: () => void
  onClose: () => void
  onSave: () => void
  onUpdateTime: (type: OneTimeReminder['type'], time: string) => void
  onRetry: (reminder: OneTimeReminder) => void
  onAddOneTime: (type: OneTimeReminder['type']) => void
  onRemoveOneTime: () => void
  onSaveOneTime: () => void
  /** 阻止面板内滚动穿透到首页（对应 Index 的 stopModalTouchMove） */
  onStopTouchMove: (event?: any) => void
}

export default function ReminderPanel (props: ReminderPanelProps) {
  const {
    reminderDraft, onReminderDraftChange, reminderManagerType, onCloseManager,
    oneTimeReminderDraft, onOneTimeReminderDraftChange, managedOneTimeReminders,
    recordTypeLabels, reminderRecordTypes, buildOneTimeReminderDraft,
    onToggleItem, onOpenTimeManager, onReturnToSettings, onClose, onSave,
    onUpdateTime, onRetry, onAddOneTime, onRemoveOneTime, onSaveOneTime, onStopTouchMove
  } = props

  return (
    <>
      <View className='editor-mask'>
        <View className='modal-backdrop' catchMove />
        <View className='reminder-panel' onTouchMove={onStopTouchMove}>
          <Text className='editor-title'>订阅消息提醒</Text>
          <ScrollView className='reminder-scroll' scrollY enableFlex showScrollbar={false} onTouchMove={onStopTouchMove}>
            <View className='reminder-hero'>
              <View>
                <Text className='reminder-kicker'>微信订阅消息</Text>
                <Text className='reminder-title'>{reminderDraft.enabled ? '已开启' : '未开启'}</Text>
              </View>
              <Switch
                checked={reminderDraft.enabled}
                color='#f75b9c'
                onChange={(event: any) => onReminderDraftChange({ ...reminderDraft, enabled: Boolean(event.detail.value) })}
              />
            </View>

            <View className='reminder-items'>
              <Text className='reminder-section-title'>提醒项目</Text>
              <View className='reminder-item-list'>
                {reminderRecordTypes.map(type => (
                  <View
                    key={type}
                    className={`reminder-item-card ${reminderDraft.items[type] ? 'reminder-item-card--active' : ''} ${!reminderDraft.enabled ? 'reminder-item-card--disabled' : ''}`}
                  >
                    <View className='reminder-item-main' onClick={() => reminderDraft.enabled && onToggleItem(type)}>
                      <Text className='reminder-item-name'>{recordTypeLabels[type]}</Text>
                      <Text className='reminder-item-status'>{reminderDraft.items[type] ? reminderDraft.subscriptionTypes?.[type] ? '本次已授权' : '待授权' : '未选择'}</Text>
                    </View>
                    <View
                      className={`reminder-time ${(!reminderDraft.enabled || !reminderDraft.items[type]) ? 'reminder-time--disabled' : ''}`}
                      onClick={() => reminderDraft.items[type] && onOpenTimeManager(type)}
                    >
                      <Text>{reminderDraft.times[type] || reminderDraft.time}</Text>
                      <Text className='editor-chevron'>›</Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>

            <Text className='reminder-tip'>点击项目右侧时间，可管理每日提醒和该项目的一次性提醒。发送成功后会消耗对应项目的本次授权，保存开启状态即可续订。</Text>
          </ScrollView>

          <View className='editor-actions editor-actions--three'>
            <View className='editor-btn editor-btn--ghost' onClick={onReturnToSettings}>返回设置</View>
            <View className='editor-btn editor-btn--ghost' onClick={onClose}>取消</View>
            <View className='editor-btn' onClick={onSave}>保存</View>
          </View>
        </View>
      </View>

      {reminderManagerType && (
        <View className='editor-mask'>
          <View className='modal-backdrop' catchMove />
          <View className='baby-editor reminder-time-manager' onTouchMove={onStopTouchMove}>
            <Text className='editor-title'>{recordTypeLabels[reminderManagerType]}提醒</Text>
            <ScrollView className='editor-tab-content reminder-time-manager-content' scrollY enableFlex showScrollbar={false} onTouchMove={onStopTouchMove}>
              <View className='editor-row'>
                <Text className='editor-label'>每日提醒时间</Text>
                <Picker
                  mode='time'
                  value={reminderDraft.times[reminderManagerType] || reminderDraft.time}
                  onChange={event => onUpdateTime(reminderManagerType, String(event.detail.value))}
                >
                  <View className='editor-picker'>
                    <Text>{reminderDraft.times[reminderManagerType] || reminderDraft.time}</Text>
                    <Text className='editor-chevron'>›</Text>
                  </View>
                </Picker>
              </View>
              <View className='reminder-time-manager-section'>
                <Text className='reminder-section-title'>一次性提醒</Text>
                {managedOneTimeReminders.filter(item => item.type === reminderManagerType).length > 0 ? (
                  <View className='one-time-reminder-list'>
                    {managedOneTimeReminders.filter(item => item.type === reminderManagerType).map(reminder => {
                      const reminderDraftValue = buildOneTimeReminderDraft(reminder)
                      return (
                        <View key={reminder.id} className='one-time-reminder-row' onClick={() => onOneTimeReminderDraftChange(reminderDraftValue)}>
                          <View className='one-time-reminder-main'>
                            <Text className='one-time-reminder-title'>{reminder.title}</Text>
                            <Text className='one-time-reminder-meta'>{formatDateLabel(reminderDraftValue.date)} {reminderDraftValue.time} · {reminder.status === 'sent' ? '已发送' : reminder.status === 'failed' ? `发送失败${reminder.failureReason ? `：${reminder.failureReason}` : ''}` : '待发送'}</Text>
                          </View>
                          {reminder.status === 'failed' ? <Text className='one-time-reminder-retry' onClick={event => { event.stopPropagation(); void onRetry(reminder) }}>重试</Text> : <Text className='editor-chevron'>›</Text>}
                        </View>
                      )
                    })}
                  </View>
                ) : (
                  <Text className='one-time-reminder-empty'>还没有一次性提醒。</Text>
                )}
                <View className='reminder-time-manager-add' onClick={() => onAddOneTime(reminderManagerType)}>新增一次性提醒</View>
              </View>
            </ScrollView>
            <View className='editor-actions reminder-time-manager-actions'>
              <View className='editor-btn editor-btn--ghost' onClick={onCloseManager}>完成</View>
            </View>
          </View>
        </View>
      )}

      {oneTimeReminderDraft && (
        <View className='editor-mask'>
          <View className='modal-backdrop' catchMove />
          <View className='baby-editor one-time-reminder-editor' onTouchMove={onStopTouchMove}>
            <Text className='editor-title'>{oneTimeReminderDraft.id ? '编辑一次性提醒' : '新增文字提醒'}</Text>
            <View className='editor-row'>
              <Text className='editor-label'>提醒类型</Text>
              <Text className='one-time-reminder-type'>{recordTypeLabels[oneTimeReminderDraft.type]}</Text>
            </View>
            <View className='editor-row'>
              <Text className='editor-label'>提醒内容</Text>
              <Input
                className='editor-input'
                value={oneTimeReminderDraft.title}
                maxlength={20}
                placeholder={oneTimeReminderDraft.type === 'feed' ? '下一次喂奶' : '按时用药'}
                placeholderClass='note-placeholder'
                onInput={(event: any) => {
                  const value = String(event.detail.value)
                  onOneTimeReminderDraftChange({ ...oneTimeReminderDraft, title: value })
                  return value
                }}
              />
            </View>
            <View className='editor-row'>
              <Text className='editor-label'>提醒日期</Text>
              <Picker
                mode='date'
                value={oneTimeReminderDraft.date}
                onChange={event => onOneTimeReminderDraftChange({ ...oneTimeReminderDraft, date: String(event.detail.value) })}
              >
                <View className='editor-picker'>
                  <Text>{oneTimeReminderDraft.date}</Text>
                  <Text className='editor-chevron'>›</Text>
                </View>
              </Picker>
            </View>
            <View className='editor-row'>
              <Text className='editor-label'>提醒时间</Text>
              <Picker
                mode='time'
                value={oneTimeReminderDraft.time}
                onChange={event => onOneTimeReminderDraftChange({ ...oneTimeReminderDraft, time: String(event.detail.value) })}
              >
                <View className='editor-picker'>
                  <Text>{oneTimeReminderDraft.time}</Text>
                  <Text className='editor-chevron'>›</Text>
                </View>
              </Picker>
            </View>
            <View className={`editor-actions one-time-reminder-editor-actions ${oneTimeReminderDraft.id ? 'one-time-reminder-editor-actions--edit' : ''}`}>
              {oneTimeReminderDraft.id && (
                <View className='editor-btn editor-btn--danger' onClick={onRemoveOneTime}>删除</View>
              )}
              <View className='editor-btn editor-btn--ghost' onClick={() => onOneTimeReminderDraftChange(null)}>取消</View>
              <View className='editor-btn' onClick={onSaveOneTime}>保存</View>
            </View>
          </View>
        </View>
      )}
    </>
  )
}

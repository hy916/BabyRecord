import { ScrollView, Text, View } from '@tarojs/components'
import { Tabs } from '../ui'
import { formatActivityTime, type RecordActivity, type RecordType } from '../../utils/records'
import { type SpeechDiagnosticEntry } from '../../utils/speech-diagnostics'

export interface DiagnosticsPanelProps {
  /** 当前 tab：'speech' 语音诊断 / 'activity' 操作日志 */
  diagnosticsTab: 'speech' | 'activity'
  /** 切换 tab（对应 Index 的 changeDiagnosticsTab） */
  onDiagnosticsTabChange: (tab: 'speech' | 'activity') => void
  /** 语音诊断记录（本机最多 30 条） */
  speechDiagnostics: SpeechDiagnosticEntry[]
  /** 记录类型中文标签映射 */
  recordTypeLabels: Record<RecordType, string>
  /** 复制语音诊断 */
  onCopySpeechDiagnostics: () => void
  /** 清空语音诊断 */
  onRemoveSpeechDiagnostics: () => void
  /** 家庭云是否就绪（决定操作日志是否可读） */
  familyCloudReady: boolean
  /** 操作日志加载状态 */
  activityLogLoading: boolean
  /** 操作日志错误文案 */
  activityLogError: string | null
  /** 操作日志条目 */
  activityItems: RecordActivity[]
  /** 当前页（0 起） */
  activityLogPage: number
  /** 各页游标，用于上一页/下一页 */
  activityLogCursors: Array<string | null>
  /** 是否还有下一页 */
  activityLogHasMore: boolean
  /** 加载指定页（对应 Index 的 loadActivityLogPage） */
  loadActivityLogPage: (page: number, cursor: string | null) => void
  /** 返回设置（回到宝宝编辑弹层的设置 tab） */
  returnToSettings: () => void
  /** 关闭面板（对应 Index 的 setShowDiagnosticsPanel(false)） */
  onClose: () => void
  /** 阻止面板内滚动穿透到首页（对应 Index 的 stopModalTouchMove） */
  onStopTouchMove: (event: any) => void
}

/**
 * 诊断日志弹层。展示语音识别完整链路（识别→解析→路由→应用）与家庭成员操作日志。
 * 状态与处理逻辑全部保留在首页 Index，本组件只负责渲染。
 */
export default function DiagnosticsPanel (props: DiagnosticsPanelProps) {
  const {
    diagnosticsTab,
    onDiagnosticsTabChange,
    speechDiagnostics,
    recordTypeLabels,
    onCopySpeechDiagnostics,
    onRemoveSpeechDiagnostics,
    familyCloudReady,
    activityLogLoading,
    activityLogError,
    activityItems,
    activityLogPage,
    activityLogCursors,
    activityLogHasMore,
    loadActivityLogPage,
    returnToSettings,
    onClose,
    onStopTouchMove
  } = props

  return (
    <View className='editor-mask'>
      <View className='modal-backdrop' catchMove />
      <View className='baby-editor activity-log-panel' onTouchMove={onStopTouchMove}>
        <Text className='editor-title'>诊断日志</Text>
        <Tabs
          items={[
            { key: 'activity', label: '操作日志' },
            { key: 'speech', label: '语音诊断' }
          ]}
          active={diagnosticsTab}
          onChange={onDiagnosticsTabChange}
        />
        {diagnosticsTab === 'speech' ? (
          <>
            <Text className='voice-vocabulary-hint'>仅保存在本机，最多保留最近30条；包含识别文字、解析参数、路由和页面实际应用值，不包含录音文件。</Text>
            <ScrollView className='activity-log-scroll' scrollY enableFlex showScrollbar={false} onTouchMove={onStopTouchMove}>
              {speechDiagnostics.length ? speechDiagnostics.map(item => (
                <View className='activity-log-row' key={item.id}>
                  <Text className='activity-log-title'>
                    {item.stage} · {item.type ? recordTypeLabels[item.type as RecordType] || item.type : item.page || '未分类'}
                  </Text>
                  <Text className='activity-log-meta'>
                    {new Date(item.createdAt).toLocaleString()} {item.requestId ? `· ${item.requestId}` : ''}
                  </Text>
                  {item.rawText ? <Text className='activity-log-meta'>原文：{item.rawText}</Text> : null}
                  {item.params ? <Text className='activity-log-meta'>参数：{JSON.stringify(item.params)}</Text> : null}
                  {item.applied ? <Text className='activity-log-meta'>应用：{JSON.stringify(item.applied)}</Text> : null}
                </View>
              )) : (
                <Text className='activity-log-empty'>暂无语音诊断记录。完成一次语音识别并确认后，这里会显示完整链路。</Text>
              )}
            </ScrollView>
            <View className='editor-actions editor-actions--three'>
              <View className='editor-btn editor-btn--ghost' onClick={onCopySpeechDiagnostics}>复制</View>
              <View className='editor-btn editor-btn--danger' onClick={onRemoveSpeechDiagnostics}>清空</View>
              <View className='editor-btn' onClick={onClose}>关闭</View>
            </View>
          </>
        ) : (
          <>
            <ScrollView className='activity-log-scroll' scrollY enableFlex showScrollbar={false} onTouchMove={onStopTouchMove}>
              {!familyCloudReady ? <Text className='activity-log-empty'>加入并同步家庭后，可查看成员的新增、修改和删除记录。</Text> : activityLogLoading ? <Text className='activity-log-empty'>正在读取操作日志...</Text> : activityLogError ? <Text className='activity-log-empty'>{activityLogError}</Text> : activityItems.length ? activityItems.map(activity => <View className='activity-log-row' key={activity.id}><View><Text className='activity-log-title'>{activity.actorRole || activity.actorName} {activity.action === 'create' ? '新增了' : activity.action === 'update' ? '修改了' : '删除了'} {activity.title}</Text><Text className='activity-log-meta'>{formatActivityTime(activity.createdAt)} · {activity.detail}</Text></View></View>) : <Text className='activity-log-empty'>暂无操作日志。</Text>}
            </ScrollView>
            {familyCloudReady ? <View className='activity-log-pagination'><Text className={activityLogPage === 0 || activityLogLoading ? 'activity-log-page-btn activity-log-page-btn--disabled' : 'activity-log-page-btn'} onClick={() => activityLogPage > 0 && !activityLogLoading && void loadActivityLogPage(activityLogPage - 1, activityLogCursors[activityLogPage - 1] || null)}>上一页</Text><Text className='activity-log-page-num'>第 {activityLogPage + 1} 页</Text><Text className={activityLogHasMore && !activityLogLoading ? 'activity-log-page-btn' : 'activity-log-page-btn activity-log-page-btn--disabled'} onClick={() => activityLogHasMore && !activityLogLoading && void loadActivityLogPage(activityLogPage + 1, activityLogCursors[activityLogPage + 1] || null)}>下一页</Text></View> : null}
            <View className='editor-actions'><View className='editor-btn editor-btn--ghost' onClick={returnToSettings}>返回设置</View><View className='editor-btn editor-btn--ghost' onClick={onClose}>关闭</View></View>
          </>
        )}
      </View>
    </View>
  )
}

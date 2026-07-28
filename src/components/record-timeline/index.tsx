import { Image, Text, View } from '@tarojs/components'
import { BabyRecord, formatDateLabel, RecordType } from '../../utils/records'
import { iconForRecordType, recordIconVisualScale } from '../../utils/icons'
import HomeSkeleton from '../skeleton'

type RecordDisplayMode = 'compact' | 'detail'

interface RecordCardProps {
  record: BabyRecord
  displayMode: RecordDisplayMode
  highlight: boolean
  /** 简约模式下的摘要渲染（来自首页 compactRecordSummary） */
  compactSummary: (record: BabyRecord) => string
  onClick: (record: BabyRecord) => void
}

/** 时间线中单条记录卡片 */
function RecordCard (props: RecordCardProps) {
  const { record, displayMode, highlight, compactSummary, onClick } = props
  return (
    <View
      className={`history-card ${displayMode === 'compact' ? 'history-card--compact' : ''} ${record.note && displayMode === 'detail' ? 'history-card--with-note' : ''} ${highlight ? 'history-card--highlight' : ''}`}
      onClick={() => onClick(record)}
    >
      <Image className='history-icon' style={{ transform: `scale(${recordIconVisualScale[record.type]})` }} src={iconForRecordType(record.type)} mode='aspectFit' />
      <View className='history-main'>
        <Text className='history-title'>{displayMode === 'compact' ? compactSummary(record) : `${record.title} · ${record.detail}`}</Text>
        {record.note && displayMode === 'detail' ? <Text className='history-note'>{record.note}</Text> : null}
      </View>
      <View className='history-meta'>
        <Text className='history-time'>{record.time}</Text>
        {record.authorRole && displayMode === 'detail' ? <Text className='history-author'>{record.authorRole}记录</Text> : null}
      </View>
    </View>
  )
}

interface RecordTimelineProps {
  /** 时间线标题（如「今日喂奶记录」） */
  recordListTitle: string
  /** 当前展示模式 */
  recordDisplayMode: RecordDisplayMode
  onChangeDisplayMode: (mode: RecordDisplayMode) => void
  /** 已分组、已裁剪的可见记录（displayedRecordGroups） */
  groups: Array<{ date: string; records: BabyRecord[] }>
  /** 当前筛选下的全部可见记录（用于空态/加载更多计数） */
  visibleRecords: BabyRecord[]
  /** 已展示记录（用于「剩余 N 条」计数） */
  displayedRecords: BabyRecord[]
  hasMoreRecords: boolean
  /** 云端记录是否就绪（未就绪时显示骨架屏而非空态） */
  familyCloudReady: boolean
  /** 当前选中的记录类型（空态文案用） */
  selectedRecordType: RecordType | null
  emptyRangeLabel: string
  selectedRecordLabel: string
  /** 区间文案（如「今日」），用于「已显示全部 X 记录」 */
  rangeLabel: string
  highlightRecordId: string
  compactSummary: (record: BabyRecord) => string
  onOpenRecord: (record: BabyRecord) => void
  /** 加载更多（调用方负责翻页裁剪） */
  onLoadMore: () => void
}

/**
 * 首页主内容区：时间线 / 记录流。
 * 含记录分组、简约/详细切换、骨架屏/空态、加载更多。
 * 纯展示组件，所有 state 与 handler 留在 Index。
 */
export default function RecordTimeline (props: RecordTimelineProps) {
  const {
    recordListTitle,
    recordDisplayMode,
    onChangeDisplayMode,
    groups,
    visibleRecords,
    displayedRecords,
    hasMoreRecords,
    familyCloudReady,
    selectedRecordType,
    emptyRangeLabel,
    selectedRecordLabel,
    rangeLabel,
    highlightRecordId,
    compactSummary,
    onOpenRecord,
    onLoadMore,
  } = props

  const hasRecords = visibleRecords.length > 0

  return (
    <View>
      <View className='timeline-day'>
        <Text className='dot' />
        <Text className='timeline-title'>{recordListTitle}</Text>
        <View className='record-display-toggle'>
          <View
            className={`record-display-toggle__item ${recordDisplayMode === 'compact' ? 'record-display-toggle__item--active' : ''}`}
            onClick={() => onChangeDisplayMode('compact')}
          >简约</View>
          <View
            className={`record-display-toggle__item ${recordDisplayMode === 'detail' ? 'record-display-toggle__item--active' : ''}`}
            onClick={() => onChangeDisplayMode('detail')}
          >详细</View>
        </View>
      </View>

      {hasRecords ? (
        groups.map(group => (
          <View className='record-day-group' key={group.date}>
            <Text className='record-day-label'>{formatDateLabel(group.date)}</Text>
            {group.records.map(record => (
              <RecordCard
                key={record.id}
                record={record}
                displayMode={recordDisplayMode}
                highlight={highlightRecordId === record.id}
                compactSummary={compactSummary}
                onClick={onOpenRecord}
              />
            ))}
          </View>
        ))
      ) : (
        !familyCloudReady ? (
          <HomeSkeleton />
        ) : (
          <View className='empty-card'>
            <Text className='empty-title'>{selectedRecordType ? `${emptyRangeLabel}还没有${selectedRecordLabel}记录` : `${emptyRangeLabel}还没有记录`}</Text>
            <Text className='empty-desc'>{selectedRecordType ? '可以切换统计卡片查看其他记录' : '从下方选择一个项目开始记录'}</Text>
          </View>
        )
      )}

      {hasRecords ? (
        <Text
          className='all-records'
          onClick={() => hasMoreRecords && onLoadMore()}
        >
          {hasMoreRecords ? `加载更多（剩余${visibleRecords.length - displayedRecords.length}条）` : `已显示全部${rangeLabel}记录`}
        </Text>
      ) : null}
    </View>
  )
}

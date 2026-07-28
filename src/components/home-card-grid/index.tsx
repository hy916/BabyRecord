import { View } from '@tarojs/components'
import { RecordType } from '../../utils/records'
import StatsCard from '../stats-card'

export interface StatCardData {
  title: string
  count: number
  extra: string
  numClass: string
}

interface HomeCardGridProps {
  statCardMap: Record<RecordType, StatCardData>
  primaryStatTypes: RecordType[]
  extraStatTypes: RecordType[]
  selectedRecordType: RecordType | null
  statsExpanded: boolean
  /** 统计卡片列数，同时驱动宫格布局与「展开更多」阈值 */
  quickActionColumns: 3 | 4
  pendingSyncCount: number
  syncingRecords: boolean
  recordCloudError: string
  familyCloudReady: boolean
  onToggleStatCard: (type: RecordType) => void
  onToggleExpand: () => void
  onOpenReport: () => void
  onRetrySync: () => void
}

/**
 * 首页「卡片宫格」展示组件：统计卡片主区 + 展开区 + 操作行（展开更多 / 报表 / 同步）。
 * 数据由 Index 用 records + statRange + quickActionColumns 计算后下传，组件仅渲染。
 */
export default function HomeCardGrid ({
  statCardMap,
  primaryStatTypes,
  extraStatTypes,
  selectedRecordType,
  statsExpanded,
  quickActionColumns,
  pendingSyncCount,
  syncingRecords,
  recordCloudError,
  familyCloudReady,
  onToggleStatCard,
  onToggleExpand,
  onOpenReport,
  onRetrySync
}: HomeCardGridProps) {
  return (
    <View className='stats'>
      <View className={`stats-grid stats-grid--${quickActionColumns}`}>
        {primaryStatTypes.map(type => {
          const config = statCardMap[type]
          return (
            <StatsCard
              key={type}
              title={config.title}
              count={config.count}
              extra={config.extra}
              numClass={config.numClass}
              active={selectedRecordType === type}
              onClick={() => onToggleStatCard(type)}
            />
          )
        })}
      </View>
      {extraStatTypes.length > 0 ? (
        <View className={`stats-extra ${statsExpanded ? 'stats-extra--expanded' : 'stats-extra--collapsed'}`}>
          <View className={`stats-extra-grid stats-extra-grid--${quickActionColumns}`}>
            {extraStatTypes.map(type => {
              const config = statCardMap[type]
              return (
                <StatsCard
                  key={type}
                  title={config.title}
                  count={config.count}
                  extra={config.extra}
                  numClass={config.numClass}
                  active={selectedRecordType === type}
                  onClick={() => onToggleStatCard(type)}
                />
              )
            })}
          </View>
        </View>
      ) : null}
      <View className='stats-actions'>
        {extraStatTypes.length > 0 ? (
          <>
            <View className='stats-action' onClick={onToggleExpand}>
              {statsExpanded ? '收起' : '展开更多'}
            </View>
            <View className='stats-action-divider' />
          </>
        ) : null}
        <View className='stats-action' onClick={onOpenReport}>
          统计报表
        </View>
        <View className='stats-action-divider' />
        <View
          className={`stats-action stats-action--sync ${pendingSyncCount > 0 ? 'stats-action--sync-pending' : ''}`}
          onClick={onRetrySync}
        >
          {syncingRecords
            ? '正在同步…'
            : recordCloudError
              ? '云端读取失败'
              : pendingSyncCount > 0
                ? `${pendingSyncCount} 条待同步`
                : familyCloudReady
                  ? '已云同步'
                  : '记录仅保存在本机'}
        </View>
      </View>
    </View>
  )
}

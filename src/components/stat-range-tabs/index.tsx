import { View } from '@tarojs/components'
import { StatRange } from '../../utils/records'

interface StatRangeTabsProps {
  /** 当前选中的统计区间 */
  value: StatRange
  /** 可选区间列表（来自首页模块级 statRanges） */
  items: Array<{ key: StatRange; label: string }>
  /** 切换区间；首页会在此同时重置展示数量 */
  onChange: (key: StatRange) => void
}

/**
 * 首页顶部统计区间切换 tabs（今日 / 本周 / 本月 / 全部）。
 * 纯展示组件，逻辑全留在 Index。
 */
export default function StatRangeTabs (props: StatRangeTabsProps) {
  const { value, items, onChange } = props
  return (
    <View className='activity-head'>
      <View className={`stat-range-tabs stat-range-tabs--${value}`}>
        <View className='stat-range-indicator' />
        {items.map(item => (
          <View
            key={item.key}
            className={`stat-range-tab ${value === item.key ? 'stat-range-tab--active' : ''}`}
            onClick={() => onChange(item.key)}
          >
            {item.label}
          </View>
        ))}
      </View>
    </View>
  )
}

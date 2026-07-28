import { Text, View } from '@tarojs/components'

type StatsCardProps = {
  title: string
  count: number | string
  extra: string
  numClass?: string
  active?: boolean
  onClick?: () => void
}

/**
 * 首页统计卡片（单条）。从首页巨石文件中抽离的纯展示组件，
 * 消除 primary/extra 两组统计卡片的重复渲染逻辑。
 */
export default function StatsCard ({ title, count, extra, numClass, active, onClick }: StatsCardProps) {
  return (
    <View
      className={`stat-card ${active ? 'stat-card--active' : ''}`}
      onClick={onClick}
    >
      <Text className='stat-title'>{title}</Text>
      <Text className={`stat-num ${numClass || ''}`}>{count}<Text className='stat-unit'>次</Text></Text>
      <Text className='stat-extra'>{extra}</Text>
    </View>
  )
}

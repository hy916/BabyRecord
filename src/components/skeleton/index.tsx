import { View } from '@tarojs/components'
import './index.scss'

type HomeSkeletonProps = {
  lines?: number
}

/**
 * 首页时间线骨架屏。冷启动且无本地/云端记录时，替代突兀的空态文案，
 * 用动画占位条缓解白屏感。骨架样式在同级 index.scss 的 .skeleton-* 类中。
 */
export default function HomeSkeleton ({ lines = 4 }: HomeSkeletonProps) {
  return (
    <View className='skeleton-timeline'>
      {Array.from({ length: lines }, (_, index) => (
        <View className='skeleton-line' key={index} />
      ))}
    </View>
  )
}

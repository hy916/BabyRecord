import { useShareAppMessage, useShareTimeline } from '@tarojs/taro'

const productShareTitle = '宝宝记录 - 轻松记录宝宝成长日常'

export function useAppShare () {
  useShareAppMessage(() => ({
    title: productShareTitle,
    path: '/pages/index/index'
  }))

  useShareTimeline(() => ({
    title: productShareTitle,
    query: ''
  }))
}

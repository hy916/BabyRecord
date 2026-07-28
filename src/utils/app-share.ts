import { useShareAppMessage, useShareTimeline } from '@tarojs/taro'

const defaultTitle = '宝宝记录 - 轻松记录宝宝成长日常'

type ShareOptions = {
  title?: string
  path?: string
  query?: string
}

/**
 * 统一的小程序分享封装。
 *
 * 在页面组件顶层调用即可启用「转发给朋友」(onShareAppMessage) 与
 * 「分享到朋友圈」(onShareTimeline)。默认分享首页；各页面可传入
 * title/path/query 定制（如报告页分享自身而非首页）。
 */
export function useAppShare (options?: ShareOptions) {
  const title = options?.title ?? defaultTitle
  const path = options?.path ?? '/pages/index/index'
  const query = options?.query ?? ''

  useShareAppMessage(() => ({
    title,
    path
  }))

  useShareTimeline(() => ({
    title,
    query
  }))
}

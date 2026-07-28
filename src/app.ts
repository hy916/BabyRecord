import { PropsWithChildren } from 'react'
import { useLaunch } from '@tarojs/taro'
import { initCloud } from './utils/cloud'
import { setupUpdateManager } from './utils/updateManager'

import './app.scss'

function App({ children }: PropsWithChildren<any>) {
  useLaunch(() => {
    initCloud()
    setupUpdateManager()
  })

  // children 是将要会渲染的页面
  return children
}
  


export default App

import Taro from '@tarojs/taro'

/**
 * 注册微信小程序版本更新检测。
 *
 * 机制说明：
 * - 检测是微信原生能力（wx.getUpdateManager），小程序每次冷启动微信会自动向后台
 *   请求是否有新版本，无需开发者手动触发检查。
 * - 当新版本下载完成后触发 onUpdateReady，此时通过 showModal 弹出更新提示，
 *   用户确认后调用 applyUpdate() 重启并应用新版本（这正是官方推荐的标准做法）。
 *
 * ⚠️ 注意：开发版/体验版没有“版本”概念，无法在本地真机预览中触发该弹窗。
 * 需要在开发者工具的「编译模式」里勾选「下次编译模拟更新」来调试，
 * 或发布到正式版后通过旧版本客户端打开才能验证。
 */
export function setupUpdateManager () {
  if (Taro.getEnv() !== Taro.ENV_TYPE.WEAPP) return

  const updateManager = Taro.getUpdateManager()
  if (!updateManager) return

  updateManager.onCheckForUpdate((res) => {
    // hasUpdate 为 true 时表示微信后台存在可用新版本，客户端会自动开始下载
    console.info('[updateManager] 检查更新结果：', res.hasUpdate ? '有新版本' : '已是最新')
  })

  updateManager.onUpdateReady(() => {
    Taro.showModal({
      title: '更新提示',
      content: '新版本已就绪，是否立即重启应用？',
      confirmText: '立即重启',
      cancelText: '稍后再说',
      success: (res) => {
        if (res.confirm) {
          // 新版本已下载完成，调用 applyUpdate 应用新版本并重启小程序
          updateManager.applyUpdate()
        }
      }
    })
  })

  updateManager.onUpdateFailed(() => {
    // 新版本下载失败，多半是网络问题，提示用户删除小程序后重新打开
    Taro.showModal({
      title: '更新失败',
      content: '新版本下载失败，请检查网络后重试，或在微信中删除小程序后重新打开。',
      showCancel: false,
      confirmText: '我知道了'
    })
  })
}

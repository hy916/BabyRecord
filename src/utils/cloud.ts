import Taro from '@tarojs/taro'

export const cloudEnvId = 'cloud1-d9gaes161e50a04ca'

let cloudInitialized = false

export function isCloudAvailable () {
  return Taro.getEnv() === Taro.ENV_TYPE.WEAPP && Boolean(Taro.cloud)
}

export function initCloud () {
  if (!isCloudAvailable()) return false
  if (!cloudInitialized) {
    Taro.cloud.init({
      env: cloudEnvId,
      traceUser: true
    })
    cloudInitialized = true
  }
  return true
}

export async function callCloudFunction<T> (name: string, data?: Record<string, unknown>): Promise<T> {
  if (!initCloud()) {
    throw new Error('当前环境不支持微信云开发')
  }

  const result = await Taro.cloud.callFunction({
    name,
    data
  })
  return result.result as T
}

export function cloudDatabase () {
  if (!initCloud()) return null
  return Taro.cloud.database()
}

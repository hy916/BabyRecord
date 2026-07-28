import Taro from '@tarojs/taro'

export type SpeechResult = {
  success: boolean
  cancelled?: boolean
  result?: string
  provider?: string
  requestId?: string
  errors?: Array<{ provider: string; error: string }>
  error?: string
}

export type SpeechState = 'idle' | 'recording' | 'processing'

const minRecordingDurationMs = 2000

function isDevtools () {
  try {
    return Taro.getSystemInfoSync().platform === 'devtools'
  } catch {
    return false
  }
}

class SpeechManager {
  private recorderManager = Taro.getRecorderManager()
  private state: SpeechState = 'idle'
  private onStateChange?: (state: SpeechState) => void
  private recordingStartedAt = 0
  private pendingStart?: { resolve: () => void, reject: (error: Error) => void }
  private pendingStop?: (result: SpeechResult) => void
  private cancelRequested = false

  constructor () {
    this.recorderManager.onStart(() => {
      const pending = this.pendingStart
      this.pendingStart = undefined
      pending?.resolve()
    })
    this.recorderManager.onError((err) => {
      const error = new Error(`录音失败: ${err.errMsg || '未知错误'}`)
      const pendingStart = this.pendingStart
      const pendingStop = this.pendingStop
      this.pendingStart = undefined
      this.pendingStop = undefined
      this.cancelRequested = false
      this.setState('idle')
      pendingStart?.reject(error)
      pendingStop?.({ success: false, error: error.message })
    })
    this.recorderManager.onStop((res) => {
      const resolve = this.pendingStop
      this.pendingStop = undefined
      if (this.cancelRequested) {
        this.cancelRequested = false
        resolve?.({ success: false, cancelled: true, error: '录音已取消' })
        return
      }
      if (!resolve) {
        this.setState('idle')
        return
      }

      const duration = typeof res.duration === 'number'
        ? res.duration
        : Date.now() - this.recordingStartedAt
      if (duration < minRecordingDurationMs) {
        this.setState('idle')
        resolve({ success: false, cancelled: true, error: '录音时间过短，已取消' })
        return
      }

      void this.processAudio(res.tempFilePath)
        .then(result => {
          this.setState('idle')
          resolve(result)
        })
        .catch(error => {
          this.setState('idle')
          resolve({ success: false, error: error.message || '语音识别失败' })
        })
    })
  }

  setState(state: SpeechState) {
    this.state = state
    this.onStateChange?.(state)
  }

  on(event: 'stateChange', handler: (state: SpeechState) => void) {
    if (event === 'stateChange') {
      this.onStateChange = handler
    }
  }

  off(event: 'stateChange') {
    if (event === 'stateChange') {
      this.onStateChange = undefined
    }
  }

  getState(): SpeechState {
    return this.state
  }

  async startRecording(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.state !== 'idle') {
        reject(new Error('当前正在录音或处理中'))
        return
      }

      if (isDevtools()) {
        reject(new Error('开发者工具的录音文件无法用于云端识别，请使用真机调试'))
        return
      }

      this.recordingStartedAt = Date.now()
      this.cancelRequested = false
      this.setState('recording')
      this.pendingStart = { resolve, reject }
      try {
        this.recorderManager.start({
          duration: 30000,
          sampleRate: 16000,
          numberOfChannels: 1,
          encodeBitRate: 48000,
          format: 'wav'
        })
      } catch (error) {
        this.pendingStart = undefined
        this.setState('idle')
        reject(error instanceof Error ? error : new Error('录音启动失败'))
      }
    })
  }

  async stopRecording(): Promise<SpeechResult> {
    return new Promise((resolve) => {
      if (this.state !== 'recording') {
        resolve({ success: false, error: '当前未在录音' })
        return
      }

      this.setState('processing')
      this.pendingStop = resolve
      try {
        this.recorderManager.stop()
      } catch (error) {
        this.pendingStop = undefined
        this.setState('idle')
        resolve({ success: false, error: error instanceof Error ? error.message : '录音停止失败' })
      }
    })
  }

  async cancelRecording(): Promise<void> {
    return new Promise((resolve) => {
      if (this.state === 'recording') {
        this.cancelRequested = true
        this.pendingStart?.reject(new Error('录音已取消'))
        this.pendingStart = undefined
        this.recorderManager.stop()
      }
      this.setState('idle')
      resolve()
    })
  }

  private async processAudio(filePath: string): Promise<SpeechResult> {
    let fileID: string | undefined
    try {
      // 优先把录音直接读成 base64 传给云函数（audioBase64 直传），
      // 省掉「小程序上传云存储 → 云函数再下载」这一来一回（约 900ms）。
      // 语音记录都是短句，base64 通常远小于 1MB；若超过阈值（长录音），
      // 回退到 fileID 上传路径，避免 callFunction 请求体过大失败。
      const fs = Taro.getFileSystemManager()
      // readFile 是回调式 API（Taro 不会把对象方法 promise 化），显式包裹 Promise 最稳
      const base64 = await new Promise<string>((resolve, reject) => {
        fs.readFile({
          filePath,
          encoding: 'base64',
          success: (res: any) => resolve(res?.data || ''),
          fail: (err: any) => reject(new Error(err?.errMsg || '读取录音文件失败'))
        })
      })

      let data: Record<string, string>
      if (base64 && base64.length < 1024 * 1024) {
        data = { audioBase64: base64 }
      } else {
        const requestId = `rec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
        const uploadRes = await Taro.cloud.uploadFile({
          cloudPath: `speech-audio/${requestId}.wav`,
          filePath
        })
        fileID = uploadRes.fileID
        data = { fileID }
      }

      const result = await Taro.cloud.callFunction({
        name: 'speech-to-text',
        data
      })

      return result.result as SpeechResult
    } catch (error) {
      const err = error as Error
      return {
        success: false,
        error: err.message || '语音识别失败'
      }
    } finally {
      // 仅清理走 fileID 上传路径的临时文件（audioBase64 直传无需清理）
      if (fileID) {
        Taro.cloud.deleteFile({ fileList: [fileID] }).catch(() => {})
      }
    }
  }
}

export const speechManager = new SpeechManager()

export async function speechToText(
  onStateChange?: (state: SpeechState) => void
): Promise<SpeechResult> {
  if (onStateChange) {
    speechManager.on('stateChange', onStateChange)
  }

  try {
    await speechManager.startRecording()

    return new Promise((resolve) => {
      const handleEnd = () => {
        speechManager.stopRecording().then(resolve)
      }
      handleEnd()
    })
  } catch (error) {
    const err = error as Error
    return { success: false, error: err.message }
  }
}

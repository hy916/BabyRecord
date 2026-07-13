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

const minRecordingDurationMs = 3000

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
      this.setState('recording')

      this.recorderManager.start({
        duration: 60000,
        sampleRate: 16000,
        numberOfChannels: 1,
        encodeBitRate: 48000,
        format: 'wav'
      })

      this.recorderManager.onStart(() => {
        resolve()
      })

      this.recorderManager.onError((err) => {
        this.setState('idle')
        reject(new Error(`录音失败: ${err.errMsg || '未知错误'}`))
      })
    })
  }

  async stopRecording(): Promise<SpeechResult> {
    return new Promise((resolve) => {
      if (this.state !== 'recording') {
        resolve({ success: false, error: '当前未在录音' })
        return
      }

      this.setState('processing')

      this.recorderManager.onStop((res) => {
        const duration = typeof res.duration === 'number'
          ? res.duration
          : Date.now() - this.recordingStartedAt
        if (duration <= minRecordingDurationMs) {
          this.setState('idle')
          resolve({ success: false, cancelled: true, error: '录音时间过短，已取消' })
          return
        }

        this.processAudio(res.tempFilePath)
          .then((result) => {
            this.setState('idle')
            resolve(result)
          })
          .catch((error) => {
            this.setState('idle')
            resolve({ success: false, error: error.message })
          })
      })

      this.recorderManager.stop()
    })
  }

  async cancelRecording(): Promise<void> {
    return new Promise((resolve) => {
      if (this.state === 'recording') {
        this.recorderManager.stop()
      }
      this.setState('idle')
      resolve()
    })
  }

  private async processAudio(filePath: string): Promise<SpeechResult> {
    try {
      const fileData = await Taro.getFileSystemManager().readFileSync(filePath, 'base64')

      const result = await Taro.cloud.callFunction({
        name: 'speech-to-text',
        data: {
          audioBase64: fileData
        }
      })

      return result.result as SpeechResult
    } catch (error) {
      const err = error as Error
      return {
        success: false,
        error: err.message || '语音识别失败'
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

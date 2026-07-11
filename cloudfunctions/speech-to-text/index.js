const cloud = require('wx-server-sdk')
const axios = require('axios')
const crypto = require('crypto')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const env = process.env

function normalizeAudioBase64(audioBase64) {
  return String(audioBase64 || '')
    .replace(/^data:audio\/[^;]+;base64,/, '')
    .replace(/\s/g, '')
}

function createRequestId () {
  return `asr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function getAudioBuffer(audioBase64) {
  return Buffer.from(normalizeAudioBase64(audioBase64), 'base64')
}

function parseWavInfo(buffer) {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    return null
  }

  let offset = 12
  let sampleRate = 16000
  let channels = 1
  let bitsPerSample = 16
  let dataOffset = 44
  let dataSize = buffer.length - 44

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4)
    const chunkSize = buffer.readUInt32LE(offset + 4)
    const chunkDataOffset = offset + 8

    if (chunkId === 'fmt ' && chunkDataOffset + 16 <= buffer.length) {
      channels = buffer.readUInt16LE(chunkDataOffset + 2)
      sampleRate = buffer.readUInt32LE(chunkDataOffset + 4)
      bitsPerSample = buffer.readUInt16LE(chunkDataOffset + 14)
    }

    if (chunkId === 'data') {
      dataOffset = chunkDataOffset
      dataSize = Math.min(chunkSize, buffer.length - chunkDataOffset)
      break
    }

    offset = chunkDataOffset + chunkSize + (chunkSize % 2)
  }

  return {
    format: 'wav',
    sampleRate,
    channels,
    bitsPerSample,
    dataOffset,
    dataSize
  }
}

function getAudioInfo(audioBase64) {
  const buffer = getAudioBuffer(audioBase64)
  const wav = parseWavInfo(buffer)
  if (!wav) {
    return {
      format: 'pcm',
      sampleRate: 16000,
      channels: 1,
      bitsPerSample: 16,
      buffer,
      audioBase64: normalizeAudioBase64(audioBase64),
      pcmBase64: buffer.toString('base64')
    }
  }

  const pcmBuffer = buffer.slice(wav.dataOffset, wav.dataOffset + wav.dataSize)
  return {
    ...wav,
    buffer,
    audioBase64: normalizeAudioBase64(audioBase64),
    pcmBase64: pcmBuffer.toString('base64')
  }
}

async function getXfyunAccessToken(apiKey, secretKey) {
  const timestamp = Date.now()
  const stringToSign = `host:iat-api.xfyun.cn\ndate:${new Date(timestamp).toUTCString()}\nGET /v2/iat HTTP/1.1`
  const hmac = crypto.createHmac('sha256', secretKey)
  hmac.update(stringToSign)
  const signature = hmac.digest('base64')
  const authorization = `api_key="${apiKey}", algorithm="hmac-sha256", headers="host date request-line", signature="${signature}"`
  return { authorization, timestamp }
}

async function recognizeXfyun(audioBase64) {
  const appId = env.XFYUN_APP_ID
  const apiKey = env.XFYUN_API_KEY
  const secretKey = env.XFYUN_SECRET_KEY

  if (!appId || !apiKey || !secretKey) {
    throw new Error('科大讯飞配置未完成')
  }

  const { authorization, timestamp } = await getXfyunAccessToken(apiKey, secretKey)
  const audioInfo = getAudioInfo(audioBase64)
  const url = 'https://iat-api.xfyun.cn/v2/iat'

  const body = {
    common: { app_id: appId },
    business: {
      language: 'zh_cn',
      domain: 'iat',
      accent: 'mandarin',
      vad_eos: 10000
    },
    data: {
      status: 2,
      format: `audio/L16;rate=${audioInfo.sampleRate}`,
      encoding: 'raw',
      audio: audioInfo.pcmBase64
    }
  }

  let result
  try {
    result = await axios.post(url, body, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: authorization,
        Date: new Date(timestamp).toUTCString(),
        Host: 'iat-api.xfyun.cn'
      }
    })
  } catch (error) {
    const detail = error.response?.data?.message || error.response?.data?.desc || error.message
    throw new Error(`科大讯飞请求失败: ${detail}`)
  }

  const data = result.data
  if (data.code !== 0) {
    throw new Error(`科大讯飞识别失败: ${data.message}`)
  }

  return data.data.result.ws.map(w => w.cw.map(c => c.w).join('')).join('')
}

async function getBaiduAccessToken(apiKey, secretKey) {
  const url = 'https://aip.baidubce.com/oauth/2.0/token'
  const result = await axios.post(url, null, {
    params: {
      grant_type: 'client_credentials',
      client_id: apiKey,
      client_secret: secretKey
    }
  })
  return result.data.access_token
}

async function recognizeBaidu(audioBase64) {
  const apiKey = env.BAIDU_API_KEY
  const secretKey = env.BAIDU_SECRET_KEY

  if (!apiKey || !secretKey) {
    throw new Error('百度语音配置未完成')
  }

  const token = await getBaiduAccessToken(apiKey, secretKey)
  const url = 'https://vop.baidu.com/server_api'
  const audioInfo = getAudioInfo(audioBase64)
  const format = audioInfo.format === 'wav' ? 'wav' : 'pcm'
  const speech = format === 'wav' ? audioInfo.audioBase64 : audioInfo.pcmBase64
  const len = format === 'wav' ? audioInfo.buffer.length : Buffer.from(audioInfo.pcmBase64, 'base64').length

  const result = await axios.post(url, {
    format,
    rate: audioInfo.sampleRate,
    channel: audioInfo.channels,
    token: token,
    len,
    speech,
    cuid: 'baby-record-miniprogram',
    dev_pid: 1537
  })

  const data = result.data
  if (data.err_no !== 0) {
    throw new Error(`百度语音识别失败: ${data.err_msg}`)
  }

  return data.result[0]
}

async function recognizeTencent(audioBase64) {
  const secretId = env.TENCENT_SECRET_ID
  const secretKey = env.TENCENT_SECRET_KEY

  if (!secretId || !secretKey) {
    throw new Error('腾讯云配置未完成')
  }

  try {
    const tencentcloud = require('tencentcloud-sdk-nodejs')
    const AsrClient = tencentcloud.asr.v20190614.Client

    const client = new AsrClient({
      credential: {
        secretId,
        secretKey
      },
      region: 'ap-beijing',
      profile: {
        httpProfile: {
          endpoint: 'asr.tencentcloudapi.com'
        }
      }
    })

    const audioInfo = getAudioInfo(audioBase64)
    const voiceFormat = audioInfo.format === 'wav' ? 'wav' : 'pcm'
    const data = voiceFormat === 'wav' ? audioInfo.audioBase64 : audioInfo.pcmBase64
    const dataLen = voiceFormat === 'wav' ? audioInfo.buffer.length : Buffer.from(audioInfo.pcmBase64, 'base64').length
    const params = {
      ProjectId: 0,
      SubServiceType: 2,
      EngSerViceType: audioInfo.sampleRate >= 16000 ? '16k_zh' : '8k_zh',
      SourceType: 1,
      VoiceFormat: voiceFormat,
      UsrAudioKey: `baby-record-${Date.now()}`,
      Data: data,
      DataLen: dataLen
    }

    const result = await client.SentenceRecognition(params)
    if (result.Result) {
      return result.Result
    }
    throw new Error('腾讯云识别结果为空')
  } catch (e) {
    throw new Error(`腾讯云识别失败: ${e.message}`)
  }
}

async function recognizeWithFallback(audioBase64) {
  const errors = []

  try {
    const result = await recognizeXfyun(audioBase64)
    return { success: true, result, provider: 'xfyun' }
  } catch (e) {
    errors.push({ provider: 'xfyun', error: e.message })
  }

  try {
    const result = await recognizeBaidu(audioBase64)
    return { success: true, result, provider: 'baidu' }
  } catch (e) {
    errors.push({ provider: 'baidu', error: e.message })
  }

  try {
    const result = await recognizeTencent(audioBase64)
    return { success: true, result, provider: 'tencent' }
  } catch (e) {
    errors.push({ provider: 'tencent', error: e.message })
  }

  return { success: false, errors }
}

exports.main = async (event) => {
  const { audioBase64 } = event
  const requestId = createRequestId()
  const startedAt = Date.now()

  if (!audioBase64) {
    return { success: false, error: '缺少音频数据', requestId }
  }

  const audioInfo = getAudioInfo(audioBase64)
  if (audioInfo.buffer.length <= 44) {
    return { success: false, error: '音频数据为空或不完整', requestId }
  }

  const result = await recognizeWithFallback(audioBase64)
  // Do not log audio content. These fields are enough to diagnose provider and format failures.
  console.log(JSON.stringify({
    event: 'speech_asr',
    requestId,
    success: result.success,
    provider: result.provider || '',
    format: audioInfo.format,
    sampleRate: audioInfo.sampleRate,
    bytes: audioInfo.buffer.length,
    elapsedMs: Date.now() - startedAt,
    failedProviders: result.errors?.map(item => item.provider) || []
  }))
  return { ...result, requestId }
}

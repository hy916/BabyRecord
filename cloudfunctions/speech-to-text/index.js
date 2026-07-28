const cloud = require('wx-server-sdk')
const axios = require('axios')
const crypto = require('crypto')
const WebSocket = require('ws')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = cloud.database()
const _ = db.command
const speechRateLimits = db.collection('speech_rate_limits')
const env = process.env
const speechRateWindowMs = 60 * 1000
const speechRateLimit = Math.max(1, Math.min(20, Number(env.ASR_RATE_LIMIT_PER_MINUTE) || 8))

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

function speechRateLimitId (openid) {
  return crypto.createHash('sha256').update(`speech:${String(openid)}`).digest('hex')
}

async function claimSpeechRequest (openid) {
  const now = Date.now()
  const id = speechRateLimitId(openid)

  // 原子自增限流：where 条件（窗口未过期且未超量）+ update 自增是单条数据库原子操作，
  // 比事务更快，且能挡住同一 openid 并发请求的 TOCTOU 竞态（读后写会被绕过）
  const incRes = await speechRateLimits.where({
    _id: id,
    windowStartedAt: _.gte(now - speechRateWindowMs),
    count: _.lt(speechRateLimit)
  }).update({
    data: {
      count: _.inc(1),
      updatedAt: now
    }
  })

  if (incRes.stats.updated > 0) return

  // 未命中：窗口已过期（需重置）或已超量（拒绝）。读取当前状态判断
  const cur = await speechRateLimits.doc(id).get().catch(() => ({ data: null }))
  const current = cur.data
  const windowStartedAt = Number(current?.windowStartedAt || 0)
  const expired = now - windowStartedAt >= speechRateWindowMs

  if (!expired) {
    // 窗口未过期但原子自增未命中 → 已超量，真正限流
    throw new Error('语音识别请求过于频繁，请稍后再试')
  }

  // 窗口过期 → 重置窗口并从 1 开始；并发抢先重置时 set 兜底重试一次原子自增
  try {
    await speechRateLimits.doc(id).set({
      data: {
        openid,
        windowStartedAt: now,
        count: 1,
        updatedAt: now
      }
    })
    return
  } catch (e) {
    const retry = await speechRateLimits.where({
      _id: id,
      windowStartedAt: _.gte(now - speechRateWindowMs),
      count: _.lt(speechRateLimit)
    }).update({ data: { count: _.inc(1), updatedAt: now } })
    if (retry.stats.updated > 0) return
    throw new Error('语音识别请求过于频繁，请稍后再试')
  }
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

function assertSupportedAudio (audioInfo) {
  if (!audioInfo.buffer.length) throw new Error('音频数据为空')
  if (audioInfo.buffer.length > 3 * 1024 * 1024) throw new Error('音频文件超过 3MB 限制')
  if (audioInfo.channels !== 1) throw new Error('仅支持单声道录音')
  if (audioInfo.sampleRate !== 8000 && audioInfo.sampleRate !== 16000) throw new Error(`不支持的采样率: ${audioInfo.sampleRate}`)
  if (audioInfo.bitsPerSample !== 16) throw new Error('仅支持 16 位录音')
}

function getXfyunAuthUrl (apiKey, secretKey) {
  const usePatchModel = Boolean(env.XFYUN_PATCH_ID)
  const host = usePatchModel ? 'ws-api-hu.xfyun.cn' : 'iat-api.xfyun.cn'
  const date = new Date().toUTCString()
  const stringToSign = `host: ${host}\ndate: ${date}\nGET /v2/iat HTTP/1.1`
  const hmac = crypto.createHmac('sha256', secretKey)
  hmac.update(stringToSign)
  const signature = hmac.digest('base64')
  const authorization = Buffer.from(`api_key="${apiKey}", algorithm="hmac-sha256", headers="host date request-line", signature="${signature}"`).toString('base64')
  const query = new URLSearchParams({ authorization, date, host })
  return {
    url: `wss://${host}/v2/iat?${query.toString()}`,
    business: usePatchModel
      ? { language: 'zh_cn', domain: 'iat_patch', accent: 'mandarin', vad_eos: 3000, patch_id: env.XFYUN_PATCH_ID }
      : { language: 'zh_cn', domain: 'iat', accent: 'mandarin', vad_eos: 3000 }
  }
}

async function recognizeXfyun(audioBase64) {
  const appId = env.XFYUN_APP_ID
  const apiKey = env.XFYUN_API_KEY
  const secretKey = env.XFYUN_SECRET_KEY

  if (!appId || !apiKey || !secretKey) {
    throw new Error('科大讯飞配置未完成')
  }

  const audioInfo = getAudioInfo(audioBase64)
  assertSupportedAudio(audioInfo)
  const pcm = Buffer.from(audioInfo.pcmBase64, 'base64')
  if (!pcm.length) throw new Error('音频 PCM 数据为空')
  const { url, business } = getXfyunAuthUrl(apiKey, secretKey)

  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url)
    const frameSize = 1280
    let offset = 0
    let transcript = ''
    let completed = false
    const timeout = setTimeout(() => finish(new Error('科大讯飞识别超时')), 45000)

    const finish = (error, value = '') => {
      if (completed) return
      completed = true
      clearTimeout(timeout)
      if (intervalId) { clearInterval(intervalId); intervalId = null }
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close()
      if (error) reject(error)
      else if (!value.trim()) reject(new Error('科大讯飞识别结果为空'))
      else resolve(value.trim())
    }

    // 讯飞 iat 要求客户端以"近似实时"的节奏发送音频帧：
    // 1280 字节 @ 16kHz/16bit = 40ms 音频。实测 20ms/帧最稳且更快（发送占用减半），
    // 既能让讯飞持续收到数据不触发 server read msg timeout，又把纯发送耗时压下来。
    // 切勿用 setImmediate 快发 + drain 背压——本地缓冲堆积触发 drain 等待会让发送卡死。
    const frameIntervalMs = 20
    let intervalId = null

    const sendNext = () => {
      if (completed || socket.readyState !== WebSocket.OPEN) return
      const start = offset
      const chunk = pcm.subarray(offset, offset + frameSize)
      offset += chunk.length
      const status = offset >= pcm.length ? 2 : start === 0 ? 0 : 1
      const payload = {
        data: {
          status,
          format: `audio/L16;rate=${audioInfo.sampleRate}`,
          encoding: 'raw',
          audio: chunk.toString('base64')
        }
      }
      if (start === 0) {
        payload.common = { app_id: appId }
        payload.business = business
      }
      socket.send(JSON.stringify(payload))
      if (offset >= pcm.length && intervalId) {
        clearInterval(intervalId)
        intervalId = null
      }
    }

    socket.on('open', () => {
      sendNext() // 立即发首帧，建立 iat 会话
      intervalId = setInterval(sendNext, frameIntervalMs)
    })
    socket.on('message', raw => {
      try {
        const data = JSON.parse(String(raw))
        if (data.code !== 0) {
          finish(new Error(`科大讯飞识别失败: ${data.message || data.code}`))
          return
        }
        const words = data.data?.result?.ws || []
        transcript += words.map(item => item.cw?.map(candidate => candidate.w).join('') || '').join('')
        if (data.data?.status === 2) finish(null, transcript)
      } catch (error) {
        finish(new Error(`科大讯飞返回解析失败: ${error.message}`))
      }
    })
    socket.on('error', error => {
      const detail = error && error.code ? `${error.code}: ${error.message}` : (error && error.message ? error.message : String(error))
      finish(new Error(`科大讯飞连接失败: ${detail}`))
    })
    socket.on('close', (code, reason) => {
      if (!completed) {
        const reasonStr = reason && reason.length ? String(reason) : ''
        finish(new Error(`科大讯飞连接意外关闭(code=${code != null ? code : '未知'}, reason=${reasonStr || '空'}, 已发=${offset}/${pcm.length})`))
      }
    })
  })
}

let baiduTokenCache = { token: null, expiresAt: 0 }

async function getBaiduAccessToken(apiKey, secretKey) {
  const now = Date.now()
  // 百度 access_token 有效期约 30 天；缓存到模块内存，过期前 5 分钟才刷新，
  // 避免每次识别都白跑一趟 OAuth 往返（这是百度路径此前耗时的主要来源之一）
  if (baiduTokenCache.token && baiduTokenCache.expiresAt > now + 5 * 60 * 1000) {
    return baiduTokenCache.token
  }
  const url = 'https://aip.baidubce.com/oauth/2.0/token'
  const result = await axios.post(url, null, {
    params: {
      grant_type: 'client_credentials',
      client_id: apiKey,
      client_secret: secretKey
    },
    timeout: 12000
  })
  const expiresIn = Number(result.data.expires_in) || 30 * 24 * 3600
  baiduTokenCache = { token: result.data.access_token, expiresAt: now + expiresIn * 1000 }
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
  assertSupportedAudio(audioInfo)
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
  }, { timeout: 12000 })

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
          endpoint: 'asr.tencentcloudapi.com',
          reqTimeout: 12000
        }
      }
    })

    const audioInfo = getAudioInfo(audioBase64)
    assertSupportedAudio(audioInfo)
    const voiceFormat = audioInfo.format === 'wav' ? 'wav' : 'pcm'
    const data = voiceFormat === 'wav' ? audioInfo.audioBase64 : audioInfo.pcmBase64
    const dataLen = voiceFormat === 'wav' ? audioInfo.buffer.length : Buffer.from(audioInfo.pcmBase64, 'base64').length
    const params = {
      ProjectId: 0,
      SubServiceType: 2,
      EngSerViceType: env.TENCENT_ENG_SERVICE_TYPE || (audioInfo.sampleRate >= 16000 ? '16k_zh' : '8k_zh'),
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
  const recognizers = { xfyun: recognizeXfyun, baidu: recognizeBaidu, tencent: recognizeTencent }
  const configuredOrder = String(env.ASR_PROVIDER_ORDER || 'xfyun,baidu,tencent')
    .split(',')
    .map(item => item.trim().toLowerCase())
    .filter((provider, index, values) => provider in recognizers && values.indexOf(provider) === index)

  for (const provider of configuredOrder) {
    try {
      const result = await recognizers[provider](audioBase64)
      return { success: true, result, provider, errors }
    } catch (e) {
      errors.push({ provider, error: e.message })
    }
  }

  return { success: false, errors }
}

exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  const requestId = createRequestId()
  const startedAt = Date.now()

  // 预热/健康检查探针：定时触发器(keep-warm)或小程序启动预热时调用，轻量返回，不消耗识别额度
  if (event.ping || event.triggerName === 'keep-warm') {
    return { success: true, pong: true, requestId }
  }

  if (!OPENID) return { success: false, error: '未获取到微信用户身份', requestId }
  if (!event.fileID && !event.audioBase64) {
    return { success: false, error: '缺少音频数据', requestId }
  }

  // 限流 claim 只依赖 OPENID，与音频准备（下载 fileID 或收 base64）并行，省掉串行等待
  let claimError = null
  const claimTask = claimSpeechRequest(OPENID).catch(e => { claimError = e })

  const tPrepStart = Date.now()
  let normalizedAudio
  try {
    if (event.fileID) {
      const dl = await cloud.downloadFile({ fileID: event.fileID })
      normalizedAudio = dl.fileContent.toString('base64')
    } else {
      normalizedAudio = normalizeAudioBase64(event.audioBase64)
    }
  } catch (error) {
    return { success: false, error: `音频读取失败: ${error.message || error}`, requestId }
  }
  const prepareMs = Date.now() - tPrepStart

  if (normalizedAudio.length > 4 * 1024 * 1024) {
    return { success: false, error: '音频文件超过 3MB 限制', requestId }
  }

  const audioInfo = getAudioInfo(normalizedAudio)
  if (audioInfo.buffer.length <= 44) {
    return { success: false, error: '音频数据为空或不完整', requestId }
  }
  try {
    assertSupportedAudio(audioInfo)
  } catch (error) {
    return { success: false, error: error.message || '音频格式不受支持', requestId }
  }

  // 取限流结果（此时通常与音频准备已并行完成）
  try {
    await claimTask
  } catch (error) {
    return { success: false, error: error.message || '语音识别请求受限', requestId }
  }
  const claimMs = Date.now() - tPrepStart // 与 prepare 并行，数值含两者重叠

  const tRecStart = Date.now()
  const result = await recognizeWithFallback(normalizedAudio)
  const recognizeMs = Date.now() - tRecStart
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
    prepareMs,
    claimMs,
    recognizeMs,
    failedProviders: (result.errors || []).map(item => item.provider),
    fallbackErrors: (result.errors || []).map(item => item.error)
  }))
  return { ...result, requestId }
}

import type { RecordType } from './records'

export type ParsedSpeech = {
  type: RecordType
  params: Record<string, string>
  raw: string
}

const typeKeywords: Array<{ type: RecordType; words: string[] }> = [
  { type: 'feed', words: ['喂奶', '吃奶', '喝奶', '奶粉', '母乳', '亲喂', '瓶喂', '奶量'] },
  { type: 'diaper', words: ['尿布', '换尿', '尿尿', '拉屎', '大便', '小便', '便便', '拉粑粑', '换纸尿裤'] },
  { type: 'sleep', words: ['睡觉', '入睡', '醒了', '起床', '睡眠', '睡了', '哄睡'] },
  { type: 'pump', words: ['吸奶', '挤奶', '泵奶'] },
  { type: 'medicine', words: ['吃药', '吃了药', '喂药', '用药', '服药', '服用', '药水', '药片'] },
  { type: 'food', words: ['辅食', '吃东西', '吃了', '米粉', '果泥', '肉泥', '蔬菜泥'] },
  { type: 'vaccine', words: ['疫苗', '接种', '打针'] },
  { type: 'illness', words: ['生病', '咳嗽', '流鼻涕', '腹泻', '呕吐', '皮疹'] },
  { type: 'temperature', words: ['体温', '发烧', '量体温', '测温', '温度', '腋温', '额温', '耳温', '肛温'] }
]

const chineseDigits: Record<string, number> = {
  '零': 0,
  '〇': 0,
  '一': 1,
  '二': 2,
  '两': 2,
  '三': 3,
  '四': 4,
  '五': 5,
  '六': 6,
  '七': 7,
  '八': 8,
  '九': 9
}

const chineseUnits: Record<string, number> = {
  '十': 10,
  '百': 100,
  '千': 1000,
  '万': 10000
}

function chineseNumberToValue (value: string): number {
  let total = 0
  let current = 0

  for (const char of value) {
    if (char in chineseDigits) {
      current = chineseDigits[char]
      continue
    }

    const unit = chineseUnits[char]
    if (!unit) continue
    if (unit === 10000) {
      total = (total + (current || 1)) * unit
    } else {
      total += (current || 1) * unit
    }
    current = 0
  }

  return total + current
}

function spokenNumberToValue (value: string): number {
  return /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : chineseNumberToValue(value)
}

function formatDateValue (date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatTimeValue (date: Date): string {
  const hour = String(date.getHours()).padStart(2, '0')
  const minute = String(date.getMinutes()).padStart(2, '0')
  return `${hour}:${minute}`
}

function dateWithOffset (offset: number): Date {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
}

function parseRelativeDateWord (text: string): Date | null {
  if (text.includes('前天')) return dateWithOffset(-2)
  if (text.includes('昨天')) return dateWithOffset(-1)
  if (text.includes('明天')) return dateWithOffset(1)
  if (text.includes('今天')) return dateWithOffset(0)
  return null
}

function parseCommandDateTime (text: string): Record<string, string> {
  const relativeMatch = text.match(/(\d+|[零〇一二两三四五六七八九十百千]+)(分钟|小时)前/)
  if (relativeMatch) {
    const multiplier = relativeMatch[2] === '小时' ? 60 * 60 * 1000 : 60 * 1000
    const date = new Date(Date.now() - spokenNumberToValue(relativeMatch[1]) * multiplier)
    return { date: formatDateValue(date), time: formatTimeValue(date) }
  }

  const dateWord = parseRelativeDateWord(text)
  const timeMatch = text.match(/(?:前天|昨天|今天|明天)?(早上|上午|下午|晚上)?(\d{1,2})(?:[:：]|点)(\d{1,2})?(?:分)?/)
  if (timeMatch) {
    let hour = Number(timeMatch[2])
    const minute = Number(timeMatch[3] || 0)
    if ((timeMatch[1] === '下午' || timeMatch[1] === '晚上') && hour < 12) hour += 12
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      const date = dateWord || new Date()
      return {
        date: formatDateValue(date),
        time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
      }
    }
  }

  if (dateWord) {
    return { date: formatDateValue(dateWord), time: formatTimeValue(new Date()) }
  }

  if (text.includes('现在') || text.includes('今天')) {
    const now = new Date()
    return { date: formatDateValue(now), time: formatTimeValue(now) }
  }

  return {}
}

export function normalizeSpeechCommand (text: string): string {
  const normalized = String(text || '').trim().replace(/\s+/g, ' ')

  // In baby-recording commands, ASR often mistakes the homophone "喂奶" for "未来".
  // Restrict the correction to a following quantity so ordinary speech remains untouched.
  return normalized.replace(/(?:未来|未來)(?=\s*(?:\d|[零〇一二两三四五六七八九十百千]))/g, '喂奶')
}

function detectType (text: string): RecordType | null {
  for (const { type, words } of typeKeywords) {
    if (words.some(w => text.includes(w))) return type
  }
  return null
}

function extractNumbers (text: string): number[] {
  const matches = text.matchAll(/(\d+(?:\.\d+)?)/g)
  const arabicNumbers = Array.from(matches).map(m => Number(m[1]))
  if (arabicNumbers.length > 0) return arabicNumbers

  const chineseMatches = text.matchAll(/([零〇一二两三四五六七八九十百千万]+)(?=\s*(?:毫升|mL|ml|ML|分钟|分|克|g|G|度))/g)
  return Array.from(chineseMatches).map(m => chineseNumberToValue(m[1]))
}

function parseFeed (text: string): Record<string, string> {
  const params: Record<string, string> = {}

  if (text.includes('母乳') && text.includes('亲')) params.tab = 'breast'
  else if (text.includes('母乳') && (text.includes('瓶') || text.includes('挤'))) params.tab = 'bottle'
  else if (text.includes('奶粉')) params.tab = 'formula'
  else params.tab = 'formula'

  const nums = extractNumbers(text)

  if (params.tab === 'breast') {
    const leftMatch = text.match(/左(?:侧)?\s*(\d+|[零〇一二两三四五六七八九十百千]+)\s*(?:分钟|分)/)
    const rightMatch = text.match(/右(?:侧)?\s*(\d+|[零〇一二两三四五六七八九十百千]+)\s*(?:分钟|分)/)
    if (leftMatch) params.leftMinutes = String(spokenNumberToValue(leftMatch[1]))
    if (rightMatch) params.rightMinutes = String(spokenNumberToValue(rightMatch[1]))

    if (text.includes('手动')) {
      params.breastMode = 'manual'
    } else if (text.includes('开始')) {
      const startSide = text.match(/(?:开始.*?([左右])侧?|([左右])侧?.*?开始)/)
      const side = startSide?.[1] || startSide?.[2]
      if (side) {
        params.breastMode = 'auto'
        params.startSide = side === '左' ? 'left' : 'right'
      }
    }

    if (!leftMatch && !rightMatch && nums.length > 0) {
      if (nums.length >= 2) {
        params.leftMinutes = String(nums[0])
        params.rightMinutes = String(nums[1])
      } else {
        params.leftMinutes = String(nums[0])
      }
    }
  } else {
    const mlMatch = text.match(/(\d+|[零〇一二两三四五六七八九十百千]+)\s*(?:毫升|mL|ml|ML)/)
    if (mlMatch) {
      params.amountMl = String(spokenNumberToValue(mlMatch[1]))
    } else if (nums.length > 0) {
      params.amountMl = String(nums[0])
    }
  }

  return params
}

function parseDiaper (text: string): Record<string, string> {
  const params: Record<string, string> = {}

  if (text.includes('小便') && text.includes('大便')) params.status = 'both'
  else if (text.includes('大便') || text.includes('拉屎') || text.includes('便便') || text.includes('粑粑')) params.status = 'stool'
  else if (text.includes('小便') || text.includes('尿尿')) params.status = 'pee'
  else params.status = 'both'

  if ((params.status === 'pee' || params.status === 'both') && /(?:尿色|颜色).*正常|正常.*(?:尿色|颜色)/.test(text)) {
    params.peeColor = '正常'
  }

  const peeCountMatch = text.match(/(?:大概)?(?:尿了?|小便了?)\s*(\d+|[零〇一二两三四五六七八九十百千]+)\s*次/)
  if (peeCountMatch) {
    params.note = peeCountMatch[0]
  }

  return params
}

function parseSleep (text: string): Record<string, string> {
  const params: Record<string, string> = {}

  const timeMatches = Array.from(text.matchAll(/(\d{1,2})[点:：](\d{1,2})?/g))
  for (const match of timeMatches) {
    const time = `${match[1].padStart(2, '0')}:${(match[2] || '0').padStart(2, '0')}`
    const remainder = text.slice((match.index || 0) + match[0].length, (match.index || 0) + match[0].length + 8)
    if (/^(?:入睡|睡着|睡了|睡觉)/.test(remainder)) params.sleepTime = time
    if (/^(?:醒了|起床)/.test(remainder)) params.wakeTime = time
  }

  return params
}

function parsePump (text: string): Record<string, string> {
  const params: Record<string, string> = {}
  const nums = extractNumbers(text)

  const leftMatch = text.match(/左(?:侧)?(?:吸奶|挤奶|泵奶)?\s*(\d+|[零〇一二两三四五六七八九十百千]+)\s*(?:毫升|mL|ml|ML)?/)
  const rightMatch = text.match(/右(?:侧)?(?:吸奶|挤奶|泵奶)?\s*(\d+|[零〇一二两三四五六七八九十百千]+)\s*(?:毫升|mL|ml|ML)?/)

  if (leftMatch) params.leftMl = String(spokenNumberToValue(leftMatch[1]))
  if (rightMatch) params.rightMl = String(spokenNumberToValue(rightMatch[1]))

  if (!leftMatch && !rightMatch && nums.length > 0) {
    if (nums.length >= 2) {
      params.leftMl = String(nums[0])
      params.rightMl = String(nums[1])
    } else {
      params.leftMl = String(nums[0])
    }
  }

  return params
}

function parseFood (text: string): Record<string, string> {
  const params: Record<string, string> = {}

  const foodTypes: Array<{ key: string; words: string[] }> = [
    { key: '谷物', words: ['米粉', '米糊', '谷物', '粥', '稀饭'] },
    { key: '肉类', words: ['肉泥', '肉末', '猪肉', '牛肉', '鸡肉', '鱼肉', '肉类'] },
    { key: '水产', words: ['虾', '鱼泥', '水产'] },
    { key: '蔬菜', words: ['蔬菜泥', '菜泥', '胡萝卜', '南瓜', '菠菜', '蔬菜'] },
    { key: '水果', words: ['果泥', '苹果泥', '香蕉', '梨泥', '水果'] },
    { key: '汤', words: ['汤', '高汤'] }
  ]
  for (const { key, words } of foodTypes) {
    if (words.some(w => text.includes(w))) {
      params.foodType = key
      break
    }
  }

  const amountMatch = text.match(/(\d+|[零〇一二两三四五六七八九十百千]+)\s*(?:克|g|G|毫升|mL|ml|勺|份)/)
  if (amountMatch) {
    params.amount = String(spokenNumberToValue(amountMatch[1]))
    if (text.includes('克') || text.includes('g') || text.includes('G')) params.unit = '克 (g)'
    else if (text.includes('毫升') || text.includes('mL') || text.includes('ml')) params.unit = '毫升 (mL)'
    else if (text.includes('勺')) params.unit = '勺'
    else if (text.includes('份')) params.unit = '份'
  }

  if (text.includes('很喜欢')) params.reaction = '很喜欢'
  else if (text.includes('不喜欢')) params.reaction = '不喜欢'
  else if (text.includes('拒绝')) params.reaction = '拒绝'
  else if (text.includes('一般')) params.reaction = '一般'
  else if (text.includes('喜欢')) params.reaction = '喜欢'

  return params
}

function parseTemperature (text: string): Record<string, string> {
  const params: Record<string, string> = {}

  const temperatureMatch = Array.from(text.matchAll(/(\d{2}(?:\.\d)?)\s*度?/g))
    .find(match => Number(match[1]) >= 35 && Number(match[1]) <= 42)
  if (temperatureMatch) {
    params.temperature = temperatureMatch[1]
  }

  if (text.includes('腋下') || text.includes('腋温')) params.part = '腋下'
  else if (text.includes('额头') || text.includes('额温')) params.part = '额头'
  else if (text.includes('耳温') || text.includes('耳朵')) params.part = '耳温'
  else if (text.includes('口腔')) params.part = '口腔'
  else if (text.includes('肛温') || text.includes('肛门')) params.part = '肛温'

  return params
}

function parseMedicine (text: string): Record<string, string> {
  const params: Record<string, string> = {}
  const doseMatch = text.match(/(\d+(?:\.\d+)?)\s*(毫升|mL|ml|片|包|滴)/)
  if (doseMatch) {
    params.dosage = doseMatch[1]
    params.unit = doseMatch[2] === '毫升' ? 'mL' : doseMatch[2]
  }
  if (text.includes('外用')) params.route = '外用'
  else if (text.includes('雾化')) params.route = '雾化'
  else params.route = '口服'

  const medicineName = text
    .replace(/^.*?(?:吃了药|吃药|喂药|用药|服药|服用)/, '')
    .replace(/(\d+(?:\.\d+)?\s*(?:毫升|mL|ml|片|包|滴)).*$/, '')
    .replace(/[，。,.]/g, '')
    .trim()
  if (medicineName) params.name = medicineName.slice(0, 20)

  return params
}

function parseVaccine (text: string): Record<string, string> {
  const params: Record<string, string> = {}

  if (/加强(?:针|剂)?/.test(text)) {
    params.dose = '加强剂'
  } else {
    const doseMatch = text.match(/第\s*([123一二三])\s*剂/)
    if (doseMatch) {
      const doseNumber = spokenNumberToValue(doseMatch[1])
      if (doseNumber >= 1 && doseNumber <= 3) params.dose = `第 ${doseNumber} 剂`
    }
  }

  const placeMatch = text.match(/(?:在|于)([^，。,.]{2,20}(?:医院|门诊|中心|诊所))/)
  if (placeMatch) params.place = placeMatch[1]

  const actionMatch = text.match(/(?:接种|打针|打了)/)
  if (actionMatch?.index !== undefined) {
    const vaccine = text
      .slice(actionMatch.index + actionMatch[0].length)
      .replace(/第\s*[123一二三]\s*剂.*$/, '')
      .replace(/加强(?:针|剂)?.*$/, '')
      .replace(/(?:在|于).*$/, '')
      .replace(/[，。,.]/g, '')
      .trim()
    if (vaccine) params.vaccineName = vaccine.slice(0, 20)
  }

  return params
}

function parseIllness (text: string): Record<string, string> {
  const params: Record<string, string> = {}
  const symptom = ['发热', '咳嗽', '流鼻涕', '腹泻', '呕吐', '皮疹'].find(item => text.includes(item))
  if (symptom) params.symptom = symptom
  const temperatureMatch = Array.from(text.matchAll(/(\d{2}(?:\.\d)?)\s*度?/g))
    .find(match => Number(match[1]) >= 35 && Number(match[1]) <= 42)
  if (temperatureMatch) params.temperature = temperatureMatch[1]
  if (text.includes('明显') || text.includes('严重')) params.severity = '明显'
  else if (text.includes('一般')) params.severity = '一般'
  else if (text.includes('轻微')) params.severity = '轻微'
  return params
}

export function parseSpeechCommand (text: string): ParsedSpeech | null {
  const normalizedText = normalizeSpeechCommand(text)
  const type = detectType(normalizedText)
  if (!type) return null

  let params: Record<string, string> = {}
  switch (type) {
    case 'feed': params = parseFeed(normalizedText); break
    case 'diaper': params = parseDiaper(normalizedText); break
    case 'sleep': params = parseSleep(normalizedText); break
    case 'pump': params = parsePump(normalizedText); break
    case 'food': params = parseFood(normalizedText); break
    case 'medicine': params = parseMedicine(normalizedText); break
    case 'vaccine': params = parseVaccine(normalizedText); break
    case 'illness': params = parseIllness(normalizedText); break
    case 'temperature': params = parseTemperature(normalizedText); break
  }

  params = { ...parseCommandDateTime(normalizedText), ...params }

  return { type, params, raw: normalizedText }
}

export function buildRouteFromSpeech (parsed: ParsedSpeech): string {
  const { type, params } = parsed
  const queryParts: string[] = []

  for (const [key, value] of Object.entries(params)) {
    queryParts.push(`${key}=${encodeURIComponent(value)}`)
  }

  const query = queryParts.length > 0 ? `?${queryParts.join('&')}` : ''
  const basePath = type === 'feed' ? '/pages/feed/index' : `/pages/${type}/index`

  if (type === 'feed' && !params.tab) {
    return `${basePath}?tab=formula${query ? `&${queryParts.join('&')}` : ''}`
  }

  return `${basePath}${query}`
}

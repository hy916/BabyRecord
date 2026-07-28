import type { RecordType } from './records'
import type { SpeechVocabularyEntry } from './speech-vocabulary'

export type ParsedSpeech = {
  type: RecordType
  params: Record<string, string>
  raw: string
}

const typeKeywords: Array<{ type: RecordType; words: string[] }> = [
  { type: 'feed', words: ['喂奶', '喂养', '吃奶', '喝奶', '奶粉', '配方奶', '冲奶', '泡奶', '母乳', '亲喂', '哺乳', '瓶喂', '奶瓶喂', '奶量'] },
  { type: 'diaper', words: ['尿布', '换尿', '尿尿', '尿了', '拉屎', '拉了', '大便', '小便', '便便', '拉粑粑', '换纸尿裤', '又尿又拉'] },
  { type: 'sleep', words: ['睡觉', '入睡', '睡着', '睡到', '醒了', '起床', '睡眠', '睡了', '哄睡'] },
  { type: 'pump', words: ['吸奶', '挤奶', '泵奶', '泵了'] },
  { type: 'medicine', words: ['吃药', '吃了药', '喂药', '用药', '服药', '服用', '药水', '药片', '维生素', '维D', '益生菌', '雾化'] },
  { type: 'food', words: ['辅食', '吃东西', '吃了', '米粉', '米糊', '果泥', '肉泥', '蔬菜泥', '菜泥', '高汤', '香蕉', '胡萝卜', '南瓜', '菠菜'] },
  { type: 'vaccine', words: ['疫苗', '接种', '打针', '加强针', '加强剂'] },
  { type: 'illness', words: ['生病', '发热', '咳嗽', '流鼻涕', '腹泻', '呕吐', '皮疹'] },
  { type: 'temperature', words: ['体温', '发烧', '量体温', '测温', '温度', '腋温', '额温', '耳温', '肛温', '耳朵'] }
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

const spokenNumberPattern = '\\d+(?:\\.\\d+)?|[零〇一二两三四五六七八九十百千万]+'
const commonSpeechCorrections: SpeechVocabularyEntry[] = [
  { from: '母乳瓶微', to: '母乳瓶喂' },
  { from: '母乳拼喂', to: '母乳瓶喂' },
  { from: '益生军', to: '益生菌' },
  { from: '医生菌', to: '益生菌' },
  { from: '维生素a d', to: '维生素AD' },
  { from: '维生素ad', to: '维生素AD' },
  { from: '维d三', to: '维D3' },
  { from: '泵乃', to: '泵奶' },
  { from: '吸乃', to: '吸奶' }
]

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

function spokenQuantityToValue (value: string): number {
  if (value === '半') return 0.5
  if (value.endsWith('半')) return spokenNumberToValue(value.slice(0, -1)) + 0.5
  return spokenDecimalToValue(value)
}

function spokenDecimalToValue (value: string): number {
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value)
  const [whole, decimal] = value.split('点')
  if (!decimal) return chineseNumberToValue(whole)
  const decimalDigits = Array.from(decimal).map(char => chineseDigits[char]).join('')
  return Number(`${chineseNumberToValue(whole)}.${decimalDigits}`)
}

function clockTimeFromParts (hourValue: string, minuteValue?: string, period?: string): string | null {
  let hour = spokenNumberToValue(hourValue)
  const minute = minuteValue === '半' ? 30 : minuteValue ? spokenNumberToValue(minuteValue) : 0
  if ((period === '下午' || period === '傍晚' || period === '晚上' || period === '中午' || period === '昨晚') && hour < 12) hour += 12
  if (period === '凌晨' && hour === 12) hour = 0
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

function extractTemperatureValue (text: string): string | undefined {
  const matches = Array.from(text.matchAll(/(\d{2}(?:\.\d+)?|[零〇一二两三四五六七八九十百千]+(?:点[零〇一二两三四五六七八九]+)?)\s*度?/g))
  const value = matches
    .map(match => ({ raw: match[1], value: spokenDecimalToValue(match[1]) }))
    .find(item => item.value >= 35 && item.value <= 42)
  return value ? String(value.value) : undefined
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
  if (text.includes('大前天')) return dateWithOffset(-3)
  if (text.includes('前天')) return dateWithOffset(-2)
  if (text.includes('昨天') || text.includes('昨晚')) return dateWithOffset(-1)
  if (text.includes('后天')) return dateWithOffset(2)
  if (text.includes('明天') || text.includes('明早') || text.includes('明晚')) return dateWithOffset(1)
  if (text.includes('今天') || text.includes('今晚') || text.includes('今早') || text.includes('今晨')) return dateWithOffset(0)
  return null
}

function parseCalendarDate (text: string): Date | null {
  const calendarMatch = text.match(/(?:(\d{4})年)?(\d{1,2})月(\d{1,2})(?:日|号)?/)
  if (calendarMatch) {
    const now = new Date()
    const year = Number(calendarMatch[1] || now.getFullYear())
    const month = Number(calendarMatch[2]) - 1
    const day = Number(calendarMatch[3])
    const date = new Date(year, month, day)
    if (date.getMonth() === month && date.getDate() === day) return date
  }

  const weekdayMatch = text.match(/(?:(上|下|本|这)?(?:周|星期|礼拜))([一二三四五六日天])/)
  if (!weekdayMatch) return null
  const targetDay = '日一二三四五六'.indexOf(weekdayMatch[2] === '天' ? '日' : weekdayMatch[2])
  const now = new Date()
  const currentDay = now.getDay()
  const prefix = weekdayMatch[1] || ''
  let dayOffset = targetDay - currentDay
  if (!prefix && dayOffset < 0) dayOffset += 7
  if (prefix === '上') dayOffset -= 7
  if (prefix === '下') dayOffset += 7
  return dateWithOffset(dayOffset)
}

function parseDateReference (text: string) {
  return parseCalendarDate(text) || parseRelativeDateWord(text)
}

function durationMinutesBeforeOrAfter (text: string, suffix: '前' | '后'): number | null {
  if (text.includes(`一刻钟${suffix}`)) return 15
  if (text.includes(`半小时${suffix}`)) return 30

  const hourMatch = text.match(new RegExp(`(${spokenNumberPattern})(?:个)?小时(?:(半)|(${spokenNumberPattern})\\s*(?:分钟|分))?${suffix}`))
  if (hourMatch) {
    return spokenNumberToValue(hourMatch[1]) * 60 + (hourMatch[2] ? 30 : hourMatch[3] ? spokenNumberToValue(hourMatch[3]) : 0)
  }

  const minuteMatch = text.match(new RegExp(`(${spokenNumberPattern})(?:个)?(?:分钟|分)${suffix}`))
  return minuteMatch ? spokenNumberToValue(minuteMatch[1]) : null
}

function parseCommandDateTime (text: string): Record<string, string> {
  if (text.includes('刚才') || text.includes('刚刚')) {
    const now = new Date()
    return { date: formatDateValue(now), time: formatTimeValue(now) }
  }

  const minutesAgo = durationMinutesBeforeOrAfter(text, '前')
  if (minutesAgo !== null) {
    const date = new Date(Date.now() - minutesAgo * 60 * 1000)
    return { date: formatDateValue(date), time: formatTimeValue(date) }
  }

  const dateWord = parseDateReference(text)
  const timeMatch = text.match(/(?:大前天|前天|昨天|昨晚|今天|明天|后天|今晚|今早|明早|明晚|(?:上|下|本|这)?(?:周|星期|礼拜)[一二三四五六日天])?(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|昨晚)?(\d{1,2}|[零〇一二两三四五六七八九十]+)(?:[:：]|点|时)(\d{1,2}|[零〇一二两三四五六七八九十]+|半)?(?:整|分)?/)
  if (timeMatch) {
    const time = clockTimeFromParts(timeMatch[2], timeMatch[3], timeMatch[1])
    if (time) {
      const date = dateWord || new Date()
      return {
        date: formatDateValue(date),
        time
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

function parseReminderParams (text: string, type: RecordType): Record<string, string> {
  if (!text.includes('提醒') || (type !== 'feed' && type !== 'medicine')) return {}

  const now = new Date()
  let target: Date | null = null
  const minutesLater = durationMinutesBeforeOrAfter(text, '后')
  if (minutesLater !== null) {
    target = new Date(now.getTime() + minutesLater * 60 * 1000)
  } else {
    const dateTime = parseCommandDateTime(text)
    if (dateTime.date && dateTime.time) {
      const [year, month, day] = dateTime.date.split('-').map(Number)
      const [hour, minute] = dateTime.time.split(':').map(Number)
      target = new Date(year, month - 1, day, hour, minute, 0, 0)
      if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1)
    }
  }

  if (!target) return {}

  const medicineNameMatch = text.match(/(?:喂|吃)([^，。,.提醒]+?)(?:提醒|$)/)
  const title = type === 'feed'
    ? '下一次喂奶'
    : (medicineNameMatch?.[1].trim() || '按时用药')

  return {
    reminderAt: String(target.getTime()),
    reminderTime: formatTimeValue(target),
    reminderTitle: title.slice(0, 20)
  }
}

function extractExplicitNote (text: string): string | undefined {
  const match = text.match(/(?:备注|补充|另外说|另外)(?:是|为|：|:|，|,)?\s*(.+)$/)
  if (!match) return undefined
  const note = match[1]
    .replace(/[。！!]+$/, '')
    .trim()
  return note ? note.slice(0, 200) : undefined
}

function mergeNote (current: string | undefined, extra: string | undefined): string | undefined {
  if (!extra) return current
  if (!current || current === extra) return extra
  return `${current}；${extra}`.slice(0, 200)
}

export function normalizeSpeechCommand (text: string, customVocabulary: SpeechVocabularyEntry[] = []): string {
  let normalized = String(text || '').trim().replace(/\s+/g, ' ')

  // In baby-recording commands, ASR often mistakes the homophone "喂奶" for "未来".
  // Restrict the correction to a following quantity so ordinary speech remains untouched.
  normalized = normalized.replace(/(?:未来|未來)(?=\s*(?:\d|[零〇一二两三四五六七八九十百千]))/g, '喂奶')
  for (const { from, to } of [...commonSpeechCorrections, ...customVocabulary]) {
    if (!from || !to || from === to) continue
    normalized = normalized.split(from).join(to)
  }
  return normalized
}

function detectType (text: string): RecordType | null {
  for (const { type, words } of typeKeywords) {
    if (words.some(w => text.includes(w))) return type
  }
  if (/(?:喂|吃|服用).{1,20}/.test(text)) return 'medicine'
  return null
}

function extractNumbers (text: string): number[] {
  const matches = text.matchAll(/(\d+(?:\.\d+)?)/g)
  const arabicNumbers = Array.from(matches).map(m => Number(m[1]))
  if (arabicNumbers.length > 0) return arabicNumbers

  const chineseMatches = text.matchAll(/([零〇一二两三四五六七八九十百千万]+)(?=\s*(?:毫升|mL|ml|ML|分钟|分|克|g|G|度))/g)
  return Array.from(chineseMatches).map(m => chineseNumberToValue(m[1]))
}

function extractQuantityNumbers (text: string): number[] {
  const withoutDateTime = text
    .replace(/(?:大前天|前天|昨天|昨晚|今天|明天|后天|今晚|今早|明早|明晚|(?:上|下|本|这)?(?:周|星期|礼拜)[一二三四五六日天])?(?:凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|昨晚)?(?:\d{1,2}|[零〇一二两三四五六七八九十]+)(?:[:：]|点|时)(?:\d{1,2}|[零〇一二两三四五六七八九十]+|半)?(?:整|分)?/g, ' ')
    .replace(new RegExp(`(?:半|${spokenNumberPattern})(?:个)?(?:小时|分钟|分)[前后]`, 'g'), ' ')
  return extractNumbers(withoutDateTime)
}

function parseFeed (text: string): Record<string, string> {
  const params: Record<string, string> = {}

  // 喂奶类型判定：先用“母乳+瓶/挤”锁定母乳瓶喂；裸“母乳”按有无明确奶量区分
  // （给出毫升视为瓶喂以记录奶量，否则按亲喂计时）；奶粉类归奶粉；亲喂/哺乳类归亲喂；其余默认奶粉。
  const hasBreastMilk = text.includes('母乳')
  const hasBottleHint = text.includes('瓶') || text.includes('挤') || /(?:奶瓶|瓶喂)/.test(text)
  const hasFormulaHint = text.includes('奶粉') || text.includes('配方奶') || text.includes('冲奶') || text.includes('泡奶')
  const hasNurseHint = text.includes('亲喂') || text.includes('哺乳') || text.includes('直接喂')

  if (hasBreastMilk && hasBottleHint) {
    params.tab = 'bottle'
  } else if (hasBreastMilk) {
    // “母乳喂养80毫升”虽未说“瓶”，但明确奶量只能来自瓶喂；没有奶量时才按亲喂。
    params.tab = /(\d+|[零〇一二两三四五六七八九十百千]+)\s*(?:毫升|mL|ml|ML|cc|CC)/.test(text)
      ? 'bottle'
      : 'breast'
  } else if (hasFormulaHint) {
    params.tab = 'formula'
  } else if (hasNurseHint) {
    params.tab = 'breast'
  } else {
    params.tab = 'formula'
  }

  const nums = extractQuantityNumbers(text)

  // 提取毫升数（瓶喂用于记录奶量；亲喂分支需过滤掉该数字，避免把“80毫升”误填成“80分钟”）
  const mlRaw = text.match(/(\d+|[零〇一二两三四五六七八九十百千]+)\s*(?:毫升|mL|ml|ML|cc|CC)/)
  const mlValue = mlRaw ? spokenNumberToValue(mlRaw[1]) : null

  if (params.tab === 'breast') {
    const leftMatch = text.match(/左(?:侧|边)?(?:亲喂|直接喂|喂了?)?\s*(\d+|[零〇一二两三四五六七八九十百千]+)\s*(?:分钟|分)/)
    const rightMatch = text.match(/右(?:侧|边)?(?:亲喂|直接喂|喂了?)?\s*(\d+|[零〇一二两三四五六七八九十百千]+)\s*(?:分钟|分)/)
    const bothSidesMatch = text.match(/两(?:侧|边)各?\s*(\d+|[零〇一二两三四五六七八九十百千]+)\s*(?:分钟|分)/)
    if (leftMatch) params.leftMinutes = String(spokenNumberToValue(leftMatch[1]))
    if (rightMatch) params.rightMinutes = String(spokenNumberToValue(rightMatch[1]))
    if (bothSidesMatch) {
      const minutes = String(spokenNumberToValue(bothSidesMatch[1]))
      params.leftMinutes = minutes
      params.rightMinutes = minutes
    }

    const sideMatch = text.match(/([左右])(?:侧|边)?/)
    const timerSide = sideMatch?.[1] === '右' ? 'right' : sideMatch?.[1] === '左' ? 'left' : undefined
    if (/(?:结束|完成)(?:.*?(?:亲喂|喂奶|哺乳))|(?:亲喂|喂奶|哺乳).*?(?:结束|完成)/.test(text)) {
      params.breastAction = 'finish'
    } else if (/(?:暂停|先停|停一下|停止)(?:.*?(?:亲喂|喂奶|哺乳))|(?:亲喂|喂奶|哺乳).*?(?:暂停|先停|停一下|停止)/.test(text)) {
      params.breastAction = 'pause'
    } else if (/(?:切换|换到|换边)/.test(text) && timerSide) {
      params.breastAction = 'switch'
      params.startSide = timerSide
    } else if (/(?:继续|恢复)/.test(text)) {
      params.breastAction = 'resume'
      if (timerSide) params.startSide = timerSide
    } else if (text.includes('开始')) {
      params.breastAction = 'start'
      if (timerSide) params.startSide = timerSide
    }

    if (text.includes('手动')) {
      params.breastMode = 'manual'
    } else if (params.breastAction) {
      params.breastMode = 'auto'
    }

    if (!leftMatch && !rightMatch && !bothSidesMatch && nums.length > 0) {
      const durationNums = mlValue != null ? nums.filter(n => n !== mlValue) : nums
      if (durationNums.length >= 2) {
        params.leftMinutes = String(durationNums[0])
        params.rightMinutes = String(durationNums[1])
      } else if (durationNums.length === 1) {
        params.leftMinutes = String(durationNums[0])
      }
    }
  } else {
    if (mlRaw) {
      params.amountMl = String(mlValue)
    } else if (nums.length > 0) {
      params.amountMl = String(nums[0])
    }
  }

  return params
}

function parseDiaper (text: string): Record<string, string> {
  const params: Record<string, string> = {}

  // 注意："尿布"含"尿"字，不能仅凭裸 includes('尿') 判定为小便，否则"换尿布大便"会被误判为 both。
  // 仅在明确排尿词命中、或含"尿"但不属于"尿布"一词时才算小便。
  const mentionsPee = /小便|尿尿|尿了|又尿/.test(text) || (text.includes('尿') && !text.includes('尿布'))
  const mentionsStool = text.includes('大便') || text.includes('拉屎') || text.includes('拉了') || text.includes('便便') || text.includes('粑粑') || text.includes('拉')

  if (text.includes('又尿又拉') || (mentionsPee && mentionsStool)) params.status = 'both'
  else if (mentionsStool) params.status = 'stool'
  else if (mentionsPee) params.status = 'pee'
  else params.status = 'both'

  if ((params.status === 'pee' || params.status === 'both') && /(?:尿色|颜色).*正常|正常.*(?:尿色|颜色)/.test(text)) {
    params.peeColor = '正常'
  } else if ((params.status === 'pee' || params.status === 'both') && /(?:尿色|颜色).*(?:偏黄|黄色)|(?:偏黄|黄色).*(?:尿色|颜色)/.test(text)) {
    params.peeColor = '黄色'
  }

  const peeCountMatch = text.match(/(?:大概)?(?:尿了?|小便了?)\s*(\d+|[零〇一二两三四五六七八九十百千]+)\s*次/)
  if (peeCountMatch) {
    params.note = peeCountMatch[0]
  } else {
    const diaperNoteMatch = text.match(/尿了一泡|拉了一次|又尿又拉/)
    if (diaperNoteMatch) params.note = diaperNoteMatch[0]
  }

  return params
}

function parseSleep (text: string): Record<string, string> {
  const params: Record<string, string> = {}

  const timeMatches = Array.from(text.matchAll(/(凌晨|早上|上午|中午|下午|晚上|昨晚)?(\d{1,2}|[零〇一二两三四五六七八九十]+)[点:：](\d{1,2}|[零〇一二两三四五六七八九十]+|半)?/g))
  for (const match of timeMatches) {
    const time = clockTimeFromParts(match[2], match[3], match[1])
    if (!time) continue
    const remainder = text.slice((match.index || 0) + match[0].length, (match.index || 0) + match[0].length + 8)
    if (/^(?:入睡|睡着|睡了|睡觉|睡到)/.test(remainder)) params.sleepTime = time
    if (/^(?:醒了|起床)/.test(remainder)) params.wakeTime = time
  }

  if (text.includes('从') && text.includes('睡到') && timeMatches.length >= 2) {
    const sleepTime = clockTimeFromParts(timeMatches[0][2], timeMatches[0][3], timeMatches[0][1])
    const wakeTime = clockTimeFromParts(timeMatches[1][2], timeMatches[1][3], timeMatches[1][1])
    if (sleepTime) params.sleepTime = sleepTime
    if (wakeTime) params.wakeTime = wakeTime
  }

  if (text.includes('哄睡') && /半小时|\d+(?:分钟|分)|[零〇一二两三四五六七八九十]+(?:分钟|分)/.test(text)) {
    params.note = text.match(/哄睡(?:半小时|\d+(?:分钟|分)|[零〇一二两三四五六七八九十]+(?:分钟|分))/)?.[0] || '哄睡'
  }

  return params
}

function parsePump (text: string): Record<string, string> {
  const params: Record<string, string> = {}
  const nums = extractNumbers(text)

  const leftMatch = text.match(/左(?:侧|边)?(?:吸奶|吸了|挤奶|挤了|泵奶|泵了)?\s*(\d+|[零〇一二两三四五六七八九十百千]+)\s*(?:毫升|mL|ml|ML|cc|CC)?/)
  const rightMatch = text.match(/右(?:侧|边)?(?:吸奶|吸了|挤奶|挤了|泵奶|泵了)?\s*(\d+|[零〇一二两三四五六七八九十百千]+)\s*(?:毫升|mL|ml|ML|cc|CC)?/)
  const bothSidesMatch = text.match(/(?:左右|两侧|两边)各?\s*(\d+|[零〇一二两三四五六七八九十百千]+)\s*(?:毫升|mL|ml|ML|cc|CC)?/)

  if (leftMatch) params.leftMl = String(spokenNumberToValue(leftMatch[1]))
  if (rightMatch) params.rightMl = String(spokenNumberToValue(rightMatch[1]))
  if (bothSidesMatch) {
    const amount = String(spokenNumberToValue(bothSidesMatch[1]))
    params.leftMl = amount
    params.rightMl = amount
  }

  const totalMatch = text.match(/(?:一共|总共|总量)\s*(\d+|[零〇一二两三四五六七八九十百千]+)\s*(?:毫升|mL|ml|ML|cc|CC)/)
  if (totalMatch && !leftMatch && !rightMatch && !bothSidesMatch) {
    params.note = `总量${spokenNumberToValue(totalMatch[1])}mL，左右分量未说明`
  }

  if (!leftMatch && !rightMatch && !bothSidesMatch && !totalMatch && nums.length > 0) {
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

  const amountMatch = text.match(/(\d+|[零〇一二两三四五六七八九十百千]+)\s*(?:克|g|G|毫升|mL|ml|cc|CC|勺|份)/)
  if (amountMatch) {
    params.amount = String(spokenNumberToValue(amountMatch[1]))
    if (text.includes('克') || text.includes('g') || text.includes('G')) params.unit = '克 (g)'
    else if (text.includes('毫升') || text.includes('mL') || text.includes('ml') || text.includes('cc') || text.includes('CC')) params.unit = '毫升 (mL)'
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

  const temperature = extractTemperatureValue(text)
  if (temperature) params.temperature = temperature

  if (text.includes('腋下') || text.includes('腋温')) params.part = '腋下'
  else if (text.includes('额头') || text.includes('额温')) params.part = '额头'
  else if (text.includes('耳温') || text.includes('耳朵')) params.part = '耳温'
  else if (text.includes('口腔')) params.part = '口腔'
  else if (text.includes('肛温') || text.includes('肛门')) params.part = '肛温'

  return params
}

function parseMedicine (text: string): Record<string, string> {
  const params: Record<string, string> = {}
  const doseMatches = Array.from(text.matchAll(new RegExp(`(半|${spokenNumberPattern}(?:点[零〇一二两三四五六七八九]+)?|${spokenNumberPattern}半)\\s*(毫升|mL|ml|ML|毫克|mg|MG|微克|mcg|MCG|IU|iu|国际单位|单位|片|包|袋|滴|粒|丸|喷|揿)`, 'g')))
  const doseMatch = doseMatches[doseMatches.length - 1]
  if (doseMatch) {
    const unitMap: Record<string, string> = { '毫升': 'mL', 'ml': 'mL', 'ML': 'mL', '毫克': 'mg', 'MG': 'mg', '微克': 'mcg', 'MCG': 'mcg', 'iu': 'IU', '国际单位': 'IU', '揿': '喷', '袋': '包' }
    params.dosage = String(spokenQuantityToValue(doseMatch[1]))
    params.unit = unitMap[doseMatch[2]] || doseMatch[2]
  }
  if (text.includes('外用')) params.route = '外用'
  else if (text.includes('雾化')) params.route = '雾化'
  else params.route = '口服'

  const actionMatch = text.match(/(?:吃了药|吃药|喂药|用药|服药|服用|喂(?!奶|养)|吃)/)
  const cleanMedicineName = (value: string) => value
    .replace(new RegExp(`(半|${spokenNumberPattern}(?:点[零〇一二两三四五六七八九]+)?|${spokenNumberPattern}半)\\s*(?:毫升|mL|ml|ML|毫克|mg|MG|微克|mcg|MCG|IU|iu|国际单位|单位|片|包|袋|滴|粒|丸|喷|揿).*$`, 'i'), '')
    .replace(/^(?:前天|昨天|昨晚|今天|明天)?(?:凌晨|早上|上午|中午|下午|晚上)?(?:\d{1,2}|[零〇一二两三四五六七八九十]+)(?:[:：]|点)(?:\d{1,2}|[零〇一二两三四五六七八九十]+|半)?(?:整|分)?/, '')
    .replace(/(?:备注|补充|另外).*$/, '')
    .replace(/[，。,.]/g, '')
    .trim()
  const medicineName = cleanMedicineName(actionMatch?.index !== undefined ? text.slice(actionMatch.index + actionMatch[0].length) : text)
    || cleanMedicineName(actionMatch?.index !== undefined ? text.slice(0, actionMatch.index) : '')
  if (medicineName && medicineName !== '雾化') params.name = medicineName.slice(0, 20)
  else if (text.includes('雾化')) params.name = '雾化用药'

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
  const temperatures = extractTemperatureValue(text)
  if (temperatures) params.temperature = temperatures
  if (text.includes('明显') || text.includes('严重')) params.severity = '明显'
  else if (text.includes('一般')) params.severity = '一般'
  else if (text.includes('轻微')) params.severity = '轻微'
  const symptoms = ['发热', '咳嗽', '流鼻涕', '腹泻', '呕吐', '皮疹'].filter(item => text.includes(item))
  if (symptoms.length > 1) params.note = `伴随${symptoms.slice(1).join('、')}`
  return params
}

export function parseSpeechCommand (text: string, customVocabulary: SpeechVocabularyEntry[] = []): ParsedSpeech | null {
  const normalizedText = normalizeSpeechCommand(text, customVocabulary)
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

  const note = mergeNote(params.note, extractExplicitNote(normalizedText))
  params = {
    ...parseCommandDateTime(normalizedText),
    ...params,
    ...parseReminderParams(normalizedText, type),
    ...(note ? { note } : {})
  }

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

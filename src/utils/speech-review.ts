import type { ParsedSpeech } from './speech-parser'

export type SpeechReviewField = {
  key: string
  label: string
  value: string
}

export type VoiceReviewState = {
  text: string
  parsed: ParsedSpeech | null
  requestId?: string
  provider?: string
  correctionFrom: string
  correctionTo: string
}

const feedKindLabels: Record<string, string> = {
  formula: '奶粉喂养',
  breast: '母乳亲喂',
  bottle: '母乳瓶喂'
}

const diaperStatusLabels: Record<string, string> = {
  pee: '小便',
  stool: '大便',
  both: '小便和大便',
  dry: '干爽'
}

const paramLabels: Record<string, string> = {
  date: '日期',
  time: '时间',
  tab: '喂养方式',
  amountMl: '奶量',
  leftMinutes: '左侧时长',
  rightMinutes: '右侧时长',
  status: '尿布状态',
  peeColor: '尿色',
  sleepTime: '入睡时间',
  wakeTime: '醒来时间',
  leftMl: '左侧奶量',
  rightMl: '右侧奶量',
  foodType: '辅食类型',
  amount: '食量',
  unit: '单位',
  reaction: '反应',
  temperature: '体温',
  part: '测量部位',
  name: '药品',
  dosage: '剂量',
  route: '用药方式',
  vaccineName: '疫苗',
  dose: '剂次',
  place: '接种地点',
  symptom: '主要症状',
  severity: '严重程度',
  note: '备注',
  reminderTime: '提醒时间',
  reminderTitle: '提醒事项',
  breastAction: '亲喂动作',
  startSide: '开始侧'
}

const hiddenParams = new Set(['reminderAt', 'voiceRequestId'])

function displayParamValue (key: string, value: string, params: Record<string, string>) {
  if (key === 'tab') return feedKindLabels[value] || value
  if (key === 'status') return diaperStatusLabels[value] || value
  if (key === 'amountMl' || key === 'leftMl' || key === 'rightMl') return `${value} mL`
  if (key === 'leftMinutes' || key === 'rightMinutes') return `${value} 分钟`
  if (key === 'temperature') return `${value}℃`
  if (key === 'amount' && params.unit) return `${value} ${params.unit}`
  if (key === 'dosage' && params.unit) return `${value} ${params.unit}`
  if (key === 'startSide') return value === 'left' ? '左侧' : value === 'right' ? '右侧' : value
  return value
}

export function speechCommandReviewFields (parsed: ParsedSpeech): SpeechReviewField[] {
  const fields: SpeechReviewField[] = []
  for (const [key, value] of Object.entries(parsed.params)) {
    if (!value || hiddenParams.has(key)) continue
    if ((key === 'unit' && (parsed.params.amount || parsed.params.dosage)) || key === 'reminderAt') continue
    fields.push({
      key,
      label: paramLabels[key] || key,
      value: displayParamValue(key, value, parsed.params)
    })
  }
  return fields
}

export function feedKindLabel (value: string) {
  return feedKindLabels[value] || '奶粉喂养'
}


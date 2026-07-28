import { DateTimeValue, nowDateTime } from './records'

export function decodeVoiceParam (value: unknown): string {
  const text = String(value ?? '')
  if (!text) return ''
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

export function decodeVoiceParams (params: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(params || {}).map(([key, value]) => [key, decodeVoiceParam(value)])
  )
}

function isDateValue (value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function isTimeValue (value: string) {
  return /^\d{2}:\d{2}$/.test(value)
}

export function dateTimeFromVoiceParams (params: Record<string, unknown>): DateTimeValue {
  const fallback = nowDateTime()
  const date = decodeVoiceParam(params.date)
  const time = decodeVoiceParam(params.time)

  return {
    date: isDateValue(date) ? date : fallback.date,
    time: isTimeValue(time) ? time : fallback.time
  }
}

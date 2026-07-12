import { DateTimeValue, nowDateTime } from './records'

function isDateValue (value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function isTimeValue (value: string) {
  return /^\d{2}:\d{2}$/.test(value)
}

export function dateTimeFromVoiceParams (params: Record<string, unknown>): DateTimeValue {
  const fallback = nowDateTime()
  const date = String(params.date || '')
  const time = String(params.time || '')

  return {
    date: isDateValue(date) ? date : fallback.date,
    time: isTimeValue(time) ? time : fallback.time
  }
}

import { useEffect, useRef } from 'react'
import Taro from '@tarojs/taro'
import type { ParsedSpeech } from './speech-parser'

export const speechDiagnosticsStorageKey = 'baby-speech-diagnostics'

export type SpeechDiagnosticStage = 'recognized' | 'reviewed' | 'confirmed' | 'page-applied' | 'parse-failed'

export type SpeechDiagnosticEntry = {
  id: string
  createdAt: number
  stage: SpeechDiagnosticStage
  requestId?: string
  provider?: string
  rawText?: string
  type?: string
  params?: Record<string, string>
  route?: string
  page?: string
  applied?: Record<string, unknown>
}

function trimText (value: unknown, maxLength = 160) {
  return String(value ?? '').slice(0, maxLength)
}

function sanitizeStringRecord (value: Record<string, unknown> | undefined) {
  if (!value) return undefined
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, trimText(item)])
  )
}

function normalizeDiagnostic (entry: Omit<SpeechDiagnosticEntry, 'id' | 'createdAt'>): SpeechDiagnosticEntry {
  const now = Date.now()
  return {
    ...entry,
    id: `speech-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: now,
    requestId: trimText(entry.requestId, 80) || undefined,
    provider: trimText(entry.provider, 30) || undefined,
    rawText: trimText(entry.rawText) || undefined,
    type: trimText(entry.type, 30) || undefined,
    params: sanitizeStringRecord(entry.params),
    route: trimText(entry.route, 500) || undefined,
    page: trimText(entry.page, 50) || undefined
  }
}

export function getSpeechDiagnostics (): SpeechDiagnosticEntry[] {
  const saved = Taro.getStorageSync<SpeechDiagnosticEntry[]>(speechDiagnosticsStorageKey)
  return Array.isArray(saved) ? saved : []
}

export function recordSpeechDiagnostic (entry: Omit<SpeechDiagnosticEntry, 'id' | 'createdAt'>) {
  const normalized = normalizeDiagnostic(entry)
  const next = [normalized, ...getSpeechDiagnostics()].slice(0, 30)
  Taro.setStorageSync(speechDiagnosticsStorageKey, next)
  console.info('[speech-diagnostic]', normalized)
  return normalized
}

export function clearSpeechDiagnostics () {
  Taro.removeStorageSync(speechDiagnosticsStorageKey)
}

export function recordParsedSpeechDiagnostic (
  stage: Extract<SpeechDiagnosticStage, 'recognized' | 'reviewed' | 'confirmed'>,
  parsed: ParsedSpeech,
  context: { requestId?: string, provider?: string, rawText?: string, route?: string } = {}
) {
  return recordSpeechDiagnostic({
    stage,
    requestId: context.requestId,
    provider: context.provider,
    rawText: context.rawText || parsed.raw,
    type: parsed.type,
    params: parsed.params,
    route: context.route
  })
}

export function useVoicePageDiagnostics (
  page: string,
  voiceParams: Record<string, string>,
  applied: Record<string, unknown>
) {
  const recordedRequestRef = useRef('')
  const requestId = String(voiceParams.voiceRequestId || '')
  const appliedSnapshot = JSON.stringify(applied)
  const paramsSnapshot = JSON.stringify(voiceParams)

  useEffect(() => {
    if (!requestId || recordedRequestRef.current === requestId) return
    recordedRequestRef.current = requestId
    recordSpeechDiagnostic({
      stage: 'page-applied',
      requestId,
      page,
      params: JSON.parse(paramsSnapshot),
      applied: JSON.parse(appliedSnapshot)
    })
  }, [appliedSnapshot, page, paramsSnapshot, requestId])
}


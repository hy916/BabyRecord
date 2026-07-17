import Taro from '@tarojs/taro'

export type BreastTimerSide = 'left' | 'right'
export type BreastTimerAction = 'start' | 'pause' | 'switch' | 'resume' | 'finish' | 'reset'

export type BreastTimerSession = {
  leftSeconds: number
  rightSeconds: number
  activeSide: BreastTimerSide | null
  lastSide: BreastTimerSide | null
  updatedAt: number
}

export const breastTimerStorageKey = 'baby-active-breast-timer'

function clampSeconds (value: unknown) {
  return Math.max(0, Math.floor(Number(value) || 0))
}

function normalize (value: Partial<BreastTimerSession> | null | undefined): BreastTimerSession | null {
  if (!value) return null
  const activeSide = value.activeSide === 'left' || value.activeSide === 'right' ? value.activeSide : null
  const lastSide = value.lastSide === 'left' || value.lastSide === 'right' ? value.lastSide : activeSide
  return {
    leftSeconds: clampSeconds(value.leftSeconds),
    rightSeconds: clampSeconds(value.rightSeconds),
    activeSide,
    lastSide,
    updatedAt: Number(value.updatedAt) || Date.now()
  }
}

function withElapsedSeconds (session: BreastTimerSession) {
  if (!session.activeSide) return session
  const elapsed = Math.max(0, Math.floor((Date.now() - session.updatedAt) / 1000))
  if (elapsed === 0) return session
  return {
    ...session,
    leftSeconds: session.leftSeconds + (session.activeSide === 'left' ? elapsed : 0),
    rightSeconds: session.rightSeconds + (session.activeSide === 'right' ? elapsed : 0),
    updatedAt: Date.now()
  }
}

export function getBreastTimerSession () {
  const session = normalize(Taro.getStorageSync<Partial<BreastTimerSession>>(breastTimerStorageKey))
  if (!session) return null
  const current = withElapsedSeconds(session)
  if (current !== session) Taro.setStorageSync(breastTimerStorageKey, current)
  return current
}

export function saveBreastTimerSession (session: Partial<BreastTimerSession>) {
  const normalized = normalize(session)
  if (normalized) Taro.setStorageSync(breastTimerStorageKey, normalized)
  return normalized
}

export function clearBreastTimerSession () {
  Taro.removeStorageSync(breastTimerStorageKey)
}

export function controlBreastTimer (action: BreastTimerAction, side?: BreastTimerSide | null) {
  const current = getBreastTimerSession() || {
    leftSeconds: 0,
    rightSeconds: 0,
    activeSide: null,
    lastSide: null,
    updatedAt: Date.now()
  }

  if (action === 'reset') {
    clearBreastTimerSession()
    return { ...current, leftSeconds: 0, rightSeconds: 0, activeSide: null, lastSide: null, updatedAt: Date.now() }
  }

  if (action === 'pause' || action === 'finish') {
    return saveBreastTimerSession({ ...current, activeSide: null, updatedAt: Date.now() })
  }

  const nextSide = side || current.lastSide || current.activeSide || 'left'
  return saveBreastTimerSession({
    ...current,
    activeSide: nextSide,
    lastSide: nextSide,
    updatedAt: Date.now()
  })
}

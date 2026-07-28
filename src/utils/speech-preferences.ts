import Taro from '@tarojs/taro'

export type SpeechConfirmationMode = 'confirm' | 'direct'

export const speechConfirmationModeStorageKey = 'baby-speech-confirmation-mode'

export function normalizeSpeechConfirmationMode (value: unknown): SpeechConfirmationMode {
  return value === 'direct' ? 'direct' : 'confirm'
}

export function getSpeechConfirmationMode (): SpeechConfirmationMode {
  return normalizeSpeechConfirmationMode(Taro.getStorageSync<unknown>(speechConfirmationModeStorageKey))
}

export function saveSpeechConfirmationMode (mode: SpeechConfirmationMode) {
  const normalized = normalizeSpeechConfirmationMode(mode)
  Taro.setStorageSync(speechConfirmationModeStorageKey, normalized)
  return normalized
}

export function shouldShowSpeechReview (mode: SpeechConfirmationMode, parsedSuccessfully: boolean) {
  return mode === 'confirm' || !parsedSuccessfully
}

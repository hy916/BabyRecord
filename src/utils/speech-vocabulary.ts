import Taro from '@tarojs/taro'

export type SpeechVocabularyEntry = {
  from: string
  to: string
}

export const speechVocabularyStorageKey = 'baby-speech-vocabulary'
export const speechVocabularyDefaultsAppliedStorageKey = 'baby-speech-vocabulary-defaults-applied'

export const defaultSpeechVocabulary: SpeechVocabularyEntry[] = [
  { from: '母乳瓶微', to: '母乳瓶喂' },
  { from: '母乳拼喂', to: '母乳瓶喂' },
  { from: '奶瓶微', to: '奶瓶喂' },
  { from: '奶瓶为', to: '奶瓶喂' },
  { from: '亲微', to: '亲喂' },
  { from: '亲味', to: '亲喂' },
  { from: '泵乃', to: '泵奶' },
  { from: '吸乃', to: '吸奶' },
  { from: '换尿不', to: '换尿布' },
  { from: '换尿裤', to: '换尿布' },
  { from: '尿不', to: '尿布' },
  { from: '睡教', to: '睡觉' },
  { from: '辅时', to: '辅食' },
  { from: '体问', to: '体温' },
  { from: '医生菌', to: '益生菌' },
  { from: '益生军', to: '益生菌' },
  { from: '益生君', to: '益生菌' },
  { from: '维生素阿弟', to: '维生素AD' },
  { from: '维生素a d', to: '维生素AD' },
  { from: '维d三', to: '维D3' }
]

export function normalizeSpeechVocabulary (value: unknown): SpeechVocabularyEntry[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  return value.reduce<SpeechVocabularyEntry[]>((entries, item) => {
    const from = String((item as Partial<SpeechVocabularyEntry>)?.from || '').trim().slice(0, 20)
    const to = String((item as Partial<SpeechVocabularyEntry>)?.to || '').trim().slice(0, 20)
    const key = `${from}\u0000${to}`
    if (!from || !to || from === to || seen.has(key)) return entries
    seen.add(key)
    entries.push({ from, to })
    return entries
  }, []).slice(0, 30)
}

function mergeSpeechVocabulary (custom: SpeechVocabularyEntry[], defaults: SpeechVocabularyEntry[]) {
  const seenFrom = new Set<string>()
  return [...normalizeSpeechVocabulary(custom), ...normalizeSpeechVocabulary(defaults)].reduce<SpeechVocabularyEntry[]>((entries, item) => {
    if (seenFrom.has(item.from)) return entries
    seenFrom.add(item.from)
    entries.push(item)
    return entries
  }, []).slice(0, 30)
}

export function getSpeechVocabulary () {
  const saved = normalizeSpeechVocabulary(Taro.getStorageSync<unknown>(speechVocabularyStorageKey))
  if (Taro.getStorageSync<boolean>(speechVocabularyDefaultsAppliedStorageKey)) return saved

  const next = mergeSpeechVocabulary(saved, defaultSpeechVocabulary)
  Taro.setStorageSync(speechVocabularyStorageKey, next)
  Taro.setStorageSync(speechVocabularyDefaultsAppliedStorageKey, true)
  return next
}

export function saveSpeechVocabulary (entries: SpeechVocabularyEntry[]) {
  Taro.setStorageSync(speechVocabularyStorageKey, normalizeSpeechVocabulary(entries))
}

export function speechVocabularyToText (entries: SpeechVocabularyEntry[]) {
  return normalizeSpeechVocabulary(entries).map(item => `${item.from}=${item.to}`).join('\n')
}

export function speechVocabularyFromText (value: string) {
  const entries = String(value || '').split(/\r?\n/).map(line => {
    const [from, ...rest] = line.split(/[=＝>＞→]/)
    return { from, to: rest.join('=').trim() }
  })
  return normalizeSpeechVocabulary(entries)
}

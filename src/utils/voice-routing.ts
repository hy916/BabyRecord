export const feedKindKeys = ['formula', 'breast', 'bottle'] as const
export type FeedKind = typeof feedKindKeys[number]

export function isFeedKind (value: unknown): value is FeedKind {
  return feedKindKeys.includes(String(value) as FeedKind)
}

export function resolveFeedInitialKind ({
  editingKind,
  explicitVoiceKind,
  hasUnfinishedBreast,
  lastKind
}: {
  editingKind?: string
  explicitVoiceKind?: string
  hasUnfinishedBreast: boolean
  lastKind?: string
}): FeedKind {
  if (isFeedKind(editingKind)) return editingKind
  if (isFeedKind(explicitVoiceKind)) return explicitVoiceKind
  if (hasUnfinishedBreast) return 'breast'
  return isFeedKind(lastKind) ? lastKind : 'formula'
}


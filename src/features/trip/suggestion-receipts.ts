import type { PlanDraft } from '../../domain'
import { subjectHash } from './trip-map-index'

const changed = 'playpair:suggestion-reads-changed'
export type Suggestion = PlanDraft['assumptions'][number]

export function suggestionReadKey(userId?: string, tripId?: string) {
  return userId && tripId ? `playpair.suggestion-reads.v1:${encodeURIComponent(userId)}:${encodeURIComponent(tripId)}` : null
}

// Receipts contain neither trip text nor a plan revision. Editing one tip must not reset the others.
export function suggestionVersion({ id, text }: Suggestion) {
  return subjectHash(JSON.stringify([id, text]))
}

export function readSuggestionSnapshot(key: string | null) {
  try { return key === null ? null : window.localStorage.getItem(key) } catch { return null }
}

export function parseSuggestionReads(raw: string | null): Set<string> {
  try {
    const value: unknown = JSON.parse(raw ?? '[]')
    return new Set(Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [])
  } catch { return new Set() }
}

export function markSuggestionsRead(key: string, versions: string[]) {
  try { window.localStorage.setItem(key, JSON.stringify(versions)) } catch { return false }
  // The native storage event only notifies other tabs, not other views in this window.
  window.dispatchEvent(new CustomEvent(changed, { detail: key }))
  return true
}

export function subscribeSuggestionReads(key: string | null, notify: () => void) {
  if (!key) return () => {}
  const local = (event: Event) => { if ((event as CustomEvent<string>).detail === key) notify() }
  const other = (event: StorageEvent) => { if (event.key === null || event.key === key) notify() }
  window.addEventListener(changed, local)
  window.addEventListener('storage', other)
  return () => { window.removeEventListener(changed, local); window.removeEventListener('storage', other) }
}

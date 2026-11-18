const STORAGE_KEY = 'playpair.trip-notes.v1'

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function readNotes(storage: StorageLike): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(Object.entries(parsed).filter(([, value]) => typeof value === 'string')) as Record<string, string>
  } catch {
    return {}
  }
}

export function loadTripNote(tripId: string, storage: StorageLike | null = defaultStorage()): string {
  if (!tripId || !storage) return ''
  return readNotes(storage)[tripId] ?? ''
}

export function saveTripNote(tripId: string, value: string, storage: StorageLike | null = defaultStorage()): void {
  if (!tripId || !storage) return
  const notes = readNotes(storage)
  if (value.trim()) notes[tripId] = value
  else delete notes[tripId]
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(notes))
  } catch {
    // Storage can be unavailable or full; the note simply stays in the current session.
  }
}

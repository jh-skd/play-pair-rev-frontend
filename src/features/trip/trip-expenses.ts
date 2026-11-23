const STORAGE_KEY = 'playpair.trip-expenses.v1'

export type TripExpense = { id: string; label: string; amount: number }

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function readAll(storage: StorageLike): Record<string, TripExpense[]> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, TripExpense[]> = {}
    for (const [tripId, value] of Object.entries(parsed)) {
      if (!Array.isArray(value)) continue
      const entries = value.filter((item): item is TripExpense => Boolean(item)
        && typeof item === 'object'
        && typeof (item as TripExpense).id === 'string'
        && typeof (item as TripExpense).label === 'string'
        && typeof (item as TripExpense).amount === 'number'
        && Number.isFinite((item as TripExpense).amount))
      if (entries.length) result[tripId] = entries
    }
    return result
  } catch {
    return {}
  }
}

export function loadTripExpenses(tripId: string, storage: StorageLike | null = defaultStorage()): TripExpense[] {
  if (!tripId || !storage) return []
  return readAll(storage)[tripId] ?? []
}

export function saveTripExpenses(tripId: string, expenses: TripExpense[], storage: StorageLike | null = defaultStorage()): void {
  if (!tripId || !storage) return
  const all = readAll(storage)
  if (expenses.length) all[tripId] = expenses
  else delete all[tripId]
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(all))
  } catch {
    // Storage can be unavailable or full; the entries stay for this session.
  }
}

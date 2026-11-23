const STORAGE_KEY = 'playpair.trip-cover.v1'
const MAX_DATA_URL = 2_000_000

export type CoverSourceType = 'self' | 'third_party'

export type TripCover = {
  dataUrl: string
  sourceType: CoverSourceType
  sourceName: string
  sourceUrl: string
  author: string
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function validCover(value: unknown): value is TripCover {
  if (!value || typeof value !== 'object') return false
  const cover = value as TripCover
  if (typeof cover.dataUrl !== 'string' || !cover.dataUrl.startsWith('data:image/') || cover.dataUrl.length > MAX_DATA_URL) return false
  if (typeof cover.sourceName !== 'string' || typeof cover.sourceUrl !== 'string' || typeof cover.author !== 'string') return false
  if (cover.sourceType === 'self') {
    return cover.sourceName.trim().length > 0 && (cover.sourceUrl.trim() === '' || /^https?:\/\//i.test(cover.sourceUrl.trim()))
  }
  return cover.sourceType === 'third_party'
    && cover.sourceName.trim().length > 0
    && /^https?:\/\//i.test(cover.sourceUrl.trim())
}

function readAll(storage: StorageLike): Record<string, TripCover> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, TripCover> = {}
    for (const [tripId, value] of Object.entries(parsed)) {
      const candidate = value && typeof value === 'object' ? { ...value, sourceType: (value as Partial<TripCover>).sourceType ?? 'third_party' } : value
      if (validCover(candidate)) result[tripId] = candidate
    }
    return result
  } catch {
    return {}
  }
}

export function loadTripCover(tripId: string, storage: StorageLike | null = defaultStorage()): TripCover | null {
  if (!tripId || !storage) return null
  return readAll(storage)[tripId] ?? null
}

export function saveTripCover(tripId: string, cover: TripCover, storage: StorageLike | null = defaultStorage()): boolean {
  if (!tripId || !storage || !validCover(cover)) return false
  const all = readAll(storage)
  all[tripId] = cover
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(all))
    return true
  } catch {
    return false
  }
}

export function removeTripCover(tripId: string, storage: StorageLike | null = defaultStorage()): void {
  if (!tripId || !storage) return
  const all = readAll(storage)
  delete all[tripId]
  try {
    if (Object.keys(all).length) storage.setItem(STORAGE_KEY, JSON.stringify(all))
    else storage.setItem(STORAGE_KEY, '{}')
  } catch {
    // Nothing else to do; the cover simply remains for this session.
  }
}

/** Compress a user-selected image to a bounded landscape cover. */
export async function prepareCoverFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('not_an_image')
  const bitmap = await createImageBitmap(file)
  try {
    const maxWidth = 1600
    const maxHeight = 900
    const scale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height)
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('canvas_unavailable')
    context.drawImage(bitmap, 0, 0, width, height)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82)
    if (dataUrl.length > MAX_DATA_URL) throw new Error('image_too_large')
    return dataUrl
  } finally {
    bitmap.close()
  }
}

export const COVER_MAX_BYTES = MAX_DATA_URL

import type { TripImage } from '../../domain'
import { api, ApiError } from '../../lib/api'
import { subjectHash } from './trip-map-index'

export type ImageContext = { text: string; localQuery: string; city: string }

const indexes = new Map<string, Map<string, TripImage>>()
const listInflight = new Map<string, Promise<Map<string, TripImage>>>()
const bindInflight = new Map<string, Promise<TripImage | null>>()
const MISS_KEY = 'playpair.image-misses.v1'
const MISS_TTL = 15 * 60 * 1000

function readMisses(): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(MISS_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, number> : {}
  } catch {
    return {}
  }
}

function missKey(tripId: string, subjectKey: string, fingerprint: string) {
  return `${tripId}:${subjectKey}:${fingerprint}`
}

function knownMiss(key: string) {
  const misses = readMisses()
  return (misses[key] ?? 0) > Date.now()
}

function recordMiss(key: string) {
  try {
    const misses = readMisses()
    const now = Date.now()
    for (const [entry, expires] of Object.entries(misses)) if (expires <= now) delete misses[entry]
    misses[key] = now + MISS_TTL
    sessionStorage.setItem(MISS_KEY, JSON.stringify(misses))
  } catch {
    // The session simply retries without a negative cache.
  }
}

export function imageSubjectKey(kind: 'place' | 'destination', value: string, city = '', country = '') {
  return subjectHash([kind, value.trim(), city.trim(), country.trim().toUpperCase()].join('\u0000'))
}

export function imageFingerprint(kind: string, contexts: ImageContext[], country: string) {
  return subjectHash([kind, country.trim().toUpperCase(), ...contexts.map((context) => `${context.text}\u0001${context.localQuery}\u0001${context.city}`)].join('\u0000'))
}

export async function loadTripImageIndex(token: string, tripId: string): Promise<Map<string, TripImage>> {
  const cached = indexes.get(tripId)
  if (cached) return cached
  const existing = listInflight.get(tripId)
  if (existing) return existing
  const request = api.listTripImages(token, tripId)
    .then((result) => {
      const index = new Map<string, TripImage>()
      for (const image of result.images) index.set(image.subject_key, image)
      indexes.set(tripId, index)
      return index
    })
    .finally(() => { listInflight.delete(tripId) })
  listInflight.set(tripId, request)
  return request
}

export async function bindTripImage(token: string, tripId: string, subjectKey: string, body: {
  kind: 'place' | 'destination'
  fingerprint: string
  country?: string
  contexts: ImageContext[]
}): Promise<TripImage | null> {
  const key = missKey(tripId, subjectKey, body.fingerprint)
  if (knownMiss(key)) return null
  const existing = bindInflight.get(key)
  if (existing) return existing
  const request = api.resolveTripImage(token, tripId, subjectKey, {
    kind: body.kind,
    fingerprint: body.fingerprint,
    ...(body.country ? { country: body.country } : {}),
    queries: body.contexts.map((context) => ({
      text: context.text,
      ...(context.localQuery ? { local_query: context.localQuery } : {}),
      ...(context.city ? { city: context.city } : {}),
    })),
  })
    .then((image) => {
      const index = indexes.get(tripId) ?? new Map<string, TripImage>()
      index.set(image.subject_key, image)
      indexes.set(tripId, index)
      return image
    })
    .catch((error) => {
      // Only a confirmed "no verified image" is remembered. A timeout or a
      // provider outage must be retried on the next view.
      if (error instanceof ApiError && (error.status === 404 || error.code === 'not_found')) recordMiss(key)
      return null
    })
    .finally(() => { bindInflight.delete(key) })
  bindInflight.set(key, request)
  return request
}

export function clearLegacyImageState() {
  indexes.clear()
  listInflight.clear()
  bindInflight.clear()
}

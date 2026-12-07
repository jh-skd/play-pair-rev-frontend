import { useEffect, useMemo, useRef, useState } from 'react'
import type { GlobalPlace, PlanActivity, PlanDraft, TripPlace } from '../../domain'
import { api, ApiError } from '../../lib/api'
import { dateKeyInTimezone } from '../../lib/format'
import { isStationName } from './map-locations'
import { bindTripPlaces, exactAmapHit, exactSearchName, geocodingInput } from './trip-place-bindings'
import {
  mapSubjects, placeFromTripPlace, precisionOf, type MapPointKind, type MapPrecision, type MapSubject,
} from './trip-map-index'

export type MapPoint = {
  key: string
  label: string
  place: GlobalPlace | null
  /** exact = venue; entrance/area = a named parent; city = only a city reference. */
  precision: MapPrecision
  kind: MapPointKind
  confirmed: boolean
}

export type MapStop = {
  index: number
  activity: PlanActivity
  date: string
  points: MapPoint[]
}

export type MapStatus = 'loading' | 'ready' | 'failed'

type Index = Record<string, TripPlace>

const MAX_CONCURRENCY = 4
const indexes = new Map<string, Index>()
const loadedAt = new Map<string, number>()
const LIST_TTL = 30_000
const listInflight = new Map<string, Promise<Index>>()
const resolveInflight = new Map<string, Promise<TripPlace | null>>()
const FAIL_KEY = 'playpair.place-failures.v2'
const FAIL_TTL = 2 * 60 * 1000

function readFailures(): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(FAIL_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, number> : {}
  } catch {
    return {}
  }
}

function failureKey(tripId: string, subject: MapSubject) {
  return `${tripId}:${subject.key}:${geocodingInput(subject).fingerprint}`
}

function knownFailure(key: string) {
  return (readFailures()[key] ?? 0) > Date.now()
}

function recordFailure(key: string) {
  try {
    const failures = readFailures()
    const now = Date.now()
    for (const [entry, expires] of Object.entries(failures)) if (expires <= now) delete failures[entry]
    failures[key] = now + FAIL_TTL
    sessionStorage.setItem(FAIL_KEY, JSON.stringify(failures))
  } catch {
    // Without storage the next view simply retries.
  }
}

function clearFailure(key: string) {
  try {
    const failures = readFailures()
    if (failures[key] === undefined) return
    delete failures[key]
    sessionStorage.setItem(FAIL_KEY, JSON.stringify(failures))
  } catch {
    // Nothing to clear.
  }
}

function pointBody(subject: MapSubject, force = false) {
  return {
    ...geocodingInput(subject),
    kind: subject.kind,
    country: subject.country,
    force,
  }
}

function resolveSubject(token: string, tripId: string, subject: MapSubject, force = false): Promise<TripPlace | null> {
  if (subject.kind === 'generic') return Promise.resolve(null)
  const failKey = failureKey(tripId, subject)
  if (!force && knownFailure(failKey)) return Promise.resolve(null)
  const key = `${tripId}:${subject.key}:${subject.fingerprint}:${force ? 'f' : 'n'}`
  const existing = resolveInflight.get(key)
  if (existing) return existing
  const request = (async () => {
    let saved: TripPlace | null = null
    let unavailable = false
    try {
      saved = await api.resolveTripPlace(token, tripId, subject.key, pointBody(subject, force))
      if (saved.coordinate && bindTripPlaces([subject], { [subject.key]: saved })[subject.key]) {
        clearFailure(failKey)
        return saved
      }
    } catch (error) {
      unavailable = error instanceof ApiError && (error.status === 0 || error.status === 408 || error.status >= 500)
      if (!unavailable) return null // Never retry an auth or quota denial through a different endpoint.
    }
    const name = exactSearchName(subject)
    if (name) {
      try {
        const result = await api.searchPlaces(token, name, '440100')
        const verified = exactAmapHit(subject, result.places)
        if (verified) { clearFailure(failKey); return verified }
      } catch { /* Keep failed or ambiguous hits retryable. */ }
    }
    if (unavailable) recordFailure(failKey)
    return saved
  })()
    .finally(() => { resolveInflight.delete(key) })
  resolveInflight.set(key, request)
  return request
}

async function loadPersisted(token: string, tripId: string): Promise<Index> {
  const cached = indexes.get(tripId)
  if (cached && Date.now() - (loadedAt.get(tripId) ?? 0) < LIST_TTL) return cached
  const existing = listInflight.get(tripId)
  if (existing) return existing
  const request = api.listTripPlaces(token, tripId)
    .then((result) => {
      const index: Index = {}
      for (const place of result.places) index[place.subject_key] = place
      indexes.set(tripId, index)
      loadedAt.set(tripId, Date.now())
      return index
    })
    .finally(() => { listInflight.delete(tripId) })
  listInflight.set(tripId, request)
  return request
}

async function resolveMissing(
  token: string,
  tripId: string,
  subjects: MapSubject[],
  known: Index,
  onPoint: (place: TripPlace) => void,
  onSettled: () => void,
  active: () => boolean,
) {
  const queue = subjects.filter((subject) => subject.kind !== 'generic' && !known[subject.key])
    .sort((a, b) => Number(!!exactSearchName(b)) - Number(!!exactSearchName(a)))
  let cursor = 0
  async function worker() {
    while (cursor < queue.length && active()) {
      const subject = queue[cursor++]
      const place = await resolveSubject(token, tripId, subject)
      if (!active()) return
      if (place) onPoint(place)
      onSettled()
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENCY, queue.length) }, worker))
}

/** Persist map points after a save even when the tools panel is collapsed. */
export async function prefetchTripPlaces(token: string | undefined, tripId: string | undefined, draft: PlanDraft | null) {
  if (!token || !tripId || !draft) return
  const subjects = mapSubjects(draft)
  if (!subjects.length) return
  let known: Index
  try {
    known = await loadPersisted(token, tripId)
  } catch {
    known = indexes.get(tripId) ?? {}
  }
  await resolveMissing(token, tripId, subjects, bindTripPlaces(subjects, known), (place) => {
    indexes.set(tripId, { ...(indexes.get(tripId) ?? {}), [place.subject_key]: place })
  }, () => undefined, () => true)
}

/** Trip-scoped loader shared by the map and the place list. */
export function useTripMapLocations(token: string | undefined, draft: PlanDraft | null, tripId: string | undefined) {
  const [index, setIndex] = useState<Index>({})
  const [status, setStatus] = useState<MapStatus>('loading')
  const [pending, setPending] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const mounted = useRef(true)
  const subjects = useMemo(() => mapSubjects(draft), [draft])
  const signature = useMemo(() => (draft
    ? JSON.stringify({
      timezone: draft.timezone,
      destinations: draft.destinations,
      activities: (draft.activities ?? []).map((activity) => [activity.start, activity.end, activity.location]),
    })
    : ''), [draft])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const enabled = Boolean(token && draft && tripId)

  useEffect(() => {
    if (!enabled) return
    let active = true
    const stop = () => !active || !mounted.current
    async function load() {
      const cached = indexes.get(tripId!) ?? {}
      setStatus(Object.keys(cached).length ? 'ready' : 'loading')
      let known: Index = {}
      try {
        known = await loadPersisted(token!, tripId!)
        if (stop()) return
        setIndex((current) => {
          const merged = { ...known, ...current }
          indexes.set(tripId!, merged)
          return merged
        })
        setStatus('ready')
      } catch {
        if (stop()) return
        known = indexes.get(tripId!) ?? {}
        setIndex(known)
        setStatus('failed')
      }
      const bound = bindTripPlaces(subjects, known)
      const missing = subjects.filter((subject) => subject.kind !== 'generic' && !bound[subject.key])
      setPending(missing.length)
      if (!missing.length) return
      let remaining = missing.length
      await resolveMissing(token!, tripId!, subjects, bound, (place) => {
        if (stop()) return
        setIndex((current) => {
          const merged = { ...current, [place.subject_key]: place }
          indexes.set(tripId!, merged)
          return merged
        })
      }, () => {
        if (stop()) return
        remaining -= 1
        setPending(remaining)
      }, () => !stop())
    }
    void load()
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, signature, token, tripId])

  const stops = useMemo(() => {
    const bound = bindTripPlaces(subjects, index)
    const byActivity = new Map<number, MapSubject[]>()
    for (const subject of subjects) {
      const list = byActivity.get(subject.activityIndex) ?? []
      list.push(subject)
      byActivity.set(subject.activityIndex, list)
    }
    return (draft?.activities ?? []).map((activity, activityIndex): MapStop => {
      const points = (byActivity.get(activityIndex) ?? [])
        .sort((left, right) => left.pointIndex - right.pointIndex)
        .map((subject): MapPoint => {
          const saved = bound[subject.key]
          return {
            key: subject.key,
            label: subject.label,
            place: saved ? placeFromTripPlace(saved) : null,
            precision: precisionOf(saved, subject.kind),
            kind: subject.kind,
            confirmed: saved?.confirmed ?? false,
          }
        })
      // A compound row resolved at least one of its named places. An
      // unresolved sibling can borrow that activity's verified centre as an
      // explicitly labelled area; a station never borrows a city centre.
      const donor = points.find((point) => point.place && point.kind === 'place' && point.precision !== 'city')
      if (donor?.place) {
        for (const point of points) {
          if (point.place || point.kind !== 'place' || isStationName(point.label)) continue
          point.place = { ...donor.place, id: `area:${donor.place.id}`, source: 'area' }
          point.precision = 'area'
        }
      }
      return { index: activityIndex, activity, date: dateKeyInTimezone(activity.start, draft?.timezone ?? ''), points }
    })
  }, [draft, index, subjects])

  const destination = useMemo<GlobalPlace | null>(() => {
    for (const stop of stops) {
      for (const point of stop.points) if (point.place) return point.place
    }
    return null
  }, [stops])

  async function retryStop(activityIndex: number) {
    if (!token || !tripId) return
    const targets = subjects.filter((subject) => subject.activityIndex === activityIndex && subject.kind !== 'generic' && !index[subject.key]?.confirmed)
    if (!targets.length) return
    setPending((value) => value + targets.length)
    for (const subject of targets) {
      const place = await resolveSubject(token, tripId, subject, true)
      if (!mounted.current) return
      setPending((value) => Math.max(0, value - 1))
      if (place) {
        setIndex((current) => {
          const merged = { ...current, [place.subject_key]: place }
          indexes.set(tripId, merged)
          return merged
        })
      }
    }
  }

  async function setManualPoint(activityIndex: number, pointKey: string, place: GlobalPlace) {
    const subject = subjects.find(item => item.key === pointKey && item.activityIndex === activityIndex)
    if (!token || !tripId || !subject) throw new Error('Cannot save this trip point')
    const saved = await api.resolveTripPlace(token, tripId, subject.key, {
      ...pointBody(subject, true),
      manual: {
        id: place.id, name: place.name, address: place.address, source: place.source,
        country_code: place.country_code, coordinate: place.coordinate,
      },
    })
    if (!mounted.current) return
    setIndex(current => {
      const merged = { ...current, [saved.subject_key]: saved }
      indexes.set(tripId, merged)
      return merged
    })
  }

  return {
    stops: enabled ? stops : [],
    status: enabled ? status : 'ready',
    pending: enabled ? pending : 0,
    destination: enabled ? destination : null,
    retry: () => setAttempt((value) => value + 1),
    retryStop,
    setManualPoint,
  }
}

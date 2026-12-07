import { guangzhouVenue } from './trip-place-names'
import type { PlanDraft, TripPlace } from '../../domain'
import {
  cityForLocation, cleanLocationName, countryForPlan, isGenericMapPart, locationParts, pickCityContext, transitSegments,
} from './map-locations'

export type MapPointKind = 'place' | 'transit' | 'generic'
export type MapPrecision = 'exact' | 'entrance' | 'area' | 'city' | 'unresolved' | 'generic'

export type MapSubject = {
  key: string
  label: string
  kind: MapPointKind
  city: string
  country: string
  fingerprint: string
  destinations: string[]
  activityIndex: number
  pointIndex: number
}

/** Stable 64-bit FNV-1a hex; server treats the key as opaque. */
export function subjectHash(value: string): string {
  let hash = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(value)) {
    hash ^= BigInt(byte)
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn
  }
  return hash.toString(16)
}

type SubjectLabel = { label: string; kind: MapPointKind; city: string }

/**
 * A compound row such as 札幌・二条市场、大通公园、札幌电视塔 names
 * several places. Querying the whole string can only fail; each named stop
 * must become its own subject, while the leading city stays as context.
 */
function activityLabels(location: string, destinations: string[], cityContext: string): SubjectLabel[] {
  const segments = transitSegments(location)
  if (segments) {
    const legs = segments
      .flatMap((segment) => cleanLocationName(segment).split(/[/／]/))
      .map((segment) => segment.trim())
      .filter(Boolean)
      .slice(0, 4)
    return legs.map((label) => {
      const matched = destinations.find((destination) => label.includes(cleanLocationName(destination)))
      return {
        label,
        kind: isGenericMapPart(label) ? 'generic' : 'transit',
        city: matched ?? '',
      }
    })
  }
  const parts = locationParts(location).map(cleanLocationName).filter(Boolean)
  let compoundCity = ''
  if (parts.length > 1) {
    const head = parts[0]
    const matched = destinations.find((destination) => cleanLocationName(destination) === head)
    const venue = guangzhouVenue(head, destinations)
    const repeatedAlias = venue && parts.slice(1).some(part => guangzhouVenue(part, destinations)?.name === venue.name)
    if (matched && (!venue || repeatedAlias)) {
      compoundCity = head
      parts.shift()
    }
  }
  const kept = parts.filter((part) => !isGenericMapPart(part))
  const labels = (kept.length ? kept : [cleanLocationName(location)]).slice(0, 4)
  return labels.filter(Boolean).map((label) => ({
    label,
    kind: isGenericMapPart(label) || /^(?:near the hotel|(?:tea(?:house)?|breakfast|lunch|dinner) near the hotel|hotel (?:breakfast|rest)|local [\p{L} -]+ eatery|[\p{L} -]+ heritage teahouse|or remaining .+ lanes)$/iu.test(label) ? 'generic' : 'place',
    city: cityForLocation(label, destinations, compoundCity || cityContext),
  }))
}

export function mapSubjects(draft: PlanDraft | null): MapSubject[] {
  if (!draft) return []
  const destinations = [...new Set((draft.destinations ?? []).map((item) => item.trim()).filter(Boolean))]
  const activities = draft.activities ?? []
  const cityContext = pickCityContext(destinations, activities)
  const country = countryForPlan(draft.timezone)
  const destinationSignature = destinations.join('\u0000')
  const subjects: MapSubject[] = []
  for (const [activityIndex, activity] of activities.entries()) {
    for (const [pointIndex, item] of activityLabels(activity.location, destinations, cityContext).entries()) {
      const fingerprint = subjectHash([draft.timezone, destinationSignature, item.label, item.city, country].join('\u0000'))
      subjects.push({
        key: subjectHash([activityIndex, pointIndex, fingerprint].join('\u0000')),
        label: item.label,
        kind: item.kind,
        city: item.city,
        country,
        fingerprint,
        destinations,
        activityIndex,
        pointIndex,
      })
    }
  }
  return subjects
}

export function placeFromTripPlace(point: TripPlace) {
  if (!point.coordinate) return null
  return {
    id: point.place_id,
    name: point.name || point.label,
    address: point.address,
    coordinate: point.coordinate,
    country_code: point.country_code,
    source: point.source,
  }
}

export function precisionOf(point: TripPlace | undefined, fallbackKind: MapPointKind): MapPrecision {
  if (!point) return fallbackKind === 'generic' ? 'generic' : 'unresolved'
  const precision = point.precision as MapPrecision
  return precision ?? (point.coordinate ? 'exact' : 'unresolved')
}

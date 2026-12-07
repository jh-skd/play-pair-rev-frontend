import type { TripPlace } from '../../domain'
import { cityOrVenue, guangzhouVenue } from './trip-place-names'
import { subjectHash, type MapSubject } from './trip-map-index'

function identity(s: MapSubject) {
  return s.kind === 'place' && s.country === 'CN' && cityOrVenue(s.city) ? guangzhouVenue(s.label, s.destinations) : undefined
}

export function geocodingInput(s: MapSubject) {
  const identityForStop = identity(s)
  if (!identityForStop) return { label: s.label, city: s.city, destinations: s.destinations, fingerprint: s.fingerprint }
  return { label: identityForStop.name, city: '广州', destinations: ['广州'], fingerprint: subjectHash(`gz-poi-v1:${s.fingerprint}`) }
}

function inGuangzhou(p: TripPlace) {
  const c = p.coordinate
  // Sanity check for these central-city venues, not a substitute for a venue match.
  return p.country_code === 'CN' && c && c.longitude >= 113.15 && c.longitude <= 113.46 && c.latitude >= 22.98 && c.latitude <= 23.23
}

export function bindTripPlaces(subjects: MapSubject[], raw: Record<string, TripPlace>): Record<string, TripPlace> {
  const out: Record<string, TripPlace> = {}
  const saved = Object.values(raw)
  for (const s of subjects) {
    const direct = raw[s.key], id = identity(s)
    if (s.kind === 'generic' && !direct?.confirmed) continue
    if (!id || (direct?.confirmed && direct.coordinate)) { if (direct) out[s.key] = direct; continue }
    function valid(p: TripPlace) {
      if (!inGuangzhou(p) || p.kind === 'generic' || !['exact','entrance','area'].includes(p.precision)) return false
      // A named street or island stays the same venue when an old A → B row becomes a walking visit.
      if (p.kind !== s.kind && (p.precision !== 'exact' || id?.area)) return false
      if (guangzhouVenue(p.label, s.destinations)?.name !== id?.name) return false
      // Area-level estimates may use their parent feature's name but never become a venue pin.
      return (id?.area && p.precision === 'area') || guangzhouVenue(p.name, s.destinations)?.name === id?.name
    }
    const candidates = direct && valid(direct) ? [direct] : saved.filter(valid)
    const first = candidates[0]
    if (!first?.coordinate || candidates.some(p => !p.coordinate || Math.abs(p.coordinate.longitude-first.coordinate!.longitude) > 0.0005 || Math.abs(p.coordinate.latitude-first.coordinate!.latitude) > 0.0005)) continue
    out[s.key] = { ...first, subject_key: s.key, label: s.label, precision: id.area ? 'area' : first.precision, confirmed: first === direct && first.confirmed }
  }
  return out
}

/** Accept an unambiguous provider POI as a display fallback, never as a manual confirmation. */
export function exactSearchName(s: MapSubject) {
  const id = identity(s)
  return id && !id.area ? id.name : null
}
type AmapHit = { id: string; name: string; address: string; coordinate: NonNullable<TripPlace['coordinate']>; source: 'amap' }
export function exactAmapHit(s: MapSubject, hits: AmapHit[]): TripPlace | null {
  const name = exactSearchName(s)
  if (!name) return null
  const candidates: Record<string, TripPlace> = {}
  for (const h of hits) {
    if (!h.id || !h.address.includes('广州') || guangzhouVenue(h.name, s.destinations)?.name !== name) continue
    // Use provider ID for identity, but keep our synthetic key out of persistent trip records.
    candidates['poi:'+h.id] = {subject_key:'poi:'+h.id, label:s.label, kind:s.kind, country_code:'CN', source:h.source, coordinate:h.coordinate,
      name:h.name, address:h.address, place_id:h.id, confirmed:false, precision:'exact', resolved_at:new Date().toISOString()}
  }
  // Two distinct provider IDs can share a building or an entrance coordinate.
  if (Object.keys(candidates).length !== 1) return null
  return bindTripPlaces([s], candidates)[s.key] ?? null
}

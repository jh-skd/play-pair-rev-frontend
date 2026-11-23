import type { components } from '../../api/openapi'
import { isSupportedCoordinate } from './map-viewport'

type Place = components['schemas']['Place']
type WalkingRoute = components['schemas']['WalkingRoute']
type WalkingRequest = components['schemas']['WalkingRouteRequest']

export type WalkingQueryState =
  | { kind: 'idle' | 'loading' | 'cancelled' }
  | { kind: 'success'; route: WalkingRoute }
  | { kind: 'error'; error: unknown }

export function availableMapPlaces(places: Place[]): Place[] {
  const seen = new Set<string>()
  return places.filter((place) => {
    if (!place.id || !place.name.trim() || place.source !== 'amap' || !isSupportedCoordinate(place.coordinate) || seen.has(place.id)) return false
    seen.add(place.id)
    return true
  })
}

export function walkingEndpoints(places: Place[], originId: string, destinationId: string): WalkingRequest | null {
  const available = availableMapPlaces(places)
  const origin = available.find((place) => place.id === originId)
  const destination = available.find((place) => place.id === destinationId)
  if (!origin || !destination || origin.id === destination.id ||
    (origin.coordinate.longitude === destination.coordinate.longitude && origin.coordinate.latitude === destination.coordinate.latitude)) return null
  return { origin: origin.coordinate, destination: destination.coordinate }
}

// Abort is advisory: the generation also rejects responses from transports that finish after cancellation.
export function createWalkingQuery(
  load: (body: WalkingRequest, signal: AbortSignal) => Promise<WalkingRoute>,
  report: (state: WalkingQueryState) => void,
) {
  let generation = 0
  let controller: AbortController | null = null
  function invalidate() {
    generation += 1
    controller?.abort()
    controller = null
  }
  return {
    async run(body: WalkingRequest) {
      invalidate()
      const current = generation
      const request = new AbortController()
      controller = request
      report({ kind: 'loading' })
      try {
        const route = await load(body, request.signal)
        if (generation === current && !request.signal.aborted) report({ kind: 'success', route })
      } catch (error) {
        if (generation === current && !request.signal.aborted) report({ kind: 'error', error })
      } finally {
        if (generation === current) controller = null
      }
    },
    cancel() { invalidate(); report({ kind: 'cancelled' }) },
    dispose: invalidate,
  }
}

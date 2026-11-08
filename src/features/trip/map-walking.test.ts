import { describe, expect, it, vi } from 'vitest'
import type { components } from '../../api/openapi'
import { availableMapPlaces, createWalkingQuery, walkingEndpoints, type WalkingQueryState } from './map-walking'

type WalkingRoute = components['schemas']['WalkingRoute']
const first: components['schemas']['Place'] = { id: 'lake', name: '西湖', address: '杭州', coordinate: { longitude: 120.1, latitude: 30.2 }, source: 'amap' }
const second: components['schemas']['Place'] = { id: 'park', name: '公园', address: '杭州', coordinate: { longitude: 120.12, latitude: 30.22 }, source: 'amap' }
const body = { origin: first.coordinate, destination: second.coordinate }
const route: WalkingRoute = { ...body, mode: 'walking', source: 'amap', distance_meters: 1860, duration_seconds: 1540 }

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((resolveValue, rejectValue) => { resolve = resolveValue; reject = rejectValue })
  return { promise, resolve, reject }
}

describe('walking point selection', () => {
  it('deduplicates verified POIs and drops unsupported coordinates or missing IDs', () => {
    expect(availableMapPlaces([first, second, first, { ...first, id: '' }, { ...second, coordinate: { longitude: Number.NaN, latitude: 30.2 } }, { ...second, id: 'outside', coordinate: { longitude: 2, latitude: 48 } }])).toEqual([first, second])
  })

  it('requires two real selected IDs instead of interpreting itinerary names as coordinates', () => {
    expect(walkingEndpoints([first, second], first.id, second.id)).toEqual(body)
    expect(walkingEndpoints([first, second], '西湖', second.id)).toBeNull()
    expect(walkingEndpoints([first, second], '', second.id)).toBeNull()
    expect(walkingEndpoints([first, second], first.id, first.id)).toBeNull()
    expect(walkingEndpoints([first, { ...second, coordinate: first.coordinate }], first.id, second.id)).toBeNull()
    expect(walkingEndpoints([first], first.id, second.id)).toBeNull()
  })

  it('supports swapping endpoints without changing the selected places', () => {
    expect(walkingEndpoints([first, second], second.id, first.id)).toEqual({ origin: second.coordinate, destination: first.coordinate })
    expect(first.coordinate).toEqual(body.origin)
  })
})

describe('walking query lifecycle', () => {
  it('aborts an old lookup and ignores its late result after changing selection', async () => {
    const old = deferred<WalkingRoute>()
    const recent = deferred<WalkingRoute>()
    const signals: AbortSignal[] = []
    const states: WalkingQueryState[] = []
    const load = vi.fn((_body: components['schemas']['WalkingRouteRequest'], signal: AbortSignal) => {
      signals.push(signal)
      return signals.length === 1 ? old.promise : recent.promise
    })
    const query = createWalkingQuery(load, (state) => states.push(state))
    const firstRequest = query.run(body)
    const secondRequest = query.run({ origin: second.coordinate, destination: first.coordinate })
    expect(signals[0].aborted).toBe(true)
    const reversed = { ...route, origin: second.coordinate, destination: first.coordinate }
    recent.resolve(reversed)
    await secondRequest
    old.resolve(route)
    await firstRequest
    expect(states).toEqual([{ kind: 'loading' }, { kind: 'loading' }, { kind: 'success', route: reversed }])
    query.dispose()
  })

  it('cancel discards a late transport failure and allows a fresh manual retry', async () => {
    const cancelled = deferred<WalkingRoute>()
    let signal: AbortSignal | undefined
    const load = vi.fn((_body: components['schemas']['WalkingRouteRequest'], currentSignal: AbortSignal) => {
      signal = currentSignal
      return load.mock.calls.length === 1 ? cancelled.promise : Promise.resolve(route)
    })
    const states: WalkingQueryState[] = []
    const query = createWalkingQuery(load, (state) => states.push(state))
    const pending = query.run(body)
    query.cancel()
    expect(signal?.aborted).toBe(true)
    cancelled.reject(new Error('late network failure'))
    await pending
    expect(states).toEqual([{ kind: 'loading' }, { kind: 'cancelled' }])
    await query.run(body)
    expect(states.at(-1)).toEqual({ kind: 'success', route })
    query.dispose()
  })

  it('does not update an unmounted view and preserves ordinary service failures', async () => {
    const pending = deferred<WalkingRoute>()
    const states: WalkingQueryState[] = []
    const query = createWalkingQuery(() => pending.promise, (state) => states.push(state))
    const result = query.run(body)
    query.dispose()
    pending.resolve(route)
    await result
    expect(states).toEqual([{ kind: 'loading' }])
    const error = { status: 429, code: 'rate_limited' }
    const failing = createWalkingQuery(async () => { throw error }, (state) => states.push(state))
    await failing.run(body)
    expect(states.at(-1)).toEqual({ kind: 'error', error })
    failing.dispose()
  })
})

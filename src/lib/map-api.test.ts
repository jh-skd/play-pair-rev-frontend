import { describe, expect, it, vi } from 'vitest'
import type { components } from '../api/openapi'
import { ApiClient, type FetchLike } from './api'

function pendingTransport() {
  let calls = 0
  const fetcher: FetchLike = async (_input, init) => {
    calls += 1
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    })
  }
  return { fetcher, calls: () => calls }
}

describe('walking route API client', () => {
  const body: components['schemas']['WalkingRouteRequest'] = {
    origin: { longitude: 120.1, latitude: 30.2 },
    destination: { longitude: 120.12, latitude: 30.22 },
  }
  const route: components['schemas']['WalkingRoute'] = {
    ...body, mode: 'walking', source: 'amap', distance_meters: 1860, duration_seconds: 1540,
  }

  it('posts only the two coordinates with bearer auth and preserves the provider estimate', async () => {
    const fetcher = vi.fn<FetchLike>().mockResolvedValue(new Response(JSON.stringify(route)))
    const client = new ApiClient(fetcher, '/api')
    await expect(client.getWalkingRoute('walking-token', body)).resolves.toEqual(route)
    expect(fetcher).toHaveBeenCalledOnce()
    const [url, init] = fetcher.mock.calls[0]
    expect(String(url)).toBe('/api/routes/walking')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual(body)
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer walking-token')
  })

  it.each([
    [401, 'unauthenticated'], [404, 'not_found'], [422, 'invalid_input'],
    [429, 'rate_limited'], [429, 'quota_exceeded'], [503, 'dependency_unavailable'],
  ])('preserves route error %s/%s without automatic retry', async (status, code) => {
    const fetcher = vi.fn<FetchLike>().mockResolvedValue(new Response(JSON.stringify({ error: code }), { status }))
    const client = new ApiClient(fetcher, '/api')
    await expect(client.getWalkingRoute('token', body)).rejects.toMatchObject({ status, code })
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it.each([
    { ...route, duration_seconds: 0 },
    { ...route, distance_meters: -1 },
    { ...route, distance_meters: 1.5 },
    { ...route, mode: 'driving' },
    { ...route, source: 'invented' },
    { ...route, origin: body.destination },
    { ...route, destination: null },
    {},
  ])('rejects malformed or mismatched route data %#', async (payload) => {
    const client = new ApiClient(async () => new Response(JSON.stringify(payload)), '/api')
    await expect(client.getWalkingRoute('token', body)).rejects.toMatchObject({ status: 502, code: 'invalid_json' })
  })

  it('cancels the walking lookup and can retry with a fresh signal', async () => {
    const transport = pendingTransport()
    const client = new ApiClient(transport.fetcher, '/api')
    const controller = new AbortController()
    const lookup = client.getWalkingRoute('token', body, controller.signal)
    controller.abort()
    await expect(lookup).rejects.toMatchObject({ code: 'request_cancelled' })
    expect(transport.calls()).toBe(1)
    await expect(client.getWalkingRoute('token', body, controller.signal)).rejects.toMatchObject({ code: 'request_cancelled' })
    expect(transport.calls()).toBe(1)
  })

  it('bounds walking requests to the existing 15 second timeout', async () => {
    vi.useFakeTimers()
    const transport = pendingTransport()
    const client = new ApiClient(transport.fetcher, '/api')
    const rejection = expect(client.getWalkingRoute('token', body)).rejects.toMatchObject({ status: 408, code: 'request_timeout' })
    await vi.advanceTimersByTimeAsync(15_000)
    await rejection
    expect(transport.calls()).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})

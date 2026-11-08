import { afterEach, describe, expect, it, vi } from 'vitest'
import type { components } from '../api/openapi'
import { ApiClient, type FetchLike } from './api'

const viewport: components['schemas']['StaticMapRequest'] = {
  center: { longitude: 120.1, latitude: 30.2 },
  zoom: 13,
  width: 640,
  height: 400,
  markers: [{ coordinate: { longitude: 120.1, latitude: 30.2 }, label: 'A' }],
}

const pngBytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+axtUAAAAASUVORK5CYII='), (character) => character.charCodeAt(0))

function imageResponse() {
  return new Response(pngBytes.slice(), { headers: { 'Content-Type': 'image/png' } })
}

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

afterEach(() => vi.useRealTimers())

describe('static map API client', () => {
  it('posts the canonical viewport with bearer auth and returns a PNG Blob', async () => {
    const calls: Array<{ input: string; init?: RequestInit }> = []
    const client = new ApiClient(async (input, init) => {
      calls.push({ input: String(input), init })
      return imageResponse()
    }, '/api')

    const blob = await client.renderStaticMap('map-token', viewport)

    expect(blob).toBeInstanceOf(Blob)
    expect(blob.type).toBe('image/png')
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(pngBytes)
    expect(calls).toHaveLength(1)
    expect(calls[0].input).toBe('/api/maps/static')
    expect(calls[0].init?.method).toBe('POST')
    expect(JSON.parse(String(calls[0].init?.body))).toEqual(viewport)
    const headers = new Headers(calls[0].init?.headers)
    expect(headers.get('Authorization')).toBe('Bearer map-token')
    expect(headers.get('Accept')).toBe('image/png')
    expect(headers.get('Content-Type')).toBe('application/json')
  })

  it.each([
    [401, 'unauthenticated'],
    [422, 'invalid_input'],
    [429, 'rate_limited'],
    [429, 'quota_exceeded'],
    [503, 'dependency_unavailable'],
  ])('preserves JSON error %s/%s instead of treating it as an image', async (status, code) => {
    let calls = 0
    const client = new ApiClient(async () => {
      calls += 1
      return new Response(JSON.stringify({ error: code, detail: 'private-provider-data' }), { status, headers: { 'Content-Type': 'application/json' } })
    }, '/api')
    await expect(client.renderStaticMap('token', viewport)).rejects.toMatchObject({ status, code, inputSaved: false })
    expect(calls).toBe(1)
  })

  it.each([
    ['JSON with a successful status', () => new Response('{}', { headers: { 'Content-Type': 'application/json' } })],
    ['wrong image content type', () => new Response(pngBytes.slice(), { headers: { 'Content-Type': 'image/jpeg' } })],
    ['empty PNG body', () => new Response(new Uint8Array(), { headers: { 'Content-Type': 'image/png' } })],
    ['missing PNG body', () => new Response(null, { headers: { 'Content-Type': 'image/png' } })],
    ['non-PNG bytes', () => new Response('not an image', { headers: { 'Content-Type': 'image/png' } })],
  ])('rejects %s', async (_name, response) => {
    const client = new ApiClient(async () => response(), '/api')
    await expect(client.renderStaticMap('token', viewport)).rejects.toMatchObject({ status: 502, code: 'invalid_image' })
  })

  it('cancels an over-limit declared response before reading its body', async () => {
    const cancelled = vi.fn()
    const body = new ReadableStream<Uint8Array>({ cancel: cancelled })
    const client = new ApiClient(async () => new Response(body, { headers: { 'Content-Type': 'image/png', 'Content-Length': String(4 * 1024 * 1024 + 1) } }), '/api')
    await expect(client.renderStaticMap('token', viewport)).rejects.toMatchObject({ code: 'invalid_image' })
    expect(cancelled).toHaveBeenCalledOnce()
  })

  it('bounds a chunked response without relying on Content-Length', async () => {
    const cancelled = vi.fn()
    let pulls = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1
        controller.enqueue(new Uint8Array(1024 * 1024))
      },
      cancel: cancelled,
    })
    const client = new ApiClient(async () => new Response(body, { headers: { 'Content-Type': 'image/png' } }), '/api')
    await expect(client.renderStaticMap('token', viewport)).rejects.toMatchObject({ code: 'invalid_image' })
    expect(cancelled).toHaveBeenCalledOnce()
    expect(pulls).toBeLessThanOrEqual(6)
  })

  it('accepts a PNG signature split across response chunks', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(pngBytes.slice(0, 3))
        controller.enqueue(pngBytes.slice(3))
        controller.close()
      },
    })
    const client = new ApiClient(async () => new Response(body, { headers: { 'Content-Type': 'image/png; charset=binary' } }), '/api')
    expect((await client.renderStaticMap('token', viewport)).size).toBe(pngBytes.byteLength)
  })

  it('cancels an obsolete viewport without retrying its request', async () => {
    const transport = pendingTransport()
    const client = new ApiClient(transport.fetcher, '/api')
    const controller = new AbortController()
    const pending = client.renderStaticMap('token', viewport, controller.signal)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ status: 408, code: 'request_cancelled' })
    expect(transport.calls()).toBe(1)
  })

  it('does not send a request for a signal that is already cancelled', async () => {
    const transport = pendingTransport()
    const client = new ApiClient(transport.fetcher, '/api')
    const controller = new AbortController()
    controller.abort()
    await expect(client.renderStaticMap('token', viewport, controller.signal)).rejects.toMatchObject({ code: 'request_cancelled' })
    expect(transport.calls()).toBe(0)
  })

  it('keeps the existing request timeout while waiting for an image response', async () => {
    vi.useFakeTimers()
    const transport = pendingTransport()
    const client = new ApiClient(transport.fetcher, '/api')
    const rejection = expect(client.renderStaticMap('token', viewport)).rejects.toMatchObject({ status: 408, code: 'request_timeout' })
    await vi.advanceTimersByTimeAsync(15_000)
    await rejection
    expect(transport.calls()).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps the timeout active while streaming the image body', async () => {
    vi.useFakeTimers()
    const cancelled = vi.fn()
    const client = new ApiClient(async (_input, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(pngBytes.slice(0, 8))
          init?.signal?.addEventListener('abort', () => {
            cancelled()
            controller.error(new DOMException('Aborted', 'AbortError'))
          }, { once: true })
        },
      })
      return new Response(body, { headers: { 'Content-Type': 'image/png' } })
    }, '/api')
    const rejection = expect(client.renderStaticMap('token', viewport)).rejects.toMatchObject({ status: 408, code: 'request_timeout' })
    await vi.advanceTimersByTimeAsync(15_000)
    await rejection
    expect(cancelled).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('maps transport failures to the existing network error without retrying', async () => {
    const fetcher = vi.fn<FetchLike>().mockRejectedValue(new TypeError('fetch failed'))
    const client = new ApiClient(fetcher, '/api')
    await expect(client.renderStaticMap('token', viewport)).rejects.toMatchObject({ status: 0, code: 'network_error' })
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it('cancels place lookup using the same authenticated JSON transport', async () => {
    const transport = pendingTransport()
    const client = new ApiClient(transport.fetcher, '/api')
    const controller = new AbortController()
    const pending = client.searchPlaces('token', 'West Lake', 'Hangzhou', controller.signal)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ code: 'request_cancelled' })
    expect(transport.calls()).toBe(1)
  })

  it('keeps encoded place lookup inputs and its JSON result', async () => {
    let path = ''
    const client = new ApiClient(async (input) => {
      path = String(input)
      return new Response(JSON.stringify({ places: [] }))
    }, '/api')
    await expect(client.searchPlaces('token', 'West Lake', 'Hangzhou')).resolves.toEqual({ places: [] })
    expect(path).toBe('/api/places?query=West+Lake&city=Hangzhou')
  })
})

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

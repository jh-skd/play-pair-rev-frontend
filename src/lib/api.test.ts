import { describe, expect, it } from 'vitest'
import { ApiClient, type FetchLike } from './api'

function createTransport(response: Response) {
  const calls: Array<[RequestInfo | URL, RequestInit | undefined]> = []
  const fetcher: FetchLike = async (input, init) => {
    calls.push([input, init])
    return response
  }
  return { fetcher, calls }
}

describe('M1 API client', () => {
  it('sends bearer auth and JSON for revisioned writes', async () => {
    const transport = createTransport(new Response(JSON.stringify({
      revision: 3,
      messages: [],
      draft: null,
      confirmed_assumptions: [],
      problems: [],
      published: null,
    }), { status: 200 }))
    const client = new ApiClient(transport.fetcher, '/api')

    await client.discuss('token-1', 'trip/1', { revision: 2, message: '想去海边' })

    expect(transport.calls).toHaveLength(1)
    expect(transport.calls[0][0]).toBe('/api/trips/trip%2F1/messages')
    const headers = new Headers(transport.calls[0][1]?.headers)
    expect(headers.get('Authorization')).toBe('Bearer token-1')
    expect(JSON.parse(String(transport.calls[0][1]?.body))).toEqual({ revision: 2, message: '想去海边' })
  })

  it('preserves input_saved and revision without retrying a failed discussion', async () => {
    const transport = createTransport(new Response(JSON.stringify({
      error: 'dependency_unavailable',
      input_saved: true,
      revision: 4,
    }), { status: 503 }))
    const client = new ApiClient(transport.fetcher, '/api')

    await expect(client.discuss('token-1', '12', { revision: 3, message: '再考虑一下预算' })).rejects.toMatchObject({
      status: 503,
      code: 'dependency_unavailable',
      inputSaved: true,
      revision: 4,
    })
    expect(transport.calls).toHaveLength(1)
  })

  it('handles empty successful logout responses', async () => {
    const transport = createTransport(new Response(null, { status: 204 }))
    const client = new ApiClient(transport.fetcher, '/api')
    await expect(client.logout('token-1')).resolves.toBeUndefined()
  })
})

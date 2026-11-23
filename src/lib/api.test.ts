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
      can_publish: false,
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


describe('launch access contract', () => {
  it.each([
    ['pow_required', 403, 'security check'],
    ['pow_invalid', 400, 'expired'],
    ['quota_exceeded', 429, 'quota'],
    ['ai_disabled', 503, 'paused'],
    ['forbidden', 403, 'Administrator access'],
  ])('gives %s a distinct safe message without leaking provider details', async (code, status, text) => {
    const transport = createTransport(new Response(JSON.stringify({ error: code, detail: 'provider-secret' }), { status }))
    const client = new ApiClient(transport.fetcher, '/api')
    await expect(client.discuss('token', 'trip', { revision: 1, message: 'hello' })).rejects.toMatchObject({ code, message: expect.stringContaining(text) })
    expect(transport.calls).toHaveLength(1)
  })

  it('submits registration code and structured proof without authentication', async () => {
    const transport = createTransport(new Response('{}'))
    const client = new ApiClient(transport.fetcher, '/api')
    const body = { email: 'member@example.test', password: 'example-password', registration_code: 'once', pow: { nonce: 'nonce', solution: '123' } }
    await client.register(body)
    expect(JSON.parse(String(transport.calls[0][1]?.body))).toEqual(body)
    expect(new Headers(transport.calls[0][1]?.headers).has('Authorization')).toBe(false)
  })

  it('uses authenticated administrative paths and preserves returned server config', async () => {
    const calls: Array<[string, RequestInit | undefined]> = []
    const config = { ai_enabled: false, account_daily: 0, global_daily: 0, model_calls: 4, search_calls: 3, pow_mode: 'all_ai' as const, pow_difficulty_bits: 12 }
    const client = new ApiClient(async (input, init) => {
      calls.push([String(input), init])
      return init?.method === 'DELETE' ? new Response(null, { status: 204 }) : new Response(JSON.stringify(config))
    }, '/api')
    expect(await client.updateAIConfig('admin-token', config)).toEqual(config)
    await client.listRegistrationCodes('admin-token')
    await client.createRegistrationCode('admin-token')
    await client.revokeRegistrationCode('admin-token', 'code/id')
    await client.listAdminAudit('admin-token')
    expect(calls.map(([url]) => url)).toEqual(['/api/admin/ai-config', '/api/admin/registration-codes', '/api/admin/registration-codes', '/api/admin/registration-codes/code%2Fid', '/api/admin/audit'])
    for (const [, init] of calls) expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer admin-token')
    expect(JSON.parse(String(calls[0][1]?.body))).toEqual(config)
  })
})

describe('M2 collaboration contract', () => {
  it('previews invitations without credentials and sends empty JSON bodies for invite writes', async () => {
    const calls: Array<[RequestInfo | URL, RequestInit | undefined]> = []
    const transport = { calls, fetcher: (async (input, init) => { calls.push([input, init]); return new Response('{}') }) as FetchLike }
    const client = new ApiClient(transport.fetcher, '/api')
    await client.previewInvitation('tok_en')
    await client.createInvitation('owner', 'trip-1')
    await client.acceptInvitation('friend', 'tok_en')
    expect(transport.calls.map(([url]) => url)).toEqual(['/api/invitations/tok_en', '/api/trips/trip-1/invitations', '/api/invitations/tok_en/accept'])
    expect(new Headers(transport.calls[0][1]?.headers).get('Authorization')).toBeNull()
    expect(transport.calls[1][1]?.body).toBe('{}')
    expect(transport.calls[2][1]?.body).toBe('{}')
    expect(new Headers(transport.calls[2][1]?.headers).get('Authorization')).toBe('Bearer friend')
  })

  it('revokes with an empty 204 and saves the shared plan with only the contract fields', async () => {
    const revoke = createTransport(new Response(null, { status: 204 }))
    await expect(new ApiClient(revoke.fetcher, '/api').revokeInvitation('owner', 'trip-1', 'inv/1')).resolves.toBeUndefined()
    expect(revoke.calls[0][0]).toBe('/api/trips/trip-1/invitations/inv%2F1')
    expect(revoke.calls[0][1]?.method).toBe('DELETE')

    const save = createTransport(new Response(JSON.stringify({ error: 'conflict' }), { status: 409 }))
    const body = { revision: 3, plan: {} as never, confirmed_assumptions: ['a'] }
    await expect(new ApiClient(save.fetcher, '/api').saveSharedPlan('member', 'trip-1', body)).rejects.toMatchObject({ status: 409, code: 'conflict' })
    expect(save.calls[0][0]).toBe('/api/trips/trip-1/shared-plan')
    expect(save.calls[0][1]?.method).toBe('PUT')
    expect(Object.keys(JSON.parse(String(save.calls[0][1]?.body)))).toEqual(['revision', 'plan', 'confirmed_assumptions'])
  })
})

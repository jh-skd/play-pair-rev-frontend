import { describe, expect, it } from 'vitest'
import { ApiClient, type FetchLike } from './api'

function transport(responses: Response[]) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = []
  const fetcher: FetchLike = async (input, init) => {
    calls.push({ url: String(input), init })
    const response = responses.shift()
    if (!response) throw new Error('Unexpected request')
    return response
  }
  return { calls, fetcher }
}

describe('M3 negotiation API contract', () => {
  it('preserves 204 as an unchanged cursor snapshot', async () => {
    const mock = transport([new Response(null, { status: 204 })])
    const client = new ApiClient(mock.fetcher, '/api')
    await expect(client.getNegotiation('token', 'trip/id', 42)).resolves.toBeUndefined()
    expect(mock.calls[0].url).toBe('/api/trips/trip%2Fid/negotiation?after_cursor=42')
    expect(new Headers(mock.calls[0].init?.headers).get('Authorization')).toBe('Bearer token')
  })

  it('encodes discussion pagination and preserves a reference pair', async () => {
    const mock = transport([
      new Response(JSON.stringify({ messages: [] })),
      new Response(JSON.stringify({ id: 'message-1', sequence: 12 })),
    ])
    const client = new ApiClient(mock.fetcher, '/api')
    await client.listDiscussionMessages('token', 'trip-1', 30, 91)
    await client.createDiscussionMessage('token', 'trip-1', {
      content: 'The newer revision looks good.',
      reference_type: 'proposal',
      reference_id: 'proposal/1',
    })
    expect(mock.calls.map(({ url }) => url)).toEqual([
      '/api/trips/trip-1/discussion?limit=30&before_sequence=91',
      '/api/trips/trip-1/discussion/messages',
    ])
    expect(JSON.parse(String(mock.calls[1].init?.body))).toEqual({
      content: 'The newer revision looks good.',
      reference_type: 'proposal',
      reference_id: 'proposal/1',
    })
  })

  it('sends M3 requirement, candidate, stance, proposal, history and revert payloads', async () => {
    const mock = transport(Array.from({ length: 11 }, (_, index) => index === 8
      ? new Response(JSON.stringify({ trip_id: 'trip-1', revision: 9 }))
      : new Response(index === 0 || index === 7 ? JSON.stringify({}) : null, { status: index === 0 || index === 7 ? 200 : 204 })))
    const client = new ApiClient(mock.fetcher, '/api')
    await client.createRequirement('token', 'trip-1', { strength: 'hard', text: 'Arrive before lunch.', constraint: { kind: 'latest_date', value: '2026-11-08' } })
    await client.withdrawRequirement('token', 'trip-1', 'requirement/1')
    await client.setPosition('token', 'trip-1', { target_type: 'proposal', target_id: 'proposal-1', stance: 'oppose' })
    await client.createCandidate('token', 'trip-1', { name: 'West Lake', source_message_ids: ['message-1'] })
    await client.resolveCandidate('token', 'trip-1', 'candidate-1', { outcome: 'resolved', place_id: 'amap-place-1' })
    await client.searchPlaces('token', 'West Lake', 'Hangzhou')
    await client.createPlanProposal('token', 'trip-1', { plan: {} as never, confirmed_assumptions: [] })
    await client.confirmPlanProposal('token', 'trip-1', 'proposal-1')
    await client.applyPlanProposal('token', 'trip-1', 'proposal-1', 8)
    await client.getSharedPlanHistory('token', 'trip-1', 10, 5)
    await client.compareSharedPlan('token', 'trip-1', 5, 8)
    const revertMock = transport([new Response(JSON.stringify({ trip_id: 'trip-1', revision: 9 }), { status: 200 })])
    await new ApiClient(revertMock.fetcher, '/api').revertSharedPlan('token', 'trip-1', 8, 5)

    expect(mock.calls.map(({ url }) => url)).toEqual([
      '/api/trips/trip-1/requirements',
      '/api/trips/trip-1/requirements/requirement%2F1',
      '/api/trips/trip-1/positions',
      '/api/trips/trip-1/candidates',
      '/api/trips/trip-1/candidates/candidate-1',
      '/api/places?query=West+Lake&city=Hangzhou',
      '/api/trips/trip-1/plan-proposals',
      '/api/trips/trip-1/plan-proposals/proposal-1/confirm',
      '/api/trips/trip-1/plan-proposals/proposal-1/apply',
      '/api/trips/trip-1/shared-plan/history?limit=10&before_revision=5',
      '/api/trips/trip-1/shared-plan/compare?from_revision=5&to_revision=8',
    ])
    expect(JSON.parse(String(mock.calls[0].init?.body))).toEqual({ strength: 'hard', text: 'Arrive before lunch.', constraint: { kind: 'latest_date', value: '2026-11-08' } })
    expect(JSON.parse(String(mock.calls[2].init?.body))).toEqual({ target_type: 'proposal', target_id: 'proposal-1', stance: 'oppose' })
    expect(JSON.parse(String(mock.calls[4].init?.body))).toEqual({ outcome: 'resolved', place_id: 'amap-place-1' })
    expect(JSON.parse(String(mock.calls[8].init?.body))).toEqual({ revision: 8 })
    expect(JSON.parse(String(revertMock.calls[0].init?.body))).toEqual({ revision: 8, target_revision: 5 })
    for (const { init } of mock.calls) expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer token')
  })

  it('keeps AI operations explicit and cancellable without altering the request body', async () => {
    const mock = transport([new Response(JSON.stringify({ id: 'call-1', status: 'pending' }))])
    const client = new ApiClient(mock.fetcher, '/api')
    const controller = new AbortController()
    const request = { task: 'summary' as const, prompt: 'Summarize the open decisions.', pow: { nonce: 'n', solution: 's' } }
    await client.invokeDiscussionAI('token', 'trip-1', request, controller.signal)
    expect(mock.calls[0].url).toBe('/api/trips/trip-1/discussion/ai')
    expect(mock.calls[0].init?.signal).toBeInstanceOf(AbortSignal)
    expect(JSON.parse(String(mock.calls[0].init?.body))).toEqual(request)
  })

  it('cancels a pending AI request on context abort without retrying', async () => {
    let calls = 0
    const client = new ApiClient(async (_input, init) => {
      calls += 1
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true })
      })
    }, '/api')
    const controller = new AbortController()
    const result = client.assistPlan('token', 'trip-1', { instruction: 'Keep the same budget.' }, controller.signal)
    controller.abort()
    await expect(result).rejects.toMatchObject({ code: 'request_cancelled' })
    expect(calls).toBe(1)
  })
})

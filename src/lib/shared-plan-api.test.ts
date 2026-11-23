import { describe, expect, it } from 'vitest'
import type { PlanDraft, SharedPlan } from '../domain'
import { ApiClient } from './api'

const plan: PlanDraft = {
  title: '一起逛杭州', timezone: 'Asia/Shanghai', start_date: '2026-11-07', end_date: '2026-11-07', participants: 3,
  destinations: ['杭州'], requirements: ['节奏轻松'], unresolved: [],
  constraints: { earliest_date: '', latest_date: '', max_budget_minor: null, required_destinations: [] },
  activities: [{ start: '2026-11-07T01:00:00Z', end: '2026-11-07T02:00:00Z', location: '西湖', description: '沿湖散步', transport: '步行' }],
  budget: { currency: 'CNY', total_minor: 10000, items: [{ label: '餐饮', amount_minor: 10000 }] },
  lodging_needed: false, lodging: [], assumptions: [], facts: [], sources: [],
}

const saved: SharedPlan = { trip_id: 'trip/one', revision: 6, plan, confirmed_assumptions: [], editor_id: 'member', updated_at: '2026-11-06T00:00:00Z' }
const operations = [
  { name: 'save', path: '/api/trips/trip%2Fone/shared-plan', method: 'PUT', body: { revision: 5, plan, confirmed_assumptions: [] }, run: (client: ApiClient) => client.saveSharedPlan('token', 'trip/one', { revision: 5, plan, confirmed_assumptions: [] }) },
  { name: 'apply', path: '/api/trips/trip%2Fone/plan-proposals/proposal%2Fone/apply', method: 'POST', body: { revision: 5 }, run: (client: ApiClient) => client.applyPlanProposal('token', 'trip/one', 'proposal/one', 5) },
  { name: 'restore', path: '/api/trips/trip%2Fone/shared-plan/revert', method: 'POST', body: { revision: 5, target_revision: 2 }, run: (client: ApiClient) => client.revertSharedPlan('token', 'trip/one', 5, 2) },
]

describe.each(operations)('shared plan $name acknowledgement', ({ path, method, body, run }) => {
  it('accepts a new revision for the requested trip and preserves the write payload', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const client = new ApiClient(async (input, init) => {
      calls.push({ url: String(input), init })
      return Response.json(saved)
    }, '/api')
    await expect(run(client)).resolves.toEqual(saved)
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe(path)
    expect(calls[0].init?.method).toBe(method)
    expect(JSON.parse(String(calls[0].init?.body))).toEqual(body)
    expect(new Headers(calls[0].init?.headers).get('Authorization')).toBe('Bearer token')
  })

  it.each([
    { reason: 'unchanged revision', response: { ...saved, revision: 5 } },
    { reason: 'older revision', response: { ...saved, revision: 4 } },
    { reason: 'zero revision', response: { ...saved, revision: 0 } },
    { reason: 'fractional revision', response: { ...saved, revision: 6.5 } },
    { reason: 'unsafe revision', response: { ...saved, revision: Number.MAX_SAFE_INTEGER + 1 } },
    { reason: 'string revision', response: { ...saved, revision: '6' } },
    { reason: 'missing revision', response: { trip_id: saved.trip_id } },
    { reason: 'different trip', response: { ...saved, trip_id: 'another-trip' } },
  ])('rejects $reason without retrying the write', async ({ response }) => {
    let calls = 0
    const client = new ApiClient(async () => { calls += 1; return Response.json(response) }, '/api')
    await expect(run(client)).rejects.toMatchObject({ status: 502, code: 'invalid_shared_plan_response', inputSaved: false, message: expect.stringContaining('could not be confirmed') })
    expect(calls).toBe(1)
  })

  it('rejects a success response with no acknowledgement body', async () => {
    const client = new ApiClient(async () => new Response(null, { status: 204 }), '/api')
    await expect(run(client)).rejects.toMatchObject({ status: 502, code: 'invalid_shared_plan_response' })
  })

  it.each([[409, 'conflict'], [422, 'invalid_input'], [503, 'dependency_unavailable']] as const)('keeps the existing %s error identity', async (status, code) => {
    const client = new ApiClient(async () => Response.json({ error: code, detail: 'private-provider-data' }, { status }), '/api')
    await expect(run(client)).rejects.toMatchObject({ status, code })
  })
})

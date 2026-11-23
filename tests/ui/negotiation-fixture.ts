import { test as base, expect, type Page, type Route } from '@playwright/test'
import type { components } from '../../src/api/openapi'
import { fulfillMapTile } from './mock-api'

type Schema = components['schemas']
type Call = { method: string; path: string; query: URLSearchParams; body: unknown }
type Handler = (route: Route, call: Call) => Promise<unknown>
const origin = 'http://127.0.0.1:5191'
export const memberId = 'member-self'
export const ownerId = 'owner-example'
export const otherMemberId = 'member-other'
export const createdAt = '2026-10-30T00:00:00Z'

/** Isolated synthetic data. No test contacts a real account, provider, or backend. */
export function examplePlan(title = 'A relaxed lake weekend'): Schema['PlanDraft'] {
  return {
    title, timezone: 'Asia/Shanghai', start_date: '2026-11-07', end_date: '2026-11-08', participants: 3,
    destinations: ['Hangzhou'], requirements: ['Keep a relaxed pace'], unresolved: [],
    constraints: { earliest_date: '2026-11-07', latest_date: '2026-11-08', max_budget_minor: 180000, required_destinations: ['Hangzhou'] },
    activities: [{ start: '2026-11-07T09:00:00+08:00', end: '2026-11-07T11:00:00+08:00', location: 'West Lake', description: 'Walk beside the water.', transport: 'Walk' }],
    budget: { currency: 'CNY', total_minor: 120000, items: [{ label: 'Travel and meals', amount_minor: 120000 }] },
    lodging_needed: false, lodging: [], assumptions: [{ id: 'arrival', text: 'Everyone can arrive before 09:00.' }],
    facts: [], sources: [],
  }
}

export function discussionMessage(sequence: number, content = `Member message ${sequence}`): Schema['DiscussionMessage'] {
  return { id: `message-${sequence}`, sequence, role: 'member', author_id: memberId, content, created_at: createdAt }
}

export function exampleCandidate(): Schema['PlaceCandidate'] {
  return { id: 'candidate-lake', name: 'West Lake', status: 'suggested', source_message_ids: ['message-11'], created_by: otherMemberId, created_at: createdAt }
}

export function exampleProposal(overrides: Partial<Schema['PlanProposal']> = {}): Schema['PlanProposal'] {
  return {
    id: 'proposal-example', author_id: memberId, status: 'awaiting_confirmation', source: 'member',
    plan: examplePlan('A private plan suggestion'), confirmed_assumptions: ['arrival'], problems: [],
    created_at: createdAt, updated_at: createdAt, ...overrides,
  }
}

export class NegotiationMock {
  user: Schema['User'] = { id: memberId, role: 'member', email: 'negotiation@example.test', created_at: createdAt }
  trips: Schema['Trip'][] = [
    { id: 'trip-a', owner_id: ownerId, idea: 'Lake weekend with friends', revision: 3, created_at: createdAt, updated_at: createdAt },
    { id: 'trip-b', owner_id: ownerId, idea: 'Old town with friends', revision: 7, created_at: createdAt, updated_at: createdAt },
  ]
  calls: Call[] = []
  unexpected: string[] = []
  handlers = new Map<string, Handler>()
  snapshots = new Map<string, Schema['NegotiationSnapshot']>()
  shared = new Map<string, Schema['SharedPlan']>()
  history = new Map<string, Schema['SharedPlan'][]>()
  olderMessages: Schema['DiscussionMessage'][] = [discussionMessage(9, 'Earlier arrival discussion')]
  place: Schema['Place'] = { id: 'amap-lake-1', name: 'West Lake Scenic Area', address: 'Hangzhou lakeside', coordinate: { longitude: 120.14, latitude: 30.25 }, source: 'amap' }

  constructor() {
    for (const trip of this.trips) {
      const plan = examplePlan(trip.id === 'trip-a' ? 'A relaxed lake weekend' : 'An old town weekend')
      const shared: Schema['SharedPlan'] = { trip_id: trip.id, revision: trip.revision, plan, confirmed_assumptions: ['arrival'], editor_id: ownerId, updated_at: createdAt }
      this.shared.set(trip.id, shared)
      this.history.set(trip.id, [shared, { ...structuredClone(shared), revision: 1, plan: examplePlan('Original published weekend') }])
      this.snapshots.set(trip.id, {
        trip_id: trip.id, cursor: 10, current_revision: trip.revision, current_plan: plan, plan_blocked: false, problems: [],
        members: [{ user_id: ownerId, is_self: false }, { user_id: memberId, is_self: true }, { user_id: otherMemberId, is_self: false }],
        messages: [discussionMessage(12, trip.id === 'trip-a' ? 'Let us keep the afternoon free.' : 'Only trip B discussion'), discussionMessage(11, 'West Lake sounds interesting.')],
        ai_calls: [], requirements: [], candidates: [], proposals: [], positions: [], position_summaries: [],
      })
    }
  }

  count(method: string, path: string) {
    return this.calls.filter((call) => call.method === method && call.path === path).length
  }

  matching(method: string, path: string) {
    return this.calls.filter((call) => call.method === method && call.path === path)
  }

  touch(tripId = 'trip-a') {
    this.snapshots.get(tripId)!.cursor += 1
  }

  hold(method: string, path: string) {
    let receive!: (route: Route) => void
    const requested = new Promise<Route>((resolve) => { receive = resolve })
    this.handlers.set(method + ' ' + path, async (route) => { receive(route) })
    return { requested, respond: async (json: unknown, status = 200) => { await (await requested).fulfill({ status, json }) } }
  }

  private applyPlan(tripId: string, plan: Schema['PlanDraft']): Schema['SharedPlan'] {
    const old = this.shared.get(tripId)!
    const saved = { ...old, revision: old.revision + 1, plan, editor_id: memberId, updated_at: createdAt }
    this.shared.set(tripId, saved)
    this.history.set(tripId, [saved, ...this.history.get(tripId)!])
    Object.assign(this.snapshots.get(tripId)!, { current_revision: saved.revision, current_plan: plan })
    this.touch(tripId)
    return saved
  }

  async handle(route: Route) {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== origin) {
      if (url.hostname === 'fonts.googleapis.com') await route.fulfill({ contentType: 'text/css', body: '' })
      else if (url.hostname === 'fonts.gstatic.com') await route.abort()
      else if (url.hostname === 'server.arcgisonline.com') await fulfillMapTile(route)
      else { this.unexpected.push('External ' + request.url()); await route.abort() }
      return
    }
    if (!url.pathname.startsWith('/api/')) { await route.continue(); return }
    const path = url.pathname.slice(4)
    const call: Call = { method: request.method(), path, query: url.searchParams, body: request.postData() ? request.postDataJSON() : null }
    this.calls.push(call)
    const handler = this.handlers.get(call.method + ' ' + path)
    if (handler) { await handler(route, call); return }
    if (path === '/users/me') { await route.fulfill({ json: this.user }); return }
    if (path === '/trips') { await route.fulfill({ json: { trips: this.trips } }); return }
    if (path === '/places') { await route.fulfill({ json: { places: [this.place] } }); return }
    if (path === '/places/global') { await route.fulfill({ json: { places: [{ ...this.place, country_code: 'CN' }] } }); return }
    if (path === '/media/images') { await route.fulfill({ json: { images: [] } }); return }
    const segments = path.split('/').filter(Boolean)
    const tripId = segments[1]
    const trip = this.trips.find((item) => item.id === tripId)
    const snapshot = this.snapshots.get(tripId)
    const shared = this.shared.get(tripId)
    if (!trip || !snapshot || !shared) { this.unexpected.push(call.method + ' ' + path); await route.fulfill({ status: 501, json: { error: 'unmocked_request' } }); return }
    const resource = segments.slice(2).join('/')
    const body = call.body as Record<string, unknown>
    if (!resource && call.method === 'GET') { await route.fulfill({ json: trip }); return }
    if (resource === 'planning' && call.method === 'GET') {
      return
    }
    if (resource === 'cover' && call.method === 'GET') { await route.fulfill({ status: 404, json: { error: 'not_found' } }); return }
    if (resource === 'places' && call.method === 'GET') { await route.fulfill({ json: { places: [] } }); return }
    if (resource.startsWith('places/') && call.method === 'PUT') {
      const label = String(body.label ?? '')
      await route.fulfill({ json: {
        subject_key: segments[3], label, kind: String(body.kind ?? 'place'), place_id: `osm:W:${label}`,
        name: label, address: '', source: 'photon', country_code: 'CN',
        coordinate: { latitude: 30.27, longitude: 120.15 }, precision: 'exact', confirmed: false, resolved_at: createdAt,
      } }); return
    }
    if (resource === 'images' && call.method === 'GET') { await route.fulfill({ json: { images: [] } }); return }
    if (resource.startsWith('images/') && call.method === 'PUT') { await route.fulfill({ status: 404, json: { error: 'not_found' } }); return }
    if (resource === 'shared-plan' && call.method === 'GET') { await route.fulfill({ json: shared }); return }
    if (resource === 'negotiation' && call.method === 'GET') {
      if (Number(call.query.get('after_cursor')) >= snapshot.cursor) await route.fulfill({ status: 204 })
      else await route.fulfill({ json: snapshot })
      return
    }
    if (resource === 'discussion' && call.method === 'GET') { await route.fulfill({ json: { messages: this.olderMessages } }); return }
    if (resource === 'discussion/messages' && call.method === 'POST') {
      const next = { ...discussionMessage(Math.max(...snapshot.messages.map((item) => item.sequence), 0) + 1, String(body.content)), ...(body.reference_type ? { reference_type: body.reference_type as Schema['DiscussionReferenceType'], reference_id: String(body.reference_id) } : {}) }
      snapshot.messages.push(next); this.touch(tripId)
      await route.fulfill({ status: 201, json: next }); return
    }
    if (resource === 'discussion/ai' && call.method === 'POST') {
      const next: Schema['AICall'] = { id: 'ai-call-success', task: body.task as Schema['DiscussionAITask'], status: 'succeeded', requester_id: memberId, created_at: createdAt, completed_at: createdAt }
      snapshot.ai_calls.push(next)
      snapshot.messages.push({ ...discussionMessage(20, 'AI summary: arrival is still to be confirmed.'), role: 'ai' })
      this.touch(tripId); await route.fulfill({ json: next }); return
    }
    if (resource === 'requirements' && call.method === 'POST') {
      const next: Schema['MemberRequirement'] = { id: `requirement-${snapshot.requirements.length + 1}`, member_id: memberId, status: 'active', created_at: createdAt, ...(body as Schema['CreateRequirementRequest']) }
      snapshot.requirements.push(next); this.touch(tripId); await route.fulfill({ status: 201, json: next }); return
    }
    if (resource.startsWith('requirements/') && call.method === 'DELETE') {
      Object.assign(snapshot.requirements.find((item) => item.id === segments[3])!, { status: 'withdrawn', withdrawn_at: createdAt })
      this.touch(tripId); await route.fulfill({ status: 204 }); return
    }
    if (resource === 'positions' && call.method === 'PUT') {
      const next: Schema['MemberPosition'] = { member_id: memberId, updated_at: createdAt, ...(body as Schema['SetPositionRequest']) }
      snapshot.positions = [...snapshot.positions.filter((item) => item.target_type !== next.target_type || item.target_id !== next.target_id || item.member_id !== memberId), next]
      const summary: Schema['TargetPositionSummary'] = { target_type: next.target_type, target_id: next.target_id, supporters: next.stance === 'support' ? [memberId] : [], opposers: next.stance === 'oppose' ? [memberId] : [], undeclared: next.stance === 'withdraw' ? [ownerId, memberId, otherMemberId] : [ownerId, otherMemberId] }
      snapshot.position_summaries = [...snapshot.position_summaries.filter((item) => item.target_type !== next.target_type || item.target_id !== next.target_id), summary]
      this.touch(tripId); await route.fulfill({ json: next }); return
    }
    if (resource === 'candidates' && call.method === 'POST') {
      const next: Schema['PlaceCandidate'] = { id: 'candidate-created', name: String(body.name), source_message_ids: body.source_message_ids as string[], status: 'suggested', created_by: memberId, created_at: createdAt }
      snapshot.candidates.push(next); this.touch(tripId); await route.fulfill({ status: 201, json: next }); return
    }
    if (resource.startsWith('candidates/') && call.method === 'PUT') {
      const candidate = snapshot.candidates.find((item) => item.id === segments[3])!
      Object.assign(candidate, { status: body.outcome, resolved_by: memberId, resolved_at: createdAt, ...(body.place_id ? { place: this.place } : { reason: body.reason }) })
      this.touch(tripId); await route.fulfill({ json: candidate }); return
    }
    if ((resource === 'plan-proposals' || resource === 'assistant/plan') && call.method === 'POST') {
      const next = exampleProposal(resource === 'assistant/plan' ? { source: 'ai', plan: examplePlan('AI private suggestion') } : { plan: body.plan as Schema['PlanDraft'], confirmed_assumptions: body.confirmed_assumptions as string[] })
      snapshot.proposals.push(next); this.touch(tripId); await route.fulfill({ status: 201, json: next }); return
    }
    if (segments[2] === 'plan-proposals' && segments[4] === 'confirm') {
      const proposal = snapshot.proposals.find((item) => item.id === segments[3])!
      proposal.status = 'pending'; this.touch(tripId); await route.fulfill({ json: proposal }); return
    }
    if (segments[2] === 'plan-proposals' && segments[4] === 'apply') {
      const proposal = snapshot.proposals.find((item) => item.id === segments[3])!
      const saved = this.applyPlan(tripId, proposal.plan)
      proposal.status = 'applied'; proposal.applied_revision = saved.revision
      await route.fulfill({ json: saved }); return
    }
    if (segments[2] === 'plan-proposals' && segments[4] === 'withdraw') {
      snapshot.proposals.find((item) => item.id === segments[3])!.status = 'withdrawn'
      this.touch(tripId); await route.fulfill({ status: 204 }); return
    }
    if (resource === 'shared-plan/history' && call.method === 'GET') {
      const before = Number(call.query.get('before_revision'))
      await route.fulfill({ json: { revisions: this.history.get(tripId)!.filter((item) => !before || item.revision < before).slice(0, Number(call.query.get('limit') || 20)) } }); return
    }
    if (resource === 'shared-plan/compare' && call.method === 'GET') {
      await route.fulfill({ json: { trip_id: tripId, from_revision: Number(call.query.get('from_revision')), to_revision: Number(call.query.get('to_revision')), differences: [{ path: '/title', change: 'changed', before: 'Original published weekend', after: shared.plan.title }] } }); return
    }
    if (resource === 'shared-plan/revert' && call.method === 'POST') {
      const historical = this.history.get(tripId)!.find((item) => item.revision === body.target_revision)!
      await route.fulfill({ json: this.applyPlan(tripId, historical.plan) }); return
    }
    this.unexpected.push(call.method + ' ' + path)
    await route.fulfill({ status: 501, json: { error: 'unmocked_request' } })
  }
}

export const test = base.extend<{ negotiation: NegotiationMock }>({
  negotiation: [async ({ context }, use) => {
    const negotiation = new NegotiationMock()
    const errors: string[] = []
    context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))
    await context.addInitScript(() => {
      if (location.origin !== 'http://127.0.0.1:5191') return
      sessionStorage.setItem('playpair.m1.session.v1', 'isolated-negotiation-session')
      localStorage.setItem('playpair.locale.v1', 'en')
    })
    await context.route('**/*', (route) => negotiation.handle(route))
    await use(negotiation)
    expect(negotiation.unexpected, 'All API calls must be isolated mocked requests').toEqual([])
    expect(errors, 'No uncaught browser errors').toEqual([])
  }, { auto: true }],
})

export { expect }

export async function openNegotiation(page: Page, tripId = 'trip-a') {
  await page.goto('/trips/' + tripId)
  await page.getByRole('button', { name: 'Negotiation workspace', exact: true }).filter({ visible: true }).click()
  const workspace = page.getByRole('region', { name: 'Shared negotiation', exact: true })
  await expect(workspace.getByRole('button', { name: 'Refresh negotiation', exact: true })).toBeEnabled()
  return workspace
}

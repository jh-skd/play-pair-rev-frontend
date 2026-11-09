import { test as base, expect, type Page, type Route } from '@playwright/test'
import type { PlanDraft, PlanningState, SharedPlan, Trip, User } from '../../src/domain'

const testOrigin = 'http://127.0.0.1:5191'
const sessionKey = 'playpair.m1.session.v1'
const testUser: User = { id: 'user-ui', role: 'member', email: 'ui-fixture@example.test', created_at: '2026-10-01T00:00:00Z' }

export const tripA: Trip = {
  id: 'trip-a', owner_id: testUser.id, idea: 'A 杭州周末出行', revision: 1,
  created_at: '2026-10-09T08:00:00Z', updated_at: '2026-10-09T08:00:00Z',
}
export const tripB: Trip = { ...tripA, id: 'trip-b', idea: 'B 苏州周末出行', revision: 7 }

export function makeDraft(label = '杭州'): PlanDraft {
  return {
    title: label + '两日出行', timezone: 'Asia/Shanghai',
    start_date: '2026-10-24', end_date: '2026-10-25', participants: 2,
    destinations: [label], requirements: ['希望安排节奏轻松一些'],
    constraints: {
      earliest_date: '2026-10-24', latest_date: '2026-10-25',
      max_budget_minor: 150000, required_destinations: [label],
    },
    activities: [
      {
        start: '2026-10-24T09:00:00+08:00', end: '2026-10-24T11:30:00+08:00',
        location: label + '湖边', description: '沿湖散步，途中选择喜欢的咖啡店。', transport: '步行',
      },
      {
        start: '2026-10-25T14:00:00+08:00', end: '2026-10-25T16:30:00+08:00',
        location: label + '老街', description: '自由逛街，留出返程时间。', transport: '地铁',
      },
    ],
    budget: {
      currency: 'CNY', total_minor: 120000,
      items: [{ label: '交通与住宿', amount_minor: 80000 }, { label: '餐饮与活动', amount_minor: 40000 }],
    },
    lodging_needed: true,
    lodging: [{ place: label + '市中心酒店', check_in: '2026-10-24', check_out: '2026-10-25' }],
    todos: [{ id: 'meal', kind: 'information', subject: 'meal', title: '午餐餐厅待讨论', description: '出发前再选一家喜欢的餐厅。', status: 'pending', blocks_publish: false }, { id: 'arrival', kind: 'confirmation', subject: 'general', title: '周六上午九点可以到达', description: '', status: 'pending', blocks_publish: true }],
    facts: [
      { claim: '景区营业时间需要再次核实', source_urls: [], pending: true, note: '出发前查看官方公告' },
      { claim: '市区可以乘地铁出行', source_urls: ['https://example.test/metro'], pending: false, note: '仅用于测试的模拟资料' },
    ],
    sources: [{
      url: 'https://example.test/guide', title: '模拟城市指南',
      excerpt: '这是测试用参考来源。', retrieved_at: '2026-10-21T08:00:00Z',
    }],
  }
}

/** A publishable plan: no unresolved items and one confirmed assumption. */
export function makeV1(label = '杭州'): PlanDraft {
  const draft = makeDraft(label)
  // Every referenced URL must be a listed source, as the backend requires for V1.
  return { ...draft, todos: draft.todos.filter((item) => item.id !== 'meal'), sources: [...draft.sources, { ...draft.sources[0], url: 'https://example.test/metro', title: '模拟地铁指南' }] }
}

/** Marks the trip's M1 state as published and seeds its shared current plan at the trip revision. */
export function publishTrip(mockApi: MockApi, trip: Trip, overrides: Partial<SharedPlan> = {}) {
  const plan = makeV1(trip.id === tripA.id ? '杭州' : '苏州')
  mockApi.states.set(trip.id, makePlanning(trip, {
    draft: plan, problems: [], confirmed_todos: ['arrival'],
    published: { number: 1, plan, confirmed_todos: ['arrival'], publisher_id: trip.owner_id, published_at: '2026-10-20T08:00:00Z' },
  }))
  mockApi.shared.set(trip.id, {
    trip_id: trip.id, revision: trip.revision, plan, confirmed_todos: ['arrival'],
    editor_id: trip.owner_id, updated_at: '2026-10-20T08:00:00Z', ...overrides,
  })
}

export { testUser }

export function makePlanning(trip: Trip, overrides: Partial<PlanningState> = {}): PlanningState {
  return {
    revision: trip.revision,
    can_publish: false,
    messages: [{ role: 'assistant', content: trip.id === tripA.id ? 'A 的讨论记录' : 'B 的讨论记录' }],
    draft: makeDraft(trip.id === tripA.id ? '杭州' : '苏州'),
    confirmed_todos: [], problems: ['还需要确认同行人数'], published: null,
    ...overrides,
  }
}

interface RecordedCall {
  method: string
  path: string
  body: unknown
}

export class MockApi {
  calls: RecordedCall[] = []
  unexpected: string[] = []
  trips = new Map<string, Trip>([[tripA.id, tripA], [tripB.id, tripB]])
  states = new Map<string, PlanningState>([
    [tripA.id, makePlanning(tripA)], [tripB.id, makePlanning(tripB)],
  ])
  /** M2: current shared plans by trip; trips absent here have no V1 yet. */
  shared = new Map<string, SharedPlan>()
  /** M2: invitation token → trip id; revoked tokens are removed. */
  invitations = new Map<string, { id: string; tripId: string }>()
  /** M2: trips the test user can join; accepting moves them into `trips`. */
  joinable = new Map<string, Trip>()
  private handlers = new Map<string, (route: Route) => void | Promise<void>>()

  on(method: string, path: string, handler: (route: Route) => void | Promise<void>) {
    this.handlers.set(method + ' ' + path, handler)
  }

  count(method: string, path: string) {
    return this.calls.filter((call) => call.method === method && call.path === path).length
  }

  hold(method: string, path: string) {
    let receive!: (route: Route) => void
    const requested = new Promise<Route>((resolve) => { receive = resolve })
    this.handlers.set(method + ' ' + path, (route) => { receive(route) })
    return {
      requested,
      respond: async (body: unknown, status = 200) => {
        await (await requested).fulfill(status === 204 ? { status } : { status, json: body })
      },
    }
  }

  async handle(route: Route) {
    const request = route.request()
    const url = new URL(request.url())
    // Keep screenshots deterministic and offline. Only known static font hosts are exempt.
    if (url.origin === 'https://fonts.googleapis.com' && url.pathname === '/css2' && request.resourceType() === 'stylesheet') {
      await route.fulfill({ contentType: 'text/css', body: '/* External fonts intentionally disabled in UI regression. */' })
      return
    }
    if (url.origin === 'https://fonts.gstatic.com' && request.resourceType() === 'font') {
      await route.abort('blockedbyclient')
      return
    }
    // Never send cross-origin traffic, including accidentally configured backend URLs.
    if (url.origin !== testOrigin) {
      this.unexpected.push(request.method() + ' ' + request.url())
      await route.abort('blockedbyclient')
      return
    }
    if (!url.pathname.startsWith('/api/')) {
      if (url.pathname === '/health' || url.pathname === '/ready') {
        this.unexpected.push(request.method() + ' ' + url.pathname)
        await route.abort('blockedbyclient')
      } else await route.continue()
      return
    }

    const method = request.method()
    const path = url.pathname.slice(4)
    this.calls.push({ method, path, body: request.postData() ? request.postDataJSON() : null })
    const custom = this.handlers.get(method + ' ' + path)
    if (custom) {
      await custom(route)
      return
    }
    if (method === 'GET' && path === '/users/me') {
      await route.fulfill({ json: testUser })
      return
    }
    if (method === 'GET' && path === '/trips') {
      await route.fulfill({ json: { trips: [...this.trips.values()] } })
      return
    }
    const segments = path.split('/').filter(Boolean)
    const trip = this.trips.get(segments[1])
    if (trip && method === 'GET' && segments[2] === 'negotiation' && segments.length === 3) {
      const shared = this.shared.get(trip.id)
      if (!shared) { await route.fulfill({ status: 409, json: { error: 'plan_not_published' } }); return }
      const memberIds = [...new Set([trip.owner_id, testUser.id])]
      await route.fulfill({ json: {
        trip_id: trip.id, cursor: 1, current_revision: shared.revision, current_plan: shared.plan,
        plan_blocked: false, problems: [], members: memberIds.map((user_id) => ({ user_id, is_self: user_id === testUser.id })),
        messages: [], ai_calls: [], requirements: [], candidates: [], proposals: [], positions: [], position_summaries: [],
      } })
      return
    }
    if (trip && method === 'GET' && segments.length === 2) {
      await route.fulfill({ json: trip })
      return
    }
    if (trip && method === 'GET' && segments[2] === 'planning') {
      await route.fulfill({ json: this.states.get(trip.id) })
      return
    }
    if (trip && method === 'POST' && segments[2] === 'messages') {
      const body = request.postDataJSON() as { message: string }
      const state = this.states.get(trip.id)!
      const next: PlanningState = {
        ...state, revision: state.revision + 1, confirmed_todos: [], can_publish: false,
        messages: [...state.messages, { role: 'user', content: body.message }, { role: 'assistant', content: '已收到补充。' }],
      }
      this.states.set(trip.id, next)
      await route.fulfill({ json: next })
      return
    }
    if (method === 'GET' && segments[0] === 'invitations' && segments.length === 2) {
      const invitation = this.invitations.get(segments[1])
      const current = invitation && this.shared.get(invitation.tripId)
      if (!invitation || !current) { await route.fulfill({ status: 404, json: { error: 'not_found' } }); return }
      const owner = this.trips.get(invitation.tripId) ?? this.joinable.get(invitation.tripId)!
      await route.fulfill({ json: { trip_id: invitation.tripId, idea: owner.idea, version: { number: 1, plan: current.plan, confirmed_todos: current.confirmed_todos, publisher_id: owner.owner_id, published_at: '2026-10-20T08:00:00Z' } } })
      return
    }
    if (method === 'POST' && segments[0] === 'invitations' && segments[2] === 'accept') {
      const invitation = this.invitations.get(segments[1])
      if (!invitation) { await route.fulfill({ status: 404, json: { error: 'not_found' } }); return }
      const joined = this.joinable.get(invitation.tripId)
      if (joined) { this.trips.set(joined.id, joined); this.joinable.delete(joined.id) }
      await route.fulfill({ json: { trip_id: invitation.tripId } })
      return
    }
    if (trip && method === 'POST' && segments[2] === 'invitations' && segments.length === 3) {
      if (!this.shared.has(trip.id)) { await route.fulfill({ status: 409, json: { error: 'conflict' } }); return }
      const index = this.invitations.size + 1
      const token = String(index).padStart(43, 'k')
      this.invitations.set(token, { id: 'inv-' + index, tripId: trip.id })
      await route.fulfill({ status: 201, json: { id: 'inv-' + index, trip_id: trip.id, token, created_at: '2026-10-26T08:00:00Z', expires_at: '2026-11-02T08:00:00Z' } })
      return
    }
    if (trip && method === 'DELETE' && segments[2] === 'invitations' && segments.length === 4) {
      for (const [token, item] of this.invitations) if (item.id === segments[3]) this.invitations.delete(token)
      await route.fulfill({ status: 204 })
      return
    }
    if (trip && segments[2] === 'shared-plan' && segments.length === 3) {
      const current = this.shared.get(trip.id)
      if (!current) { await route.fulfill({ status: 404, json: { error: 'not_found' } }); return }
      if (method === 'GET') { await route.fulfill({ json: current }); return }
      if (method === 'PUT') {
        const body = request.postDataJSON() as { revision: number; plan: PlanDraft; confirmed_todos: string[] }
        if (body.revision !== current.revision) { await route.fulfill({ status: 409, json: { error: 'conflict' } }); return }
        const next: SharedPlan = { ...current, revision: current.revision + 1, plan: body.plan, confirmed_todos: body.confirmed_todos, editor_id: testUser.id, updated_at: '2026-10-26T09:00:00Z' }
        this.shared.set(trip.id, next)
        await route.fulfill({ json: next })
        return
      }
    }
    this.unexpected.push(method + ' ' + path)
    await route.fulfill({ status: 501, json: { error: 'unexpected_mock_request' } })
  }
}

export const test = base.extend<{ mockApi: MockApi }>({
  mockApi: [async ({ context }, use) => {
    const mockApi = new MockApi()
    const pageErrors: string[] = []
    context.on('page', (page) => { page.on('pageerror', (error) => pageErrors.push(error.message)) })
    await context.addInitScript(({ key, origin }) => {
      if (location.origin === origin) {
        sessionStorage.setItem(key, 'mock-ui-session-only')
        localStorage.setItem('playpair.locale.v1', 'zh-CN')
      }
    }, { key: sessionKey, origin: testOrigin })
    // A context-wide catch-all is installed before any page is opened. No API request falls through.
    await context.route('**/*', (route) => mockApi.handle(route))
    await use(mockApi)
    expect(mockApi.unexpected, 'Every API call must be mocked and external traffic must stay blocked').toEqual([])
    expect(pageErrors, 'Browser must not report uncaught application errors').toEqual([])
  }, { auto: true }],
})

export { expect }

export async function openTrip(page: Page, trip = tripA) {
  await page.goto('/trips/' + trip.id)
  await expect(page.getByRole('heading', { level: 1, name: trip.idea })).toBeVisible()
  await expect(page.getByRole('textbox', { name: '继续讨论群聊' })).toBeEnabled()
}

export async function settleBrowser(page: Page) {
  // Let fetch/json continuations and React's next paint finish without a time-based sleep.
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  }))
}

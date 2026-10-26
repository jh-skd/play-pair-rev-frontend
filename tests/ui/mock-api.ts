import { test as base, expect, type Page, type Route } from '@playwright/test'
import type { PlanDraft, PlanningState, Trip, User } from '../../src/domain'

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
    unresolved: ['午餐餐厅待讨论'],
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
    assumptions: [{ id: 'arrival', text: '周六上午九点可以到达' }],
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

export function makePlanning(trip: Trip, overrides: Partial<PlanningState> = {}): PlanningState {
  return {
    revision: trip.revision,
    messages: [{ role: 'assistant', content: trip.id === tripA.id ? 'A 的讨论记录' : 'B 的讨论记录' }],
    draft: makeDraft(trip.id === tripA.id ? '杭州' : '苏州'),
    confirmed_assumptions: [], problems: ['还需要确认同行人数'], published: null,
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
  private handlers = new Map<string, (route: Route) => void | Promise<void>>()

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
        ...state, revision: state.revision + 1,
        messages: [...state.messages, { role: 'user', content: body.message }, { role: 'assistant', content: '已收到补充。' }],
      }
      this.states.set(trip.id, next)
      await route.fulfill({ json: next })
      return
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

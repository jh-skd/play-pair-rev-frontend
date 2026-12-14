import { test as base, expect, type Page, type Route } from '@playwright/test'
import type { MediaImage, PlanDraft, PlanningState, PublishedPlan, SharedPlan, Trip, TripCover, User } from '../../src/domain'

const testOrigin = 'http://127.0.0.1:5191'
export const pairedTestOrigin = 'http://127.0.0.1:5217'

const tilePixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')

export async function fulfillMapTile(route: Route) {
  await route.fulfill({ status: 200, headers: { 'Content-Type': 'image/png' }, body: tilePixel })
}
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
    destinations: [label], requirements: ['希望安排节奏轻松一些'], unresolved: ['午餐餐厅待讨论'],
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

/** A publishable plan: no unresolved items and one confirmed assumption. */
export function makeV1(label = '杭州'): PlanDraft {
  const draft = makeDraft(label)
  // Every referenced URL must be a listed source, as the backend requires for V1.
  return { ...draft, unresolved: [], sources: [...draft.sources, { ...draft.sources[0], url: 'https://example.test/metro', title: '模拟地铁指南' }] }
}

/** Marks the trip's M1 state as published and seeds its shared current plan at the trip revision. */
export function publishTrip(mockApi: MockApi, trip: Trip, overrides: Partial<SharedPlan> = {}) {
  const plan = makeV1(trip.id === tripA.id ? '杭州' : '苏州')
  mockApi.states.set(trip.id, makePlanning(trip, {
    draft: plan, problems: [], confirmed_assumptions: ['arrival'],
    published: { number: 1, plan, confirmed_assumptions: ['arrival'], publisher_id: trip.owner_id, published_at: '2026-10-20T08:00:00Z' },
  }))
  mockApi.shared.set(trip.id, {
    trip_id: trip.id, revision: trip.revision, plan, confirmed_assumptions: ['arrival'],
    editor_id: trip.owner_id, updated_at: '2026-10-20T08:00:00Z', ...overrides,
  })
}

export { testUser }

export function makePlanning(trip: Trip, overrides: Partial<PlanningState> = {}): PlanningState {
  return {
    revision: trip.revision,
    messages: [{ role: 'assistant', content: trip.id === tripA.id ? 'A 的讨论记录' : 'B 的讨论记录' }],
    draft: makeDraft(trip.id === tripA.id ? '杭州' : '苏州'),
    confirmed_assumptions: [], problems: [], published: null,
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
  mediaImages = new Map<string, MediaImage>()
  covers = new Map<string, TripCover>()
  /** New map API: tests may override how a label resolves to a coordinate. */
  placeResolver?: (label: string, city: string) => { name: string; lat: number; lon: number; address?: string } | null
  tripImages = new Map<string, Record<string, unknown>>()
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

  async handle(route: Route, expectedOrigin = testOrigin) {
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
    if (url.hostname === 'server.arcgisonline.com') {
      await fulfillMapTile(route)
      return
    }
    if (url.origin !== expectedOrigin) {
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
    if (method === 'GET' && path === '/places' && url.searchParams.get('city') === '440100' && url.searchParams.get('query')?.trim()) {
      // Unseeded Guangzhou POI searches have no verified match. Tests can supply an explicit provider response via on().
      await route.fulfill({ json: { places: [] } })
      return
    }
    if (method === 'GET' && path === '/places/global') {
      const query = new URL(request.url()).searchParams.get('query') ?? ''
      const city = new URL(request.url()).searchParams.get('city') ?? ''
      const known: Record<string, { lat: number; lon: number; name: string }> = {
        杭州: { lat: 30.27, lon: 120.15, name: '杭州' }, 苏州: { lat: 31.30, lon: 120.62, name: '苏州' },
        断桥残雪: { lat: 30.259, lon: 120.148, name: '断桥残雪' }, 孤山: { lat: 30.253, lon: 120.139, name: '孤山' },
        灵隐寺: { lat: 30.241, lon: 120.101, name: '灵隐寺' }, 河坊街: { lat: 30.240, lon: 120.171, name: '河坊街' },
        龙井村: { lat: 30.219, lon: 120.105, name: '龙井村' }, 九溪烟树: { lat: 30.196, lon: 120.112, name: '九溪烟树' },
        钱塘江大桥: { lat: 30.200, lon: 120.144, name: '钱塘江大桥' },
      }
      const fallbackName = city.includes('苏州') ? '苏州' : '杭州'
      const base = known[query] ?? known[fallbackName]
      await route.fulfill({ json: { places: [{
        id: `osm:W:${query || base.name}`, name: query || base.name, address: `中国 · ${base.name}`,
        coordinate: { longitude: base.lon, latitude: base.lat }, country_code: 'CN', source: 'photon',
      }] } })
      return
    }
    if (method === 'GET' && path === '/weather/history') {
      await route.fulfill({ json: { location: '杭州', reference: true, days: [
        { date: '2027-01-12', text_day: '多云', text_night: '多云', temp_max: 12, temp_min: 4, icon: '2', precip_mm: 0, precipitation_probability: 0, probability_known: false },
        { date: '2027-01-13', text_day: '小雨', text_night: '小雨', temp_max: 10, temp_min: 3, icon: '61', precip_mm: 3.1, precipitation_probability: 0, probability_known: false },
      ] } })
      return
    }
    if (method === 'GET' && path === '/weather') {
      await route.fulfill({ json: { location: '杭州', days: [
        { date: '2026-10-24', text_day: '晴', text_night: '多云', temp_max: 21, temp_min: 12, icon: '100', precip_mm: 0, precipitation_probability: 5, probability_known: true },
        { date: '2026-10-25', text_day: '小雨', text_night: '阴', temp_max: 18, temp_min: 11, icon: '305', precip_mm: 2.4, precipitation_probability: 72, probability_known: true },
      ] } })
      return
    }
    if (method === 'GET' && path === '/media/images') {
      const query = new URL(request.url()).searchParams.get('query')?.toLowerCase() ?? ''
      const found = this.mediaImages.get(query)
      await route.fulfill({ json: { images: found ? [found] : [] } })
      return
    }
    if (method === 'GET' && (path.startsWith('/media/images/') || path.startsWith('/trip-images/'))) {
      const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
      await route.fulfill({ status: 200, headers: { 'Content-Type': 'image/png' }, body: pixel })
      return
    }
    if (method === 'GET' && path === '/trips') {
      await route.fulfill({ json: { trips: [...this.trips.values()] } })
      return
    }
    const segments = path.split('/').filter(Boolean)
    const trip = this.trips.get(segments[1])
    if (trip && method === 'GET' && segments[2] === 'places' && segments.length === 3) {
      await route.fulfill({ json: { places: [] } })
      return
    }
    if (trip && method === 'PUT' && segments[2] === 'places' && segments.length === 4) {
      const body = (request.postDataJSON() ?? {}) as { label?: string; kind?: string; city?: string }
      const label = String(body.label ?? '')
      const city = String(body.city ?? '')
      const known: Record<string, { lat: number; lon: number; name: string }> = {
        杭州: { lat: 30.27, lon: 120.15, name: '杭州' }, 苏州: { lat: 31.30, lon: 120.62, name: '苏州' },
        断桥残雪: { lat: 30.259, lon: 120.148, name: '断桥残雪' }, 孤山: { lat: 30.253, lon: 120.139, name: '孤山' },
        灵隐寺: { lat: 30.241, lon: 120.101, name: '灵隐寺' }, 河坊街: { lat: 30.240, lon: 120.171, name: '河坊街' },
        龙井村: { lat: 30.219, lon: 120.105, name: '龙井村' }, 九溪烟树: { lat: 30.196, lon: 120.112, name: '九溪烟树' },
        钱塘江大桥: { lat: 30.200, lon: 120.144, name: '钱塘江大桥' }, 杭州湖边: { lat: 30.255, lon: 120.15, name: '杭州湖边' },
      }
      const found: { name: string; lat: number; lon: number; address?: string } | null = this.placeResolver
        ? this.placeResolver(label, city)
        : known[label] ?? { name: label, lat: 30.27, lon: 120.15, address: '中国 · 杭州' }
      await route.fulfill({ json: {
        subject_key: segments[3], label, kind: body.kind ?? 'place', place_id: found ? `osm:W:${label}` : '',
        name: found?.name ?? '', address: found?.address ?? '', source: found ? 'photon' : '',
        country_code: found ? 'CN' : '', coordinate: found ? { latitude: found.lat, longitude: found.lon } : null,
        precision: found ? 'exact' : 'unresolved', confirmed: false, resolved_at: '2027-01-01T00:00:00Z',
      } })
      return
    }
    if (trip && method === 'GET' && segments[2] === 'images' && segments.length === 3) {
      await route.fulfill({ json: { images: [...this.tripImages.values()] } })
      return
    }
    if (trip && method === 'PUT' && segments[2] === 'images' && segments.length === 4) {
      const body = (request.postDataJSON() ?? {}) as { kind?: string; fingerprint?: string; queries?: { text?: string }[] }
      if (body.kind === 'place') {
        // Specific attractions require a verified source; keyword stock is not used.
        await route.fulfill({ status: 404, json: { error: 'not_found' } })
        return
      }
      const query = body.queries?.[0]?.text?.toLowerCase() ?? ''
      const source = this.mediaImages.get(query)
      if (!source) {
        await route.fulfill({ status: 404, json: { error: 'not_found' } })
        return
      }
      const image = {
        subject_key: segments[3], kind: body.kind ?? 'destination', fingerprint: body.fingerprint ?? '',
        image_url: '/trip-images/mock-binding', source_page_url: source.source_page_url,
        source: source.source, author: source.author, license: source.license,
        license_url: source.license_url, title: source.title, width: source.width, height: source.height,
        verified: source.verified, query_text: body.queries?.[0]?.text ?? '',
      }
      this.tripImages.set(segments[3], image)
      await route.fulfill({ json: image })
      return
    }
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
        ...state,
        messages: [...state.messages, { role: 'user', content: body.message }, { role: 'assistant', content: '已收到补充。' }],
      }
      this.states.set(trip.id, next)
      await route.fulfill({ json: next })
      return
    }
    if (trip && method === 'POST' && segments[2] === 'plan' && segments.length === 3) {
      const state = this.states.get(trip.id)!
      if (state.published) { await route.fulfill({ json: state.published }); return }
      if (request.postDataJSON().revision !== state.revision) { await route.fulfill({ status: 409, json: { error: 'conflict' } }); return }
      if (!state.draft || state.problems.length) { await route.fulfill({ status: 422, json: { error: 'plan_incomplete' } }); return }
      const published: PublishedPlan = { number: 1, plan: state.draft, confirmed_assumptions: state.confirmed_assumptions, publisher_id: trip.owner_id, published_at: '2026-10-20T08:00:00Z' }
      const revision = state.revision + 1
      this.states.set(trip.id, { ...state, revision, published })
      this.trips.set(trip.id, { ...trip, revision })
      this.shared.set(trip.id, { trip_id: trip.id, revision, plan: state.draft, confirmed_assumptions: state.confirmed_assumptions, editor_id: trip.owner_id, updated_at: published.published_at })
      await route.fulfill({ json: published })
      return
    }
    if (trip && method === 'PUT' && segments[2] === 'assumptions' && segments.length === 3) {
      const body = request.postDataJSON() as { revision: number; assumption_ids: string[] }
      const state = this.states.get(trip.id)!
      const next: PlanningState = {
        ...state, revision: state.revision + 1, confirmed_assumptions: body.assumption_ids,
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
      await route.fulfill({ json: { trip_id: invitation.tripId, idea: owner.idea, version: { number: 1, plan: current.plan, confirmed_assumptions: current.confirmed_assumptions, publisher_id: owner.owner_id, published_at: '2026-10-20T08:00:00Z' } } })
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
    if (method === 'GET' && segments[0] === 'covers' && segments.length === 2) {
      const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
      await route.fulfill({ status: 200, headers: { 'Content-Type': 'image/png' }, body: pixel })
      return
    }
    if (trip && segments[2] === 'cover' && segments.length === 3) {
      if (method === 'GET') {
        const cover = this.covers.get(trip.id)
        if (!cover) { await route.fulfill({ status: 404, json: { error: 'not_found' } }); return }
        await route.fulfill({ json: cover })
        return
      }
      if (method === 'PUT') {
        const body = request.postDataJSON() as { source_type: 'self' | 'third_party'; source_name: string; source_url?: string; author?: string }
        const cover: TripCover = {
          image_url: `/covers/mock-${trip.id}`, source_type: body.source_type, source_name: body.source_name,
          source_url: body.source_url ?? '', author: body.author ?? '', updated_at: '2026-11-13T10:00:00Z',
        }
        this.covers.set(trip.id, cover)
        trip.cover_url = cover.image_url
        trip.cover_source_type = cover.source_type
        trip.cover_source_name = cover.source_name
        trip.cover_source_url = cover.source_url
        trip.cover_author = cover.author
        await route.fulfill({ json: cover })
        return
      }
      if (method === 'DELETE') {
        this.covers.delete(trip.id)
        delete trip.cover_url
        await route.fulfill({ status: 204 })
        return
      }
    }
    if (trip && segments[2] === 'pin' && segments.length === 3) {
      trip.pinned = method === 'PUT'
      await route.fulfill({ status: 204 })
      return
    }
    if (trip && segments.length === 2 && method === 'DELETE') {
      this.trips.delete(trip.id)
      this.states.delete(trip.id)
      await route.fulfill({ json: { removed: trip.owner_id === testUser.id ? 'trip' : 'left' } })
      return
    }
    if (trip && segments[2] === 'shared-plan' && segments.length === 3) {
      const current = this.shared.get(trip.id)
      if (!current) { await route.fulfill({ status: 404, json: { error: 'not_found' } }); return }
      if (method === 'GET') { await route.fulfill({ json: current }); return }
      if (method === 'PUT') {
        const body = request.postDataJSON() as { revision: number; plan: PlanDraft; confirmed_assumptions: string[] }
        if (body.revision !== current.revision) { await route.fulfill({ status: 409, json: { error: 'conflict' } }); return }
        const next: SharedPlan = { ...current, revision: current.revision + 1, plan: body.plan, confirmed_assumptions: body.confirmed_assumptions, editor_id: testUser.id, updated_at: '2026-10-26T09:00:00Z' }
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
    await context.addInitScript(({ key, origins }) => {
      if (origins.includes(location.origin)) {
        sessionStorage.setItem(key, 'mock-ui-session-only')
        localStorage.setItem('playpair.locale.v1', 'zh-CN')
      }
    }, { key: sessionKey, origins: [testOrigin, pairedTestOrigin] })
    // A context-wide catch-all is installed before any page is opened. No API request falls through.
    await context.route('**/*', (route) => mockApi.handle(route))
    await use(mockApi)
    expect(mockApi.unexpected, 'Every API call must be mocked and external traffic must stay blocked').toEqual([])
    expect(pageErrors, 'Browser must not report uncaught application errors').toEqual([])
  }, { auto: true }],
})

export { expect }

export async function openDiscussion(page: Page) {
  const discussion = page.locator('#discussion-panel')
  const plan = page.locator('#plan-panel')
  await expect.poll(async () => (await discussion.isVisible()) || (await plan.isVisible())).toBe(true)
  // The first draft arriving switches the shell to the plan view, so a single
  // click can be undone while the trip is still loading; retry until it stays.
  await expect.poll(async () => {
    if (await discussion.isVisible()) return true
    const chat = page.getByRole('button', { name: '聊天讨论', exact: true })
    if (await chat.isVisible()) await chat.click()
    return discussion.isVisible()
  }).toBe(true)
}

export async function openChat(page: Page) {
  const composer = page.getByRole('textbox', { name: '继续讨论群聊' })
  // A trip switch briefly keeps the previous pane mounted, and the first draft
  // arriving switches the shell to the plan view; retry until the composer
  // survives the next paint instead of accepting a stale one.
  await expect.poll(async () => {
    if (await composer.isVisible()) {
      await settleBrowser(page)
      if (await composer.isVisible()) return true
    }
    const chat = page.getByRole('button', { name: '聊天讨论', exact: true })
    if (await chat.isVisible()) await chat.click()
    return false
  }, { timeout: 10_000 }).toBe(true)
}

export async function openTrip(page: Page, trip = tripA) {
  await page.goto('/trips/' + trip.id)
  await openChat(page)
  await expect(page.getByRole('heading', { level: 1, name: trip.idea })).toBeVisible()
  await expect(page.getByRole('textbox', { name: '继续讨论群聊' })).toBeEnabled()
}

export async function settleBrowser(page: Page) {
  // Let fetch/json continuations and React's next paint finish without a time-based sleep.
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  }))
}

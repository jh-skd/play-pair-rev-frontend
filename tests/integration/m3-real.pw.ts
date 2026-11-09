import { readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import type { components } from '../../src/api/openapi'

type Schema = components['schemas']
type Credentials = { email: string; password: string }
type IntegrationFixture = {
  test_only: true
  synthetic_plan_seeded: true
  base_url: string
  database: string
  planning_trip_id?: string
  trip_id: string
  owner: { id: string; credentials: Credentials }
  member: { id: string; credentials: Credentials }
}

function readFixture(): IntegrationFixture {
  const fixturePath = process.env.PLAYPAIR_INTEGRATION_FIXTURE
  if (!fixturePath) throw new Error('PLAYPAIR_INTEGRATION_FIXTURE is required for real local backend tests.')
  const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as IntegrationFixture
  if (fixture.test_only !== true || fixture.synthetic_plan_seeded !== true
    || fixture.base_url !== (process.env.PLAYPAIR_INTEGRATION_BACKEND_URL ?? 'http://127.0.0.1:18080')
    || fixture.database !== (fixture.base_url === 'http://127.0.0.1:18082' ? 'playpair_todos_test' : 'playpair_m3_test')
    || !fixture.trip_id || !fixture.owner?.credentials?.email || !fixture.owner.credentials.password
    || !fixture.member?.credentials?.email || !fixture.member.credentials.password) {
    throw new Error('The fixture must identify the dedicated test database for the selected local backend and its disposable owner/member accounts. Production fixtures are not accepted.')
  }
  return fixture
}

const fixture = readFixture()
const base = `/trips/${encodeURIComponent(fixture.trip_id)}`
const mapProviderMode = process.env.PLAYPAIR_INTEGRATION_MAP_PROVIDER
if (mapProviderMode && mapProviderMode !== 'live' && mapProviderMode !== 'unavailable') {
  throw new Error('PLAYPAIR_INTEGRATION_MAP_PROVIDER must be live or unavailable when set.')
}

test('the real map endpoints authenticate and reject invalid parameters without a provider request or plan change', async ({ request }) => {
  const data: Schema['StaticMapRequest'] = {
    center: { longitude: 120.142, latitude: 30.248 }, zoom: 14, width: 800, height: 480,
    markers: [{ coordinate: { longitude: 120.142, latitude: 30.248 }, label: '1' }],
  }
  const walking: Schema['WalkingRouteRequest'] = { origin: data.center, destination: { longitude: 120.15, latitude: 30.25 } }
  expect((await request.post('/api/maps/static', { data })).status()).toBe(401)
  expect((await request.post('/api/routes/walking', { data: walking })).status()).toBe(401)
  expect((await request.get('/api/places?query=West+Lake&city=Hangzhou')).status()).toBe(401)
  const login = await request.post('/api/sessions', { data: fixture.member.credentials })
  expect(login.status()).toBe(201)
  const session = await login.json() as Schema['Session']
  const headers = { Authorization: `Bearer ${session.token}` }
  try {
    const initial = await readSharedPlan(request, headers)
    for (const invalid of [{ ...data, zoom: 18 }, { ...data, markers: Array.from({ length: 11 }, () => data.markers![0]) }]) {
      const response = await request.post('/api/maps/static', { headers, data: invalid })
      expect(response.status()).toBe(422)
      expect(await response.json()).toEqual({ error: 'invalid_input' })
    }
    for (const invalid of [
      { ...walking, destination: walking.origin },
      { ...walking, destination: { longitude: 181, latitude: 30.25 } },
    ]) {
      const response = await request.post('/api/routes/walking', { headers, data: invalid })
      expect(response.status()).toBe(422)
      expect(await response.json()).toEqual({ error: 'invalid_input' })
    }
    for (const query of [new URLSearchParams({ query: 'West Lake' }), new URLSearchParams({ query: 'West Lake', city: '杭'.repeat(41) })]) {
      const response = await request.get(`/api/places?${query}`, { headers })
      expect(response.status()).toBe(422)
      expect(await response.json()).toEqual({ error: 'invalid_input' })
    }
    // Authentication and these validation failures return before any geo provider method runs.
    expect(await readSharedPlan(request, headers)).toEqual(initial)
  } finally {
    expect((await request.delete('/api/sessions/current', { headers })).status()).toBe(204)
  }
})

test('the real map provider is exercised only in the explicitly selected live or unavailable mode', async ({ page }) => {
  test.skip(!mapProviderMode, 'Set PLAYPAIR_INTEGRATION_MAP_PROVIDER=live or unavailable to exercise the configured geo provider.')
  const requests: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/')) requests.push(`${request.method()} ${url.pathname.slice(4)}`)
  })
  await loginMember(page)
  const token = await page.evaluate(() => sessionStorage.getItem('playpair.m1.session.v1'))
  expect(token).toBeTruthy()
  const headers = { Authorization: `Bearer ${token}` }
  const initial = await readSharedPlan(page.request, headers)
  const map = page.getByRole('region', { name: 'Trip map', exact: true })
  await expect(map).toBeVisible()
  try {
    expect(requests.filter((path) => ['GET /places', 'POST /maps/static', 'POST /routes/walking'].includes(path))).toEqual([])
    if (mapProviderMode === 'unavailable') {
      await map.getByRole('textbox', { name: 'City', exact: true }).fill('Hangzhou')
      await map.getByRole('textbox', { name: 'Place or keyword', exact: true }).fill('West Lake')
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await withResponse(page, 'GET', '/places', 503,
          () => map.getByRole('button', { name: 'Search places', exact: true }).click())
        await expect(map.getByRole('alert')).toHaveText('The map service is temporarily unavailable. Please try again later.')
        await expect(map.getByRole('button', { name: 'Search places', exact: true })).toBeEnabled()
      }
      await expect(map.getByRole('textbox', { name: 'Place or keyword', exact: true })).toHaveValue('West Lake')
      expect(requests.filter((path) => path === 'GET /places')).toHaveLength(2)
      expect(requests.filter((path) => ['POST /maps/static', 'POST /routes/walking'].includes(path))).toEqual([])
    } else {
      const origin = await chooseLivePlace(page, map, '断桥残雪')
      const destination = await chooseLivePlace(page, map, '湖滨公园')
      expect(origin.id).not.toBe(destination.id)
      expect(origin.coordinate).not.toEqual(destination.coordinate)
      const walking = map.getByRole('region', { name: 'How far is the walk?', exact: true })
      await expect(walking.getByRole('button', { name: 'Check walking', exact: true })).toBeDisabled()
      expect(requests.filter((path) => path === 'POST /routes/walking')).toEqual([])
      await walking.getByRole('combobox', { name: 'From', exact: true }).selectOption(origin.id)
      await walking.getByRole('combobox', { name: 'To', exact: true }).selectOption(destination.id)
      const response = await withResponse(page, 'POST', '/routes/walking', 200,
        () => walking.getByRole('button', { name: 'Check walking', exact: true }).click())
      const estimate = await response.json() as Schema['WalkingRoute']
      expect(estimate).toMatchObject({ origin: origin.coordinate, destination: destination.coordinate, mode: 'walking', source: 'amap' })
      expect(Number.isSafeInteger(estimate.distance_meters)).toBe(true)
      expect(Number.isSafeInteger(estimate.duration_seconds)).toBe(true)
      expect(estimate.distance_meters).toBeGreaterThan(0)
      expect(estimate.duration_seconds).toBeGreaterThan(0)
      const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })
      const distance = format.format(estimate.distance_meters >= 1000 ? estimate.distance_meters / 1000 : estimate.distance_meters)
      await expect(walking.locator('.trip-walking-result > div').filter({ hasText: 'Walking distance' }).locator('dd')).toHaveText(`${distance}${estimate.distance_meters >= 1000 ? 'km' : 'm'}`)
      await expect(walking.locator('.trip-walking-result > div').filter({ hasText: 'Estimated time' }).locator('dd')).toHaveText(`${format.format(Math.ceil(estimate.duration_seconds / 60))}min`)
      expect(requests.filter((path) => path === 'GET /places')).toHaveLength(2)
      expect(requests.filter((path) => path === 'POST /maps/static')).toHaveLength(2)
      expect(requests.filter((path) => path === 'POST /routes/walking')).toHaveLength(1)
    }
    expect(requests.filter((path) => path.endsWith('/discussion/ai') || path.endsWith('/assistant/plan'))).toEqual([])
    expect(await readSharedPlan(page.request, headers)).toEqual(initial)
    await mkdir('output/playwright', { recursive: true })
    await page.screenshot({ path: `output/playwright/static-map-real-${mapProviderMode}.png`, fullPage: true, animations: 'disabled' })
  } finally {
    expect((await page.request.delete('/api/sessions/current', { headers })).status()).toBe(204)
  }
})

async function readSharedPlan(request: APIRequestContext, headers: Record<string, string>) {
  const response = await request.get(`/api${base}/shared-plan`, { headers })
  expect(response.status()).toBe(200)
  return await response.json() as Schema['SharedPlan']
}

async function chooseLivePlace(page: Page, map: Locator, keyword: string): Promise<Schema['Place']> {
  await map.getByRole('textbox', { name: 'City', exact: true }).fill('杭州')
  await map.getByRole('textbox', { name: 'Place or keyword', exact: true }).fill(keyword)
  const search = await withResponse(page, 'GET', '/places', 200,
    () => map.getByRole('button', { name: 'Search places', exact: true }).click())
  const result = await search.json() as Schema['PlaceList']
  const place = result.places.find((item) => item.name === keyword) ?? result.places.find((item) => item.name.includes(keyword))
  if (!place) throw new Error(`The live Hangzhou search did not return the requested POI: ${keyword}.`)
  expect(place.source).toBe('amap')
  expect(place.id).toBeTruthy()
  expect(Number.isFinite(place.coordinate.longitude) && Number.isFinite(place.coordinate.latitude)).toBe(true)
  const image = map.getByRole('img', { name: 'Map of selected places', exact: true })
  const previousSource = await image.count() ? await image.getAttribute('src') : null
  const imageResponse = await withResponse(page, 'POST', '/maps/static', 200,
    () => map.getByRole('button', { name: `Show on map: ${place.name}`, exact: true }).click())
  expect(imageResponse.headers()['content-type']).toContain('image/png')
  await expect(image).toBeVisible()
  if (previousSource) await expect(image).not.toHaveAttribute('src', previousSource)
  await expect.poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBe(800)
  await expect(map.locator('.trip-map-viewport')).toHaveAttribute('aria-busy', 'false')
  // Read the already displayed blob, avoiding an extra supplier request and CDP's
  // unavailable response body after the app consumes the binary fetch response.
  const pngSignature = await image.evaluate(async (node) => {
    const response = await fetch((node as HTMLImageElement).currentSrc)
    return Array.from(new Uint8Array(await response.arrayBuffer()).subarray(0, 8))
  })
  expect(pngSignature).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
  return place
}

async function loginMember(page: Page) {
  await page.goto('/login')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.getByLabel('Email', { exact: true }).fill(fixture.member.credentials.email)
  await page.getByLabel('Password', { exact: true }).fill(fixture.member.credentials.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL('/')
  await page.goto(base)
  await page.getByRole('button', { name: 'Negotiation workspace', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Shared negotiation', exact: true })).toBeVisible()
  const workspace = page.locator('.negotiation-workspace')
  await expect(workspace.getByRole('textbox', { name: 'Message to members', exact: true })).toBeVisible()
  return workspace
}

async function withResponse(page: Page, method: string, path: string, expectedStatus: number, action: () => Promise<unknown>) {
  const pending = page.waitForResponse((response) => response.request().method() === method
    && new URL(response.url()).pathname === `/api${path}`)
  await action()
  const response = await pending
  expect(response.status(), `${method} ${path}`).toBe(expectedStatus)
  return response
}


async function applyAIProposalAndRestore(page: Page, workspace: Locator, tripBase: string, proposal: Schema['PlanProposal'], initial: Schema['SharedPlan'], artifactDir: string) {
  const card = workspace.getByRole('article', { name: proposal.plan.title, exact: true })
  await expect(card.getByRole('button', { name: 'Apply suggestion', exact: true })).toHaveCount(0)
  await withResponse(page, 'POST', tripBase + '/plan-proposals/' + proposal.id + '/confirm', 200,
    () => card.getByRole('button', { name: 'Confirm and share suggestion', exact: true }).click())
  await card.getByRole('button', { name: 'Apply suggestion', exact: true }).click()
  const applyDialog = workspace.getByRole('alertdialog', { name: 'Apply suggestion', exact: true })
  const applying = await withResponse(page, 'POST', tripBase + '/plan-proposals/' + proposal.id + '/apply', 200,
    () => applyDialog.getByRole('button', { name: 'Confirm apply', exact: true }).click())
  const applied = await applying.json() as Schema['SharedPlan']
  expect(applied.revision).toBeGreaterThan(initial.revision)
  expect(applied.plan.title).toBe(proposal.plan.title)
  await workspace.getByRole('tab', { name: 'History', exact: true }).click()
  const previous = workspace.locator('.negotiation-history > li').filter({ hasText: 'Revision ' + initial.revision + ' ·' })
  await withResponse(page, 'GET', tripBase + '/shared-plan/compare', 200,
    () => previous.getByRole('button', { name: 'Compare with current', exact: true }).click())
  await previous.getByRole('button', { name: 'Restore this version', exact: true }).click()
  const restore = workspace.getByRole('alertdialog', { name: 'Restore this version', exact: true })
  const restoring = await withResponse(page, 'POST', tripBase + '/shared-plan/revert', 200,
    () => restore.getByRole('button', { name: 'Confirm restore', exact: true }).click())
  const restored = await restoring.json() as Schema['SharedPlan']
  expect(restored.revision).toBeGreaterThan(applied.revision)
  expect(restored.plan).toEqual(initial.plan)
  await page.screenshot({ path: artifactDir + '/history-restored.png', fullPage: true })
  return { applied, restored }
}

test.beforeEach(async ({ page }) => {
  // Business API traffic is never intercepted or mocked in this suite.
  await page.route('https://fonts.googleapis.com/**', (route) => route.fulfill({ contentType: 'text/css', body: '' }))
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort())
})

test('member negotiates against the real backend, confirms a private suggestion, compares and restores a version', async ({ page }) => {
  const paths: string[] = []
  const pageErrors: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/')) paths.push(url.pathname.slice(4))
  })
  page.on('pageerror', (error) => pageErrors.push(error.message))
  const workspace = await loginMember(page)
  const token = await page.evaluate(() => sessionStorage.getItem('playpair.m1.session.v1'))
  expect(token).toBeTruthy()
  const authorization = { Authorization: `Bearer ${token}` }
  const initialResponse = await page.request.get(`/api${base}/shared-plan`, { headers: authorization })
  expect(initialResponse.status()).toBe(200)
  const initial = await initialResponse.json() as Schema['SharedPlan']
  const marker = Date.now().toString()
  const message = `[ISOLATED BROWSER TEST] Discuss a relaxed route ${marker}`

  await workspace.getByRole('textbox', { name: 'Message to members', exact: true }).fill(message)
  await withResponse(page, 'POST', `${base}/discussion/messages`, 201,
    () => workspace.getByRole('button', { name: 'Send to members', exact: true }).click())
  await expect(workspace.getByRole('list', { name: 'Member discussion' }).getByText(message, { exact: true })).toBeVisible()
  await mkdir('output/playwright', { recursive: true })
  await workspace.getByRole('heading', { name: 'Shared negotiation', exact: true }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'output/playwright/m3-real-discussion-1440.png', fullPage: true })

  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  const soft = `[ISOLATED BROWSER TEST] Prefer a quiet coffee stop ${marker}`
  await workspace.getByRole('combobox', { name: 'Requirement type', exact: true }).selectOption('soft')
  await workspace.getByLabel('Requirement text', { exact: true }).fill(soft)
  await withResponse(page, 'POST', `${base}/requirements`, 201,
    () => workspace.getByRole('button', { name: 'Add requirement', exact: true }).click())
  const softCard = workspace.locator('.negotiation-requirements > li').filter({ hasText: soft })
  await expect(softCard.getByRole('button', { name: 'Withdraw requirement', exact: true })).toBeEnabled()
  // Wait on the created row's own DELETE URL rather than assuming an identifier.
  const withdrawing = page.waitForResponse((response) => response.request().method() === 'DELETE'
    && new URL(response.url()).pathname.startsWith(`/api${base}/requirements/`))
  await softCard.getByRole('button', { name: 'Withdraw requirement', exact: true }).click()
  expect((await withdrawing).status()).toBe(204)
  // The real snapshot contains active requirements only after withdrawal.
  await expect(softCard).toHaveCount(0)

  const hard = `[ISOLATED BROWSER TEST] Budget cap ${marker}`
  await workspace.getByRole('combobox', { name: 'Requirement type', exact: true }).selectOption('hard')
  await workspace.getByLabel('Requirement text', { exact: true }).fill(hard)
  await workspace.getByRole('combobox', { name: 'Constraint type', exact: true }).selectOption('max_budget_minor')
  await workspace.getByLabel('Budget limit (CNY)', { exact: true }).fill('1')
  await withResponse(page, 'POST', `${base}/requirements`, 201,
    () => workspace.getByRole('button', { name: 'Add requirement', exact: true }).click())
  await expect(workspace.getByRole('status').filter({ hasText: 'The current plan conflicts with member requirements' })).toBeVisible()
  const hardCard = workspace.locator('.negotiation-requirements > li').filter({ hasText: hard })
  const withdrawingHard = page.waitForResponse((response) => response.request().method() === 'DELETE'
    && new URL(response.url()).pathname.startsWith(`/api${base}/requirements/`))
  await hardCard.getByRole('button', { name: 'Withdraw requirement', exact: true }).click()
  expect((await withdrawingHard).status()).toBe(204)
  await expect(workspace.getByText('The current plan conflicts with member requirements', { exact: true })).toHaveCount(0)

  const candidateName = `[ISOLATED BROWSER TEST] West Lake ${marker}`
  await workspace.getByLabel('Candidate name', { exact: true }).fill(candidateName)
  await workspace.getByRole('combobox', { name: 'Source message', exact: true }).selectOption({ label: message })
  await withResponse(page, 'POST', `${base}/candidates`, 201,
    () => workspace.getByRole('button', { name: 'Add candidate', exact: true }).click())
  const candidate = workspace.getByRole('article', { name: candidateName, exact: true })
  for (const stance of ['Support', 'Oppose', 'Withdraw position']) {
    await withResponse(page, 'PUT', `${base}/positions`, 200,
      () => candidate.getByRole('button', { name: stance, exact: true }).click())
    await expect(candidate.getByRole('button', { name: stance, exact: true })).toHaveAttribute('aria-pressed', 'true')
  }
  await expect(candidate).toContainText('Undeclared members (2)')

  const title = `[ISOLATED BROWSER TEST] Member suggestion ${marker}`
  await workspace.getByRole('button', { name: 'Create plan suggestion', exact: true }).click()
  const editor = workspace.getByRole('form', { name: 'Suggest plan changes', exact: true })
  await editor.getByRole('textbox', { name: 'Plan title', exact: true }).fill(title)
  const creating = await withResponse(page, 'POST', `${base}/plan-proposals`, 201,
    () => editor.getByRole('button', { name: 'Save private suggestion', exact: true }).click())
  const proposal = await creating.json() as Schema['PlanProposal']
  const proposalCard = workspace.getByRole('article', { name: title, exact: true })
  await expect(proposalCard).toContainText('Private · Awaiting your confirmation')

  const ownerLogin = await page.request.post('/api/sessions', { data: fixture.owner.credentials })
  expect(ownerLogin.status()).toBe(201)
  const ownerSession = await ownerLogin.json() as Schema['Session']
  const ownerHeaders = { Authorization: `Bearer ${ownerSession.token}` }
  const ownerBefore = await page.request.get(`/api${base}/negotiation`, { headers: ownerHeaders })
  const privateSnapshot = await ownerBefore.json() as Schema['NegotiationSnapshot']
  expect(privateSnapshot.proposals.some((item) => item.id === proposal.id)).toBe(false)

  await withResponse(page, 'POST', `${base}/plan-proposals/${proposal.id}/confirm`, 200,
    () => proposalCard.getByRole('button', { name: 'Confirm and share suggestion', exact: true }).click())
  await expect(proposalCard).toContainText('Public · Pending')
  const ownerAfter = await page.request.get(`/api${base}/negotiation`, { headers: ownerHeaders })
  expect(((await ownerAfter.json()) as Schema['NegotiationSnapshot']).proposals.some((item) => item.id === proposal.id)).toBe(true)
  await proposalCard.getByRole('button', { name: 'Apply suggestion', exact: true }).click()
  const applyDialog = workspace.getByRole('alertdialog', { name: 'Apply suggestion', exact: true })
  const applying = await withResponse(page, 'POST', `${base}/plan-proposals/${proposal.id}/apply`, 200,
    () => applyDialog.getByRole('button', { name: 'Confirm apply', exact: true }).click())
  const applied = await applying.json() as Schema['SharedPlan']
  expect(applied.revision).toBeGreaterThan(initial.revision)
  await expect(proposalCard).toContainText('Applied')

  await workspace.getByRole('tab', { name: 'History', exact: true }).click()
  const previous = workspace.locator('.negotiation-history > li').filter({ hasText: `Revision ${initial.revision} ·` })
  await withResponse(page, 'GET', `${base}/shared-plan/compare`, 200,
    () => previous.getByRole('button', { name: 'Compare with current', exact: true }).click())
  await expect(workspace.getByLabel('Version differences', { exact: true })).toContainText(title)
  await previous.getByRole('button', { name: 'Restore this version', exact: true }).click()
  const restoreDialog = workspace.getByRole('alertdialog', { name: 'Restore this version', exact: true })
  const restoring = await withResponse(page, 'POST', `${base}/shared-plan/revert`, 200,
    () => restoreDialog.getByRole('button', { name: 'Confirm restore', exact: true }).click())
  const restored = await restoring.json() as Schema['SharedPlan']
  expect(restored.revision).toBeGreaterThan(applied.revision)
  expect(restored.plan.title).toBe(initial.plan.title)
  await expect(restoreDialog).toHaveCount(0)
  await page.screenshot({ path: 'output/playwright/m3-real-history-1440.png', fullPage: true })
  expect(paths.filter((path) => [`${base}/planning`, `${base}/messages`, `${base}/todos/confirmations`, `${base}/plan`].includes(path))).toEqual([])
  expect(paths.filter((path) => path === `${base}/discussion/ai` || path === `${base}/assistant/plan` || path === '/places')).toEqual([])
  expect(pageErrors).toEqual([])
})

test('the real member workspace fits narrow screens and preserves a draft when switching languages', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const workspace = await loginMember(page)
  const composer = workspace.getByRole('textbox', { name: 'Message to members', exact: true })
  await composer.fill('[ISOLATED BROWSER TEST] An unsent member draft')
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('zh-CN')
  await expect(workspace.getByRole('textbox', { name: '发送给成员的消息', exact: true })).toHaveValue('[ISOLATED BROWSER TEST] An unsent member draft')
  await page.getByRole('combobox', { name: '语言', exact: true }).selectOption('en')
  await expect(composer).toHaveValue('[ISOLATED BROWSER TEST] An unsent member draft')
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const title = page.locator('.member-trip-view .chat-head h1')
    const titleBox = await title.boundingBox()
    const copyBox = await page.locator('.member-trip-view .chat-head-copy').boundingBox()
    const actionsBox = await page.locator('.member-trip-view .chat-head-actions').boundingBox()
    expect(titleBox?.width, `Trip title remains readable at ${width}px`).toBeGreaterThan(120)
    if (!copyBox || !actionsBox) throw new Error('The member title and actions must both be visible.')
    expect(actionsBox.y, `Header actions have a separate row at ${width}px`).toBeGreaterThanOrEqual(copyBox.y + copyBox.height - 1)
    await page.screenshot({ path: `output/playwright/m3-real-discussion-${width}.png`, fullPage: true })
    await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
    await expect(workspace.getByRole('heading', { name: 'Member requirements', exact: true })).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: `output/playwright/m3-real-decisions-${width}.png`, fullPage: true })
    await workspace.getByRole('tab', { name: 'Discussion', exact: true }).click()
  }
})

test('the owner generates an invite from Plan and an existing member opens its code against the real backend', async ({ page, browser, baseURL }) => {
  await page.goto('/login')
  await page.getByLabel('Email', { exact: true }).fill(fixture.owner.credentials.email)
  await page.getByLabel('Password', { exact: true }).fill(fixture.owner.credentials.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL('/')
  const ownerToken = await page.evaluate(() => sessionStorage.getItem('playpair.m1.session.v1'))
  expect(ownerToken).toBeTruthy()
  const ownerHeaders = { Authorization: `Bearer ${ownerToken}` }
  await page.goto(base)
  await page.getByRole('button', { name: 'View published plan', exact: true }).click()
  const plan = page.getByRole('region', { name: 'Plan', exact: true })
  await plan.getByRole('button', { name: 'Invite friends', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Invite friends to join', exact: true })
  let created: Schema['CreatedInvitation'] | null = null
  let revoked = false
  const memberContext = await browser.newContext({ baseURL })
  const memberPage = await memberContext.newPage()
  const paths: string[] = []
  for (const current of [page, memberPage]) {
    current.on('request', (request) => {
      const url = new URL(request.url())
      if (url.pathname.startsWith('/api/')) paths.push(url.pathname.slice(4))
    })
  }
  // The second browser context has its own login and only static fonts are intercepted.
  await memberPage.route('https://fonts.googleapis.com/**', (route) => route.fulfill({ contentType: 'text/css', body: '' }))
  await memberPage.route('https://fonts.gstatic.com/**', (route) => route.abort())
  try {
    const response = await withResponse(page, 'POST', `${base}/invitations`, 201,
      () => dialog.getByRole('button', { name: 'Create trip invite', exact: true }).click())
    created = await response.json() as Schema['CreatedInvitation']
    expect(created.trip_id).toBe(fixture.trip_id)
    const code = dialog.getByRole('textbox', { name: 'Invite code', exact: true })
    await expect(code).toHaveValue(created.token)
    await expect(dialog.getByRole('textbox', { name: 'Invite link', exact: true })).toHaveValue(new URL(`/invite/${created.token}`, page.url()).href)
    const sharedCode = await code.inputValue()

    await loginMember(memberPage)
    await memberPage.goto('/')
    await memberPage.getByRole('textbox', { name: 'Join with a trip invite', exact: true }).fill(sharedCode)
    const previewResponse = await withResponse(memberPage, 'GET', `/invitations/${sharedCode}`, 200,
      () => memberPage.getByRole('button', { name: 'View invite', exact: true }).click())
    const preview = await previewResponse.json() as Schema['InvitationPreview']
    expect(preview.trip_id).toBe(fixture.trip_id)
    await expect(memberPage.getByRole('heading', { level: 1, name: preview.version.plan.title, exact: true })).toBeVisible()
    // This fixture member has already joined; this validates opening, not a new-member acceptance.
    await expect(memberPage.getByText('You already joined this trip.', { exact: true })).toBeVisible()
    await memberPage.getByRole('button', { name: 'Open trip', exact: true }).click()
    await expect(memberPage).toHaveURL(base)
    await expect(memberPage.locator('.member-trip-view')).toBeVisible()
    expect(paths.filter((path) => path.endsWith('/accept'))).toEqual([])

    await withResponse(page, 'DELETE', `${base}/invitations/${created.id}`, 204,
      () => dialog.getByRole('button', { name: 'Revoke this trip invite', exact: true }).click())
    revoked = true
    await expect(code).toBeDisabled()
    await expect(dialog.getByText('Revoked', { exact: true })).toBeVisible()
    expect(paths.filter((path) => path === `${base}/discussion/ai` || path === `${base}/assistant/plan` || path === '/places')).toEqual([])
  } finally {
    try {
      if (created && !revoked) {
        const cleanup = await page.request.delete(`/api${base}/invitations/${created.id}`, { headers: ownerHeaders })
        expect([204, 404]).toContain(cleanup.status())
      }
    } finally {
      await memberContext.close()
    }
  }
})


test('the owner confirms a required task and publishes with optional reminders against the new backend', async ({ page }) => {
  test.skip(!fixture.planning_trip_id, 'Requires a freshly seeded unpublished plan in the isolated fixture.')
  const planningBase = '/trips/' + encodeURIComponent(fixture.planning_trip_id!)
  await page.goto('/login')
  await page.getByLabel('Email', { exact: true }).fill(fixture.owner.credentials.email)
  await page.getByLabel('Password', { exact: true }).fill(fixture.owner.credentials.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL('/')
  const token = await page.evaluate(() => sessionStorage.getItem('playpair.m1.session.v1'))
  const headers = { Authorization: 'Bearer ' + token }
  const beforeResponse = await page.request.get('/api' + planningBase + '/planning', { headers })
  const before = await beforeResponse.json() as Schema['PlanningState']
  const invalidConfirmation = await page.request.put('/api' + planningBase + '/todos/confirmations', { headers, data: { revision: before.revision, todo_ids: [before.draft!.todos.find((todo) => todo.kind === 'information')!.id] } })
  expect(invalidConfirmation.status()).toBe(422)
  const staleConfirmation = await page.request.put('/api' + planningBase + '/todos/confirmations', { headers, data: { revision: before.revision + 1, todo_ids: [] } })
  expect(staleConfirmation.status()).toBe(409)
  const afterInvalid = await page.request.get('/api' + planningBase + '/planning', { headers })
  expect((await afterInvalid.json() as Schema['PlanningState']).revision).toBe(before.revision)
  await page.goto(planningBase)
  await page.getByRole('button', { name: 'Review the full plan', exact: true }).click()
  const publish = page.getByRole('button', { name: 'Publish initial plan', exact: true })
  const required = page.getByRole('region', { name: 'Before publishing', exact: true })
  const optional = page.getByRole('region', { name: 'Before you go', exact: true })
  await expect(required.getByRole('checkbox', { name: /确认预算/ })).not.toBeChecked()
  await expect(optional.getByRole('checkbox', { name: /可选：带上相机/ })).not.toBeChecked()
  await expect(publish).toBeDisabled()
  const confirmation = await withResponse(page, 'PUT', planningBase + '/todos/confirmations', 200,
    () => required.getByRole('checkbox', { name: /确认预算/ }).click())
  const state = await confirmation.json() as Schema['PlanningState']
  expect(state.confirmed_todos).toEqual(['budget'])
  expect(state.can_publish).toBe(true)
  expect(state.draft!.todos.filter((todo) => !todo.blocks_publish && todo.status === 'pending')).toHaveLength(2)
  expect(confirmation.request().postDataJSON()).toMatchObject({ todo_ids: ['budget'] })
  await page.getByRole('checkbox', { name: /I have reviewed all trip information/ }).check()
  await expect(publish).toBeEnabled()
  const published = await withResponse(page, 'POST', planningBase + '/plan', 200, () => publish.click())
  const version = await published.json() as Schema['PublishedPlan']
  expect(version.confirmed_todos).toEqual(['budget'])
  expect(version.plan.todos.filter((todo) => !todo.blocks_publish)).toHaveLength(2)
  await expect(page.getByRole('dialog', { name: 'Your initial plan is published', exact: true })).toBeVisible()
  const shared = await page.request.get('/api' + planningBase + '/shared-plan', { headers })
  expect(shared.status()).toBe(200)
  expect((await shared.json() as Schema['SharedPlan']).confirmed_todos).toEqual(['budget'])
  await mkdir('output/playwright/todos', { recursive: true })
  await page.screenshot({ path: 'output/playwright/todos/real-published.png', fullPage: true })
})

test('live AI plans a trip across multiple turns, then members negotiate an AI suggestion and restore history', async ({ page, browser, baseURL }) => {
  test.skip(process.env.PLAYPAIR_INTEGRATION_AI !== 'live', 'Explicitly opt in to actual model and search usage. No API response is mocked.')
  test.setTimeout(1_500_000)
  const artifactDir = 'output/playwright/live-ai/' + Date.now()
  await mkdir(artifactDir, { recursive: true })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/login')
  await page.getByLabel('Email', { exact: true }).fill(fixture.owner.credentials.email)
  await page.getByLabel('Password', { exact: true }).fill(fixture.owner.credentials.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL('/')
  const idea = '2027年1月2日杭州西湖两人轻松一日游，预算总计400元，09:00龙翔桥地铁站C口集合，17:00返回龙翔桥。只步行和地铁，不需要住宿，无饮食禁忌，想散步拍照。'
  await page.getByRole('textbox', { name: 'Your trip idea', exact: true }).fill(idea)
  await page.getByRole('button', { name: 'Plan this trip', exact: true }).click()
  const creation = page.getByRole('dialog', { name: 'New chat', exact: true })
  const creating = await withResponse(page, 'POST', '/trips', 201,
    () => creation.getByRole('button', { name: 'New chat', exact: true }).click())
  const trip = await creating.json() as Schema['Trip']
  const tripBase = '/trips/' + encodeURIComponent(trip.id)
  await expect(page).toHaveURL(tripBase)
  const token = await page.evaluate(() => sessionStorage.getItem('playpair.m1.session.v1'))
  const headers = { Authorization: 'Bearer ' + token }
  const turns: Array<{ message: string; state: Schema['PlanningState'] }> = []
  async function discuss(message: string) {
    await page.getByRole('textbox', { name: 'Continue the chat', exact: true }).fill(message)
    const pending = page.waitForResponse((response) => response.request().method() === 'POST'
      && new URL(response.url()).pathname === '/api' + tripBase + '/messages', { timeout: 350_000 })
    await page.getByRole('button', { name: 'Send message', exact: true }).click()
    const response = await pending
    const payload = await response.json()
    await writeFile(`${artifactDir}/turn-${turns.length + 1}.json`, JSON.stringify({ trip_id: trip.id, status: response.status(), payload }, null, 2))
    expect(response.status(), 'Actual AI planning response; see live-ai artifacts on failure').toBe(200)
    const state = payload as Schema['PlanningState']
    turns.push({ message, state })
    console.info('[live-ai] Planning turn', turns.length, 'revision', state.revision, 'problems', state.problems.length)
    expect(state.messages.some((item) => item.role === 'assistant' && item.content.trim().length > 0)).toBe(true)
    await expect(page.getByRole('textbox', { name: 'Continue the chat', exact: true })).toBeEnabled()
    return state
  }
  let state = await discuss('请按主题中的完整信息制定一套可执行的行程，预算为两个人合计400元。午餐每人60元，地铁每人20元，散步拍照免费，预留其他费用。请检索并引用地点相关资料；无法核实的开放时间作为非强制出发前提醒，不要假装已核实。')
  expect(state.draft).not.toBeNull()
  state = await discuss('再调整一下：午餐12:00-13:00，13:00-13:30留作休息，散步和拍照不用赶路。日期、人数、预算、集合和返程信息不变。请输出完整更新后的计划。')
  expect(state.messages.filter((item) => item.role === 'assistant').length).toBeGreaterThanOrEqual(2)
  const blockers = state.draft?.todos.filter((todo) => todo.blocks_publish && todo.status === 'pending' && todo.kind !== 'confirmation') ?? []
  if (state.problems.length || blockers.length) {
    state = await discuss('补充并确认：2027-01-02，仅两名成年人，杭州，09:00龙翔桥地铁站C口集合，17:00同地解散，总预算400元人民币；不住宿，无过敏，无特殊饮食要求，全程步行或地铁。午餐12:00-13:00，休息13:00-13:30。请根据这些真实输入修正计划与预算，解决能解决的待办，保留需要我勾选的确认项；不要将可选细节设成强制项。当前待办与校验：' + JSON.stringify({ todos: state.draft?.todos, problems: state.problems }))
  }
  if (state.problems.includes('required destination is missing')) {
    state = await discuss('目的地名称请统一只写“杭州西湖”，不要在目的地名称中加括号或路线；断桥、白堤等路线细节放在活动里。必须到访的目的地也统一叫“杭州西湖”。保留其他安排和待办，并检查修订后的计划是否符合所有硬性约束。')
  }
  await page.getByRole('button', { name: 'Review the full plan', exact: true }).click()
  await page.screenshot({ path: `${artifactDir}/owner-plan-before-confirmation.png`, fullPage: true })
  expect(state.problems, 'AI draft must pass real backend structural validation').toEqual([])
  expect(state.draft!.todos.filter((todo) => todo.blocks_publish && todo.status === 'pending' && todo.kind !== 'confirmation'), 'Unresolved mandatory information/conflicts require a real correction, not a frontend bypass').toEqual([])
  for (const todo of state.draft!.todos.filter((todo) => todo.kind === 'confirmation' && todo.status !== 'cancelled')) {
    const checkbox = page.locator('label.todo-confirmation').filter({ hasText: todo.title }).getByRole('checkbox')
    if (!(await checkbox.isChecked())) {
      const response = await withResponse(page, 'PUT', tripBase + '/todos/confirmations', 200, () => checkbox.click())
      state = await response.json() as Schema['PlanningState']
    }
  }
  expect(state.can_publish).toBe(true)
  await page.getByRole('checkbox', { name: /I have reviewed all trip information/ }).check()
  const published = await withResponse(page, 'POST', tripBase + '/plan', 200,
    () => page.getByRole('button', { name: 'Publish initial plan', exact: true }).click())
  const version = await published.json() as Schema['PublishedPlan']
  expect(version.plan.title).toBeTruthy()
  await expect(page.getByRole('dialog', { name: 'Your initial plan is published', exact: true })).toBeVisible()
  await page.screenshot({ path: `${artifactDir}/published.png`, fullPage: true })
  await page.goto(tripBase)
  await page.getByRole('button', { name: 'View published plan', exact: true }).click()
  await page.getByRole('region', { name: 'Plan', exact: true }).getByRole('button', { name: 'Invite friends', exact: true }).click()
  const inviteDialog = page.getByRole('dialog', { name: 'Invite friends to join', exact: true })
  const invited = await withResponse(page, 'POST', tripBase + '/invitations', 201,
    () => inviteDialog.getByRole('button', { name: 'Create trip invite', exact: true }).click())
  const invitation = await invited.json() as Schema['CreatedInvitation']
  const inviteCode = await inviteDialog.getByRole('textbox', { name: 'Invite code', exact: true }).inputValue()
  const memberContext = await browser.newContext({ baseURL })
  const memberPage = await memberContext.newPage()
  memberPage.on('pageerror', (error) => errors.push(error.message))
  await memberPage.route('https://fonts.googleapis.com/**', (route) => route.fulfill({ contentType: 'text/css', body: '' }))
  await memberPage.route('https://fonts.gstatic.com/**', (route) => route.abort())
  try {
    await memberPage.goto('/login')
    await memberPage.getByLabel('Email', { exact: true }).fill(fixture.member.credentials.email)
    await memberPage.getByLabel('Password', { exact: true }).fill(fixture.member.credentials.password)
    await memberPage.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(memberPage).toHaveURL('/')
    await memberPage.getByRole('textbox', { name: 'Join with a trip invite', exact: true }).fill(inviteCode)
    await memberPage.getByRole('button', { name: 'View invite', exact: true }).click()
    await expect(memberPage.getByRole('heading', { level: 1, name: version.plan.title, exact: true })).toBeVisible()
    const accepted = await withResponse(memberPage, 'POST', '/invitations/' + inviteCode + '/accept', 200,
      () => memberPage.getByRole('button', { name: 'Agree and join', exact: true }).click())
    expect((await accepted.json() as Schema['AcceptInvitationResponse']).trip_id).toBe(trip.id)
    const memberToken = await memberPage.evaluate(() => sessionStorage.getItem('playpair.m1.session.v1'))
    expect((await memberPage.request.get('/api' + tripBase + '/planning', { headers: { Authorization: 'Bearer ' + memberToken } })).status()).toBe(404)
    await expect(memberPage.locator('.member-trip-view')).toBeVisible()
    const joined = memberPage.getByRole('dialog', { name: 'You’re part of the trip', exact: true })
    await expect(joined).toBeVisible()
    await joined.getByRole('button', { name: 'Keep browsing', exact: true }).click()
    await memberPage.getByRole('button', { name: 'Negotiation workspace', exact: true }).click()
    const workspace = memberPage.getByRole('region', { name: 'Shared negotiation', exact: true })
    await workspace.getByRole('textbox', { name: 'Message to members', exact: true }).fill('我想去西湖、断桥、白堤散步，并把下午休息安排加长15分钟，其他安排不变，预算保持400元以内。')
    await withResponse(memberPage, 'POST', tripBase + '/discussion/messages', 201,
      () => workspace.getByRole('button', { name: 'Send to members', exact: true }).click())
    for (const [task, prompt] of [
      ['summary', '请总结当前出行安排和刚才成员的建议，简短回复，不修改计划。'],
      ['answer', '午餐安排几点开始、预计休息多久？只根据现有计划回答。'],
      ['recommend', '在400元预算内，推荐一个让散步更轻松的小调整，先作为讨论意见。'],
      ['extract_places', '从已有成员消息和行程中提取提到的真实地点，保留来源，不自动改动计划。'],
    ] as const) {
      await workspace.getByRole('combobox', { name: 'AI task', exact: true }).selectOption(task)
      await workspace.getByRole('textbox', { name: 'Question for AI', exact: true }).fill(prompt)
      const aiPending = memberPage.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api' + tripBase + '/discussion/ai', { timeout: 350_000 })
      await workspace.getByRole('button', { name: 'Ask AI', exact: true }).click()
      const aiResponse = await aiPending
      const call = await aiResponse.json() as Schema['AICall']
      console.info('[live-ai] Group task', task, 'HTTP', aiResponse.status(), 'state', call.status ?? 'error')
      await writeFile(artifactDir + '/group-ai-' + task + '.json', JSON.stringify({ status: aiResponse.status(), call }, null, 2))
      expect.soft(aiResponse.status(), 'Actual group AI task: ' + task).toBe(200)
      if (aiResponse.status() !== 200) continue
      expect(call.status).toBe('succeeded')
      expect(call.reply_message_id).toBeTruthy()
    }
    await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
    await workspace.getByRole('textbox', { name: 'Plan change request', exact: true }).fill('请在现有计划基础上把标题改成“西湖慢游·一起出发”，第一项活动说明末尾增加“集合后互相介绍”，其他活动、时间、地点、费用和待办全部保持原样，保留已有确认状态。')
    const proposalPending = memberPage.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api' + tripBase + '/assistant/plan', { timeout: 350_000 })
    await workspace.getByRole('button', { name: 'Ask AI for a plan suggestion', exact: true }).click()
    const proposalResponse = await proposalPending
    const proposalPayload = await proposalResponse.json()
    await writeFile(`${artifactDir}/ai-proposal.json`, JSON.stringify({ status: proposalResponse.status(), payload: proposalPayload }, null, 2))
    expect(proposalResponse.status()).toBe(200)
    const proposal = proposalPayload as Schema['PlanProposal']
    expect(proposal.status).toBe('awaiting_confirmation')
    expect(proposal.source).toBe('ai')
    expect(proposal.plan.activities[0].description).toContain('互相介绍')
    expect(proposal.problems).toEqual([])
    const currentResponse = await page.request.get('/api' + tripBase + '/shared-plan', { headers })
    const initial = await currentResponse.json() as Schema['SharedPlan']
    expect(initial.plan.title).toBe(version.plan.title)
    const { applied } = await applyAIProposalAndRestore(memberPage, workspace, tripBase, proposal, initial, artifactDir)
    await writeFile(artifactDir + '/summary.json', JSON.stringify({ trip_id: trip.id, planning_turns: turns.length, published: true, joined: true, discussion_ai_tasks: ['summary', 'answer', 'recommend', 'extract_places'], proposal_id: proposal.id, initial_revision: initial.revision, applied_revision: applied.revision, restored: true, page_errors: errors }, null, 2))
    expect(errors).toEqual([])
  } finally {
    await page.request.delete('/api' + tripBase + '/invitations/' + invitation.id, { headers })
    await memberContext.close()
  }
})

test('live AI recovers from a previously saved input without duplicating the original message', async ({ page }) => {
  const recoveryTrip = process.env.PLAYPAIR_INTEGRATION_AI_RECOVERY_TRIP
  test.skip(process.env.PLAYPAIR_INTEGRATION_AI !== 'live' || !recoveryTrip, 'Requires an actual failed planning trip from this isolated live run.')
  test.setTimeout(420_000)
  await page.goto('/login')
  await page.getByLabel('Email', { exact: true }).fill(fixture.owner.credentials.email)
  await page.getByLabel('Password', { exact: true }).fill(fixture.owner.credentials.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL('/')
  const recoveryBase = '/trips/' + encodeURIComponent(recoveryTrip!)
  const token = await page.evaluate(() => sessionStorage.getItem('playpair.m1.session.v1'))
  const headers = { Authorization: 'Bearer ' + token }
  const beforeResponse = await page.request.get('/api' + recoveryBase + '/planning', { headers })
  const before = await beforeResponse.json() as Schema['PlanningState']
  expect(before.draft).not.toBeNull()
  expect(before.messages.at(-1)?.role).toBe('user')
  const original = before.messages.at(-1)!.content
  const requests: string[] = []
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().endsWith(recoveryBase + '/messages')) requests.push(request.postData() ?? '') })
  await page.goto(recoveryBase)
  const composer = page.getByRole('textbox', { name: 'Continue the chat', exact: true })
  await expect(composer).toBeEnabled()
  await expect(composer).toBeEmpty()
  await expect(page.getByRole('button', { name: 'Review the full plan', exact: true })).toBeVisible()
  expect(requests).toEqual([])
  await composer.fill('上一条补充信息已经保存，请基于当前已有的完整行程草稿继续整理，并回复更新后的完整计划；不要清空已有草稿。目的地统一叫“杭州西湖”，路线细节放在活动中，保留日期、人数、预算与其他约束。')
  const pending = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api' + recoveryBase + '/messages', { timeout: 350_000 })
  await page.getByRole('button', { name: 'Send message', exact: true }).click()
  const response = await pending
  expect(response.status()).toBe(200)
  const after = await response.json() as Schema['PlanningState']
  expect(after.draft).not.toBeNull()
  expect(after.messages.at(-1)?.role).toBe('assistant')
  expect(after.messages.filter((message) => message.role === 'user' && message.content === original)).toHaveLength(before.messages.filter((message) => message.role === 'user' && message.content === original).length)
  expect(requests).toHaveLength(1)
  await mkdir('output/playwright/live-ai', { recursive: true })
  await writeFile('output/playwright/live-ai/recovered-input.json', JSON.stringify({ trip_id: recoveryTrip, before_revision: before.revision, after_revision: after.revision, status: response.status(), original_message_duplicated: false, remaining_problems: after.problems }, null, 2))
  await page.screenshot({ path: 'output/playwright/live-ai/recovered-input.png', fullPage: true })
})

test('live AI plan suggestions can be reviewed, shared, applied and restored after an explicit retry if needed', async ({ page }) => {
  test.skip(process.env.PLAYPAIR_INTEGRATION_AI !== 'live', 'Explicitly opt in to actual model usage.')
  test.setTimeout(900_000)
  const targetId = process.env.PLAYPAIR_INTEGRATION_AI_PROPOSAL_TRIP ?? fixture.trip_id
  const targetBase = '/trips/' + encodeURIComponent(targetId)
  const artifactDir = 'output/playwright/live-ai/proposal-' + Date.now()
  await mkdir(artifactDir, { recursive: true })
  await loginMember(page)
  if (targetId !== fixture.trip_id) {
    await page.goto(targetBase)
    await page.getByRole('button', { name: 'Negotiation workspace', exact: true }).click()
  }
  const workspace = page.getByRole('region', { name: 'Shared negotiation', exact: true })
  const memberToken = await page.evaluate(() => sessionStorage.getItem('playpair.m1.session.v1'))
  const headers = { Authorization: 'Bearer ' + memberToken }
  const initialResponse = await page.request.get('/api' + targetBase + '/shared-plan', { headers })
  const initial = await initialResponse.json() as Schema['SharedPlan']
  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  const input = workspace.getByRole('textbox', { name: 'Plan change request', exact: true })
  const title = '西湖慢游·一起出发 ' + Date.now()
  const calls: number[] = []
  let proposal: Schema['PlanProposal'] | undefined
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const instruction = (attempt ? '请重新生成完整计划建议。' : '') + '只把计划标题改为“' + title + '”，其他字段原样保留，不添加新的活动或资料，完整返回已有行程。'
    await input.fill(instruction)
    const pending = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api' + targetBase + '/assistant/plan', { timeout: 350_000 })
    await workspace.getByRole('button', { name: 'Ask AI for a plan suggestion', exact: true }).click()
    const response = await pending
    const payload = await response.json()
    calls.push(response.status())
    await writeFile(artifactDir + '/attempt-' + (attempt + 1) + '.json', JSON.stringify({ status: response.status(), payload }, null, 2))
    if (response.status() === 200) { proposal = payload as Schema['PlanProposal']; break }
    expect(response.status()).toBe(503)
    await expect(workspace.getByRole('alert')).toBeVisible()
    await expect(input).toHaveValue(instruction)
    // A second attempt is an explicit user click after inspecting the recorded failure.
    await expect(workspace.getByRole('button', { name: 'Ask AI for a plan suggestion', exact: true })).toBeEnabled()
  }
  expect(proposal, 'Actual provider did not return a usable suggestion; recorded failures must not be treated as success').toBeDefined()
  expect(proposal!.source).toBe('ai')
  expect(proposal!.status).toBe('awaiting_confirmation')
  expect(proposal!.problems).toEqual([])
  const unchanged = await page.request.get('/api' + targetBase + '/shared-plan', { headers })
  expect((await unchanged.json() as Schema['SharedPlan']).revision).toBe(initial.revision)
  const { applied, restored } = await applyAIProposalAndRestore(page, workspace, targetBase, proposal!, initial, artifactDir)
  await writeFile(artifactDir + '/summary.json', JSON.stringify({ trip_id: targetId, call_statuses: calls, private_suggestion_id: proposal!.id, initial_revision: initial.revision, applied_revision: applied.revision, restored_revision: restored.revision, restored_plan_matches: true }, null, 2))
})

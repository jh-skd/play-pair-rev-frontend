import { readFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import type { components } from '../../src/api/openapi'

type Schema = components['schemas']
type Credentials = { email: string; password: string }
type IntegrationFixture = {
  test_only: true
  synthetic_plan_seeded: true
  base_url: string
  database: string
  trip_id: string
  owner: { id: string; credentials: Credentials }
  member: { id: string; credentials: Credentials }
}

function readFixture(): IntegrationFixture {
  const fixturePath = process.env.PLAYPAIR_INTEGRATION_FIXTURE
  if (!fixturePath) throw new Error('PLAYPAIR_INTEGRATION_FIXTURE is required for real local backend tests.')
  const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as IntegrationFixture
  if (fixture.test_only !== true || fixture.synthetic_plan_seeded !== true
    || fixture.base_url !== 'http://127.0.0.1:18080' || fixture.database !== 'playpair_m3_test'
    || !fixture.trip_id || !fixture.owner?.credentials?.email || !fixture.owner.credentials.password
    || !fixture.member?.credentials?.email || !fixture.member.credentials.password) {
    throw new Error('The fixture must identify the explicitly isolated playpair_m3_test database and its disposable owner/member accounts. Production fixtures are not accepted.')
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
  expect(paths.filter((path) => [`${base}/planning`, `${base}/messages`, `${base}/assumptions`, `${base}/plan`].includes(path))).toEqual([])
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

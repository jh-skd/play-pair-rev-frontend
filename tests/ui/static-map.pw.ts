import { mkdir, readFile } from 'node:fs/promises'
import { deflateSync } from 'node:zlib'
import type { Locator, Page, Route } from '@playwright/test'
import type { components } from '../../src/api/openapi'
import { test as base, expect, type MockApi, publishTrip, settleBrowser, testUser, tripA, tripB } from './mock-api'

type Schema = components['schemas']
type Place = Schema['Place']
type MapBody = Schema['StaticMapRequest']
type ObjectUrls = { created: string[]; revoked: string[] }
declare global { interface Window { mapObjectUrls: ObjectUrls } }

// Synthetic pixels explicitly say MOCK; screenshots verify UI, never a live map provider.
function mockMapPng() {
  const width = 800, height = 480
  const pixels = Buffer.alloc(height * (1 + width * 3))
  const letters: Record<string, string[]> = {
    M: ['10001', '11011', '10101', '10001', '10001', '10001', '10001'],
    O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
    C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
    K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  }
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const edge = x < 12 || y < 12 || x >= width - 12 || y >= height - 12
    const grid = x % 80 < 2 || y % 80 < 2
    const letter = Math.floor((x - 160) / 120)
    const column = Math.floor(((x - 160) % 120) / 20)
    const row = Math.floor((y - 170) / 20)
    const ink = x >= 160 && letter < 4 && column < 5 && row >= 0 && row < 7 && letters['MOCK'[letter]]?.[row]?.[column] === '1'
    const rgb = ink ? [28, 48, 67] : edge ? [236, 123, 59] : grid ? [174, 202, 208] : [227, 238, 240]
    const offset = y * (1 + width * 3) + 1 + x * 3
    pixels.set(rgb, offset)
  }
  const chunk = (type: string, data: Buffer) => {
    const payload = Buffer.concat([Buffer.from(type), data])
    let crc = 0xffffffff
    for (const byte of payload) {
      crc ^= byte
      for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
    }
    const length = Buffer.alloc(4), checksum = Buffer.alloc(4)
    length.writeUInt32BE(data.length); checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0)
    return Buffer.concat([length, payload, checksum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('tEXt', Buffer.from('Description\0MOCK MAP UI FIXTURE — NOT A REAL BASEMAP')), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))])
}

const MOCK_PNG = mockMapPng()
const places: Place[] = [
  { id: 'mock-west-lake', name: 'MOCK West Lake', address: 'MOCK lakeside, Hangzhou', coordinate: { longitude: 120.142, latitude: 30.248 }, source: 'amap' },
  { id: 'mock-temple', name: 'MOCK Temple', address: 'MOCK temple road, Hangzhou', coordinate: { longitude: 120.102, latitude: 30.241 }, source: 'amap' },
]
const png = async (route: Route) => { await route.fulfill({ contentType: 'image/png', body: MOCK_PNG, headers: { 'Cache-Control': 'no-store' } }) }

class MapMock {
  places = structuredClone(places)
  searches: Array<{ query: string | null; city: string | null; authorization: string | undefined }> = []
  requests: Array<{ body: MapBody; authorization: string | undefined; accept: string | undefined }> = []
  mapResponse: (route: Route) => Promise<void> = png
  searchResponse = async (route: Route) => { await route.fulfill({ json: { places: this.places } }) }

  constructor(mockApi: MockApi) {
    mockApi.on('GET', '/places', async (route) => {
      const request = route.request(), url = new URL(request.url())
      this.searches.push({ query: url.searchParams.get('query'), city: url.searchParams.get('city'), authorization: request.headers().authorization })
      await this.searchResponse(route)
    })
    mockApi.on('POST', '/maps/static', async (route) => {
      const request = route.request()
      this.requests.push({ body: request.postDataJSON() as MapBody, authorization: request.headers().authorization, accept: request.headers().accept })
      await this.mapResponse(route)
    })
  }

  hold(kind: 'map' | 'search') {
    let receive!: (route: Route) => void
    const requested = new Promise<Route>((resolve) => { receive = resolve })
    const previous = kind === 'map' ? this.mapResponse : this.searchResponse
    const handler = async (route: Route) => {
      if (kind === 'map') this.mapResponse = previous
      else this.searchResponse = previous
      receive(route)
    }
    if (kind === 'map') this.mapResponse = handler
    else this.searchResponse = handler
    return requested
  }
}

const test = base.extend<{ maps: MapMock }>({
  maps: [async ({ mockApi, context }, use) => {
    const maps = new MapMock(mockApi)
    await context.addInitScript(() => {
      const ledger: ObjectUrls = { created: [], revoked: [] }
      window.mapObjectUrls = ledger
      const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL)
      URL.createObjectURL = (blob) => { const url = create(blob); ledger.created.push(url); return url }
      URL.revokeObjectURL = (url) => { ledger.revoked.push(url); revoke(url) }
    })
    await use(maps)
    const writes = mockApi.calls.filter((call) => call.method !== 'GET' && !['/maps/static', '/routes/walking', '/sessions', '/sessions/current'].includes(call.path))
    expect(writes, 'Map actions must never write plans, send messages, create candidates, or call AI').toEqual([])
  }, { auto: true }],
})

async function openMap(page: Page, locale: 'en' | 'zh-CN' = 'en') {
  await page.goto('/trips/' + tripA.id)
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible()
  await page.getByRole('combobox', { name: '语言', exact: true }).selectOption(locale)
  return page.getByRole('region', { name: locale === 'en' ? 'Trip map' : '出行地图', exact: true })
}

async function search(map: Locator, city = 'Hangzhou', query = 'West Lake') {
  await map.getByRole('textbox', { name: 'City', exact: true }).fill(city)
  await map.getByRole('textbox', { name: 'Place or keyword', exact: true }).fill(query)
  await map.getByRole('button', { name: 'Search places', exact: true }).click()
}

async function showFirst(map: Locator) {
  await search(map)
  await map.getByRole('button', { name: 'Show on map: ' + places[0].name, exact: true }).click()
  const image = map.getByRole('img', { name: 'Map of selected places', exact: true })
  await expect.poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBe(800)
  return image
}

test('production image policy permits map previews and replacement images', async ({ page, maps }) => {
  const headers = await readFile(new URL('../../deploy/web/security-headers.conf', import.meta.url), 'utf8')
  const policy = /add_header Content-Security-Policy "([^"]+)" always;/.exec(headers)?.[1]
  const imagePolicy = policy?.split(';').find((directive) => directive.trim().startsWith('img-src '))?.trim()
  expect(imagePolicy, 'Load the actual Web deployment image policy').toBeTruthy()
  const blockedImages: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('img-src')) blockedImages.push(message.text())
  })
  await page.route((url) => url.pathname === '/trips/' + tripA.id, async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': imagePolicy! } })
  })
  const map = await openMap(page)
  const image = await showFirst(map)
  await expect(image).toHaveAttribute('src', /^blob:/)
  const previousImage = await image.getAttribute('src')
  await map.getByRole('button', { name: 'Zoom out', exact: true }).click()
  await expect(image).not.toHaveAttribute('src', previousImage!)
  await expect.poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBe(800)
  expect(maps.requests).toHaveLength(2)
  expect(blockedImages).toEqual([])
})

test('map waits for an explicit result selection and uses the searched coordinates with Bearer authentication', async ({ page, maps }) => {
  const map = await openMap(page)
  await settleBrowser(page)
  expect(maps.searches).toHaveLength(0)
  expect(maps.requests).toHaveLength(0)
  await expect(map.getByRole('button', { name: 'Search places', exact: true })).toBeDisabled()
  await expect(map.getByRole('textbox', { name: 'City', exact: true })).toHaveAttribute('maxlength', '40')
  await expect(map.getByRole('textbox', { name: 'Place or keyword', exact: true })).toHaveAttribute('maxlength', '80')
  await search(map, '  Hangzhou  ', '  West Lake  ')
  await expect(map.getByRole('button', { name: 'Show on map: ' + places[0].name, exact: true })).toBeVisible()
  expect(maps.searches).toEqual([{ city: 'Hangzhou', query: 'West Lake', authorization: 'Bearer mock-ui-session-only' }])
  expect(maps.requests).toHaveLength(0)
  await map.getByRole('button', { name: 'Show on map: ' + places[0].name, exact: true }).click()
  await expect.poll(() => maps.requests.length).toBe(1)
  expect(maps.requests[0]).toMatchObject({ authorization: 'Bearer mock-ui-session-only', accept: 'image/png', body: { center: places[0].coordinate, width: 800, height: 480, markers: [{ coordinate: places[0].coordinate, label: '1' }] } })
  expect(maps.requests[0].body.zoom).toBeGreaterThanOrEqual(1)
  expect(maps.requests[0].body.zoom).toBeLessThanOrEqual(17)
  await expect.poll(() => map.getByRole('img', { name: 'Map of selected places', exact: true }).evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBe(800)
})

test('zoom, directional pan, recenter and marker removal affect only the requested map viewport', async ({ page, maps }) => {
  const map = await openMap(page)
  const image = await showFirst(map)
  const initial = maps.requests[0].body
  const control = async (name: string) => {
    const before = maps.requests.length
    await map.getByRole('button', { name, exact: true }).click()
    await expect.poll(() => maps.requests.length).toBe(before + 1)
    await expect(map.getByRole('button', { name, exact: true })).toBeEnabled()
    return maps.requests.at(-1)!.body
  }
  expect((await control('Zoom in')).zoom).toBe(initial.zoom + 1)
  expect((await control('Zoom out')).zoom).toBe(initial.zoom)
  const north = await control('Move north')
  expect(north.center.latitude).toBeGreaterThan(initial.center.latitude)
  expect(north.center.longitude).toBe(initial.center.longitude)
  const south = await control('Move south')
  expect(south.center.latitude).toBeCloseTo(initial.center.latitude, 8)
  const east = await control('Move east')
  expect(east.center.longitude).toBeGreaterThan(initial.center.longitude)
  const west = await control('Move west')
  expect(west.center.longitude).toBeCloseTo(initial.center.longitude, 8)
  const centered = await control('Recenter map')
  expect(centered.center).toEqual(initial.center)
  for (const request of maps.requests) expect(request.body.markers).toEqual(initial.markers)
  const oldSource = await image.getAttribute('src')
  await map.getByRole('button', { name: 'Remove place: ' + places[0].name, exact: true }).click()
  await expect(image).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.mapObjectUrls.revoked)).toContain(oldSource)
})

test('dragging the static map pans on release and keeps button controls available', async ({ page, maps }) => {
  const map = await openMap(page)
  const image = await showFirst(map)
  const initial = maps.requests[0].body
  const box = await image.boundingBox()
  expect(box).not.toBeNull()
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await page.mouse.down()
  await page.mouse.up()
  await settleBrowser(page)
  expect(maps.requests).toHaveLength(1)

  const before = maps.requests.length
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await page.mouse.down()
  await page.mouse.move(box!.x + box!.width / 2 + 96, box!.y + box!.height / 2 + 48, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => maps.requests.length).toBe(before + 1)
  const dragged = maps.requests.at(-1)!.body
  expect(dragged.center.longitude).toBeLessThan(initial.center.longitude)
  expect(dragged.center.latitude).toBeGreaterThan(initial.center.latitude)
  expect(dragged.markers).toEqual(initial.markers)
  await expect(map.getByRole('button', { name: 'Move north', exact: true })).toBeEnabled()
  await expect(map.getByText('Drag to pan and release to update. Direction buttons are also available. Map by AMap.', { exact: true })).toBeVisible()
})

for (const status of [429, 503]) {
  test('a map ' + status + ' failure keeps the previous image and retries only on explicit request', async ({ page, maps }) => {
    const map = await openMap(page)
    const image = await showFirst(map)
    const oldSource = await image.getAttribute('src')
    maps.mapResponse = async (route) => { await route.fulfill({ status, json: { error: status === 429 ? 'rate_limited' : 'dependency_unavailable' } }) }
    await map.getByRole('button', { name: 'Zoom in', exact: true }).click()
    await expect(map.getByRole('alert')).toBeVisible()
    await expect(image).toHaveAttribute('src', oldSource!)
    await expect(map.getByRole('status').filter({ hasText: 'The last successful map is kept and may differ from your current selection.' })).toBeVisible()
    await settleBrowser(page)
    expect(maps.requests).toHaveLength(2)
    maps.mapResponse = png
    await map.getByRole('button', { name: 'Retry map', exact: true }).click()
    await expect.poll(() => maps.requests.length).toBe(3)
    await expect(map.getByRole('alert')).toHaveCount(0)
    await expect(image).not.toHaveAttribute('src', oldSource!)
    expect(maps.requests[2].body).toEqual(maps.requests[1].body)
    await expect.poll(() => page.evaluate(() => window.mapObjectUrls.revoked)).toContain(oldSource)
  })
}

test('map cancels a pending image request and preserves the last complete image', async ({ page, maps }) => {
  const map = await openMap(page)
  const image = await showFirst(map)
  const oldSource = await image.getAttribute('src')
  const pending = maps.hold('map')
  await map.getByRole('button', { name: 'Zoom in', exact: true }).click()
  const route = await pending
  const cancelled = page.waitForEvent('requestfailed', { predicate: (request) => request === route.request() })
  await map.getByRole('button', { name: 'Cancel map', exact: true }).click()
  await cancelled
  await png(route)
  await settleBrowser(page)
  await expect(image).toHaveAttribute('src', oldSource!)
  await expect(map.getByRole('status').filter({ hasText: 'The last successful map is kept and may differ from your current selection.' })).toBeVisible()
  await expect(map.getByRole('button', { name: 'Cancel map', exact: true })).toHaveCount(0)
  await expect(map.getByRole('alert')).toHaveCount(0)
  expect(maps.requests).toHaveLength(2)
})

test('a PNG that cannot decode never replaces the last complete map and its object URL is released', async ({ page, maps }) => {
  const map = await openMap(page)
  const image = await showFirst(map)
  const oldSource = await image.getAttribute('src')
  maps.mapResponse = async (route) => { await route.fulfill({ contentType: 'image/png', body: MOCK_PNG.subarray(0, 16) }) }
  await map.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await expect(map.getByRole('alert')).toBeVisible()
  await expect(image).toHaveAttribute('src', oldSource!)
  await expect(map.getByRole('status').filter({ hasText: 'The last successful map is kept and may differ from your current selection.' })).toBeVisible()
  const ledger = await page.evaluate(() => window.mapObjectUrls)
  expect(ledger.created).toHaveLength(2)
  expect(ledger.revoked).toContain(ledger.created[1])
  expect(ledger.revoked).not.toContain(oldSource)
  maps.mapResponse = png
  await map.getByRole('button', { name: 'Retry map', exact: true }).click()
  await expect(image).not.toHaveAttribute('src', oldSource!)
  await expect(map.getByRole('alert')).toHaveCount(0)
})

test('search errors are visible and searching again does not automatically select or render a place', async ({ page, maps }) => {
  maps.searchResponse = async (route) => { await route.fulfill({ status: 503, json: { error: 'dependency_unavailable' } }) }
  const map = await openMap(page)
  await search(map)
  await expect(map.getByRole('alert')).toBeVisible()
  expect(maps.requests).toHaveLength(0)
  maps.searchResponse = async (route) => { await route.fulfill({ json: { places: [] } }) }
  await map.getByRole('button', { name: 'Search places', exact: true }).click()
  await expect(map.getByRole('alert')).toHaveCount(0)
  await expect(map.getByRole('button', { name: /^Show on map:/ })).toHaveCount(0)
  expect(maps.searches).toHaveLength(2)
  expect(maps.requests).toHaveLength(0)
})

for (const status of [400, 422]) {
  test('search validation ' + status + ' explains supported cities and input limits', async ({ page, maps }) => {
    maps.searchResponse = async (route) => { await route.fulfill({ status, json: { error: status === 400 ? 'invalid_json' : 'invalid_input' } }) }
    const map = await openMap(page)
    await search(map, 'Unsupported city', 'A valid length keyword')
    await expect(map.getByRole('alert')).toHaveText('Check your city and keyword. Map search supports mainland Chinese cities only; city names allow up to 40 characters and keywords up to 80.')
    await expect(map.getByRole('textbox', { name: 'City', exact: true })).toHaveValue('Unsupported city')
    await expect(map.getByRole('textbox', { name: 'Place or keyword', exact: true })).toHaveValue('A valid length keyword')
    expect(maps.requests).toHaveLength(0)
  })
}

test('ten explicit selections are bounded and removing a place frees one slot without changing the plan', async ({ page, maps }) => {
  maps.places = Array.from({ length: 11 }, (_, index) => ({ ...places[0], id: 'mock-' + index, name: 'MOCK location ' + index, coordinate: { longitude: 120.1 + index / 1000, latitude: 30.2 + index / 1000 } }))
  const map = await openMap(page)
  await search(map)
  for (const place of maps.places.slice(0, 10)) {
    const before = maps.requests.length
    await map.getByRole('button', { name: 'Show on map: ' + place.name, exact: true }).click()
    await expect.poll(() => maps.requests.length).toBe(before + 1)
    await expect(map.getByRole('button', { name: 'Zoom in', exact: true })).toBeEnabled()
  }
  const selected = map.getByRole('list', { name: 'Selected places', exact: true })
  await expect(selected.getByRole('listitem')).toHaveCount(10)
  expect(maps.requests.at(-1)!.body.markers).toHaveLength(10)
  expect(maps.requests.at(-1)!.body.markers?.map((marker) => marker.label)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', 'A'])
  const eleventh = map.getByRole('button', { name: 'Show on map: ' + maps.places[10].name, exact: true })
  await expect(eleventh).toBeDisabled()
  await map.getByRole('button', { name: 'Remove place: ' + maps.places[0].name, exact: true }).click()
  await expect(selected.getByRole('listitem')).toHaveCount(9)
  await expect(eleventh).toBeEnabled()
  await eleventh.click()
  await expect(selected.getByRole('listitem')).toHaveCount(10)
  await expect.poll(() => maps.requests.at(-1)!.body.markers?.length).toBe(10)
  expect(maps.requests.at(-1)!.body.markers?.some((marker) => marker.coordinate.longitude === maps.places[0].coordinate.longitude)).toBe(false)
})

async function ignoreMapAbort(page: Page) {
  // Model a transport delivering an already accepted response after cancellation.
  await page.addInitScript(() => {
    const native = window.fetch.bind(window)
    window.fetch = (input, init) => /\/api\/(maps\/static|places)(?:\?|$)/.test(String(input))
      ? native(input, { ...init, signal: undefined }) : native(input, init)
  })
}

test('cancelled search ignores a late result and allows another explicit search', async ({ page, maps }) => {
  await ignoreMapAbort(page)
  const map = await openMap(page)
  const pending = maps.hold('search')
  await search(map)
  const route = await pending
  await map.getByRole('button', { name: 'Cancel search', exact: true }).click()
  await expect(map.getByRole('button', { name: 'Search places', exact: true })).toBeEnabled()
  const response = page.waitForResponse((item) => item.request() === route.request())
  await route.fulfill({ json: { places } })
  await response
  await settleBrowser(page)
  await expect(map.getByRole('button', { name: /^Show on map:/ })).toHaveCount(0)
  await map.getByRole('button', { name: 'Search places', exact: true }).click()
  await expect(map.getByRole('button', { name: 'Show on map: ' + places[0].name, exact: true })).toBeVisible()
  expect(maps.searches).toHaveLength(2)
  expect(maps.requests).toHaveLength(0)
})

for (const status of [200, 401]) {
  test('a late map response ' + status + ' cannot leak from trip A into trip B', async ({ page, maps }) => {
    await ignoreMapAbort(page)
    const map = await openMap(page)
    const image = await showFirst(map)
    const oldSource = await image.getAttribute('src')
    const pending = maps.hold('map')
    await map.getByRole('button', { name: 'Zoom in', exact: true }).click()
    const route = await pending
    await page.getByRole('navigation', { name: 'My chats', exact: true }).getByRole('link').filter({ hasText: tripB.idea }).click()
    await expect(page.getByRole('heading', { level: 1, name: tripB.idea })).toBeVisible()
    const response = page.waitForResponse((item) => item.request() === route.request())
    if (status === 200) await png(route)
    else await route.fulfill({ status, json: { error: 'unauthenticated' } })
    // The cancelled consumer may deliberately leave the PNG body unread.
    await response
    await settleBrowser(page)
    const nextMap = page.getByRole('region', { name: 'Trip map', exact: true })
    await expect(nextMap.getByRole('img')).toHaveCount(0)
    await expect(nextMap.getByRole('button', { name: /^Remove place:/ })).toHaveCount(0)
    await expect(nextMap.getByRole('alert')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible()
    expect(await page.evaluate(() => sessionStorage.getItem('playpair.m1.session.v1'))).toBe('mock-ui-session-only')
    await expect.poll(() => page.evaluate(() => window.mapObjectUrls.revoked)).toContain(oldSource)
    expect(await page.evaluate(() => window.mapObjectUrls.created)).toHaveLength(1)
  })
}

test('a late search result cannot populate the next trip', async ({ page, maps }) => {
  await ignoreMapAbort(page)
  const map = await openMap(page)
  const pending = maps.hold('search')
  await search(map)
  const route = await pending
  await page.getByRole('navigation', { name: 'My chats', exact: true }).getByRole('link').filter({ hasText: tripB.idea }).click()
  await expect(page.getByRole('heading', { level: 1, name: tripB.idea })).toBeVisible()
  const response = page.waitForResponse((item) => item.request() === route.request())
  await route.fulfill({ json: { places } })
  await (await response).finished()
  await settleBrowser(page)
  await expect(page.getByRole('region', { name: 'Trip map', exact: true }).getByRole('button', { name: /^Show on map:/ })).toHaveCount(0)
  expect(maps.requests).toHaveLength(0)
})

test('a late unauthorized map from account A cannot sign out account B or restore A selections', async ({ page, maps, mockApi }) => {
  await ignoreMapAbort(page)
  publishTrip(mockApi, tripA)
  const userB = { ...testUser, id: 'map-user-b', email: 'map-b@example.test' }
  mockApi.on('DELETE', '/sessions/current', async (route) => { await route.fulfill({ status: 204 }) })
  mockApi.on('POST', '/sessions', async (route) => { await route.fulfill({ json: { token: 'map-account-b-token', expires_at: '2099-01-01T00:00:00Z', user: userB } }) })
  const map = await openMap(page)
  await search(map)
  const pending = maps.hold('map')
  await map.getByRole('button', { name: 'Show on map: ' + places[0].name, exact: true }).click()
  const route = await pending
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await page.getByLabel('Email', { exact: true }).fill(userB.email)
  await page.getByLabel('Password', { exact: true }).fill('synthetic-password-123')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('navigation', { name: 'Main navigation', exact: true }).getByRole('link', { name: 'Chats', exact: true }).click()
  await page.getByRole('navigation', { name: 'My chats', exact: true }).getByRole('link').filter({ hasText: tripA.idea }).click()
  await expect(page.getByRole('heading', { level: 1, name: mockApi.shared.get(tripA.id)!.plan.title })).toBeVisible()
  const response = page.waitForResponse((item) => item.request() === route.request())
  await route.fulfill({ status: 401, json: { error: 'unauthenticated' } })
  await (await response).finished()
  await settleBrowser(page)
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Trip map', exact: true }).getByRole('img')).toHaveCount(0)
  expect(await page.evaluate(() => sessionStorage.getItem('playpair.m1.session.v1'))).toBe('map-account-b-token')
})

test('a current unauthorized map response returns the user to sign in', async ({ page, maps }) => {
  maps.mapResponse = async (route) => { await route.fulfill({ status: 401, json: { error: 'unauthenticated' } }) }
  const map = await openMap(page)
  await search(map)
  await map.getByRole('button', { name: 'Show on map: ' + places[0].name, exact: true }).click()
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('playpair.m1.session.v1'))).toBeNull()
})

test('switching English and Chinese translates existing failures without discarding the map or issuing requests', async ({ page, maps }) => {
  const map = await openMap(page)
  const image = await showFirst(map)
  const source = await image.getAttribute('src')
  maps.mapResponse = async (route) => { await route.fulfill({ status: 503, json: { error: 'dependency_unavailable' } }) }
  await map.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await expect(map.getByRole('alert')).toHaveText('The map service is temporarily unavailable. Please try again later.')
  maps.searchResponse = async (route) => { await route.fulfill({ status: 503, json: { error: 'dependency_unavailable' } }) }
  await map.getByRole('button', { name: 'Search places', exact: true }).click()
  await expect(map.getByRole('alert')).toHaveCount(2)
  const counts = { searches: maps.searches.length, images: maps.requests.length }
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('zh-CN')
  const chinese = page.getByRole('region', { name: '出行地图', exact: true })
  await expect(chinese.getByRole('alert')).toHaveText(['地图服务暂时不可用，请稍后重试。', '地图服务暂时不可用，请稍后重试。'])
  await expect(chinese.getByRole('status').filter({ hasText: '上一次成功载入的地图仍保留，可能与当前选择不同。' })).toBeVisible()
  await expect(chinese.getByRole('img', { name: '已选地点的地图', exact: true })).toHaveAttribute('src', source!)
  await expect(chinese.getByRole('list', { name: '已选地点', exact: true }).getByRole('listitem')).toHaveCount(1)
  await page.getByRole('combobox', { name: '语言', exact: true }).selectOption('en')
  await expect(map.getByRole('alert')).toHaveText(['The map service is temporarily unavailable. Please try again later.', 'The map service is temporarily unavailable. Please try again later.'])
  await expect(map.getByRole('status').filter({ hasText: 'The last successful map is kept and may differ from your current selection.' })).toBeVisible()
  await expect(image).toHaveAttribute('src', source!)
  await expect(map.getByRole('list', { name: 'Selected places', exact: true }).getByRole('listitem')).toHaveCount(1)
  expect({ searches: maps.searches.length, images: maps.requests.length }).toEqual(counts)
})

test('search, result selection, zoom and removal are keyboard operable', async ({ page, maps }) => {
  const map = await openMap(page)
  const city = map.getByRole('textbox', { name: 'City', exact: true })
  const keyword = map.getByRole('textbox', { name: 'Place or keyword', exact: true })
  await city.fill('Hangzhou')
  await city.press('Tab')
  await expect(keyword).toBeFocused()
  await keyword.fill('West Lake')
  await keyword.press('Enter')
  const result = map.getByRole('button', { name: 'Show on map: ' + places[0].name, exact: true })
  await expect(result).toBeVisible()
  await result.focus()
  await result.press('Space')
  await expect(map.getByRole('img', { name: 'Map of selected places', exact: true })).toBeVisible()
  const zoom = map.getByRole('button', { name: 'Zoom in', exact: true })
  await expect(zoom).toBeEnabled()
  await zoom.focus()
  await zoom.press('Enter')
  await expect.poll(() => maps.requests.length).toBe(2)
  const remove = map.getByRole('button', { name: 'Remove place: ' + places[0].name, exact: true })
  await remove.focus()
  await remove.press('Space')
  await expect(map.getByRole('img')).toHaveCount(0)
})

test('desktop English map screenshots retain the heading and distinguish empty state from MOCK imagery', async ({ page, maps }) => {
  await page.setViewportSize({ width: 1440, height: 1100 })
  const map = await openMap(page)
  await expect(map.getByRole('heading', { name: 'Explore the map', exact: true })).toBeInViewport()
  await mkdir('output/playwright', { recursive: true })
  await page.screenshot({ path: 'output/playwright/static-map-en-1440-empty.png', fullPage: true })
  maps.places = [places[0]]
  await showFirst(map)
  await page.locator('.trip-tools-content').evaluate((node) => { node.scrollTop = 0 })
  await expect(map.getByRole('heading', { name: 'Explore the map', exact: true })).toBeInViewport()
  await page.screenshot({ path: 'output/playwright/static-map-en-1440-MOCK.png', fullPage: true })
})

for (const locale of ['en', 'zh-CN'] as const) for (const width of [320, 390]) {
  test('complete MOCK PNG remains readable without cropping at ' + width + 'px in ' + locale, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    const map = await openMap(page, locale)
    const english = locale === 'en'
    await map.getByRole('textbox', { name: english ? 'City' : '城市', exact: true }).fill('Hangzhou')
    await map.getByRole('textbox', { name: english ? 'Place or keyword' : '地点或关键词', exact: true }).fill('West Lake')
    await map.getByRole('button', { name: english ? 'Search places' : '搜索地点', exact: true }).click()
    await map.getByRole('button', { name: (english ? 'Show on map: ' : '在地图上显示: ') + places[0].name, exact: true }).click()
    const image = map.getByRole('img', { name: english ? 'Map of selected places' : '已选地点的地图', exact: true })
    await expect.poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBe(800)
    const dimensions = await image.evaluate((node) => {
      const img = node as HTMLImageElement, rect = img.getBoundingClientRect()
      return { width: rect.width, height: rect.height, naturalHeight: img.naturalHeight, fit: getComputedStyle(img).objectFit }
    })
    expect(dimensions.naturalHeight).toBe(480)
    expect(dimensions.width / dimensions.height).toBeCloseTo(800 / 480, 1)
    expect(dimensions.fit).not.toBe('cover')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await mkdir('output/playwright', { recursive: true })
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: `output/playwright/static-map-${locale}-${width}-MOCK.png`, fullPage: true })
  })
}

test('editing map city, keyword or itinerary suggestion clears previous search results while keeping the selected map', async ({ page, maps }) => {
  const map = await openMap(page)
  const image = await showFirst(map)
  const source = await image.getAttribute('src')
  const results = map.getByRole('list', { name: 'Place search results', exact: true })
  const selected = map.getByRole('list', { name: 'Selected places', exact: true })
  const assertCleared = async () => {
    await expect(results).toHaveCount(0)
    await expect(image).toHaveAttribute('src', source!)
    await expect(selected.getByRole('listitem')).toHaveCount(1)
    expect(maps.requests).toHaveLength(1)
  }
  await expect(results.getByRole('listitem')).toHaveCount(2)
  await map.getByRole('textbox', { name: 'City', exact: true }).fill('Shanghai')
  await assertCleared()
  await search(map)
  await expect(results.getByRole('listitem')).toHaveCount(2)
  await map.getByRole('textbox', { name: 'Place or keyword', exact: true }).fill('A different place')
  await assertCleared()
  await search(map)
  await expect(results.getByRole('listitem')).toHaveCount(2)
  await map.getByText('Search for a place from your itinerary', { exact: true }).click()
  await map.getByRole('button', { name: '杭州湖边', exact: true }).click()
  await expect(map.getByRole('textbox', { name: 'Place or keyword', exact: true })).toHaveValue('杭州湖边')
  await assertCleared()
  expect(maps.searches).toHaveLength(3)
})

test('editing map search input invalidates a pending response even when the transport ignores cancellation', async ({ page, maps }) => {
  await ignoreMapAbort(page)
  const map = await openMap(page)
  const image = await showFirst(map)
  const source = await image.getAttribute('src')
  const pending = maps.hold('search')
  await search(map)
  const route = await pending
  await map.getByRole('textbox', { name: 'City', exact: true }).fill('Shanghai')
  await map.getByRole('textbox', { name: 'Place or keyword', exact: true }).fill('The Bund')
  const response = page.waitForResponse((item) => item.request() === route.request())
  await route.fulfill({ json: { places } })
  await response
  await settleBrowser(page)
  await expect(map.getByRole('list', { name: 'Place search results', exact: true })).toHaveCount(0)
  await expect(map.getByRole('textbox', { name: 'City', exact: true })).toHaveValue('Shanghai')
  await expect(map.getByRole('textbox', { name: 'Place or keyword', exact: true })).toHaveValue('The Bund')
  await expect(image).toHaveAttribute('src', source!)
  await expect(map.getByRole('list', { name: 'Selected places', exact: true }).getByRole('listitem')).toHaveCount(1)
  await expect(map.getByRole('button', { name: 'Search places', exact: true })).toBeEnabled()
  expect(maps.searches).toHaveLength(2)
  expect(maps.requests).toHaveLength(1)
})

async function chooseWalkingStops(page: Page) {
  const map = await openMap(page, 'zh-CN')
  await map.getByRole('textbox', { name: '城市', exact: true }).fill('杭州')
  await map.getByRole('textbox', { name: '地点或关键词', exact: true }).fill('西湖')
  await map.getByRole('button', { name: '搜索地点', exact: true }).click()
  for (const place of places) {
    await map.getByRole('button', { name: '在地图上显示: ' + place.name, exact: true }).click()
    await expect(map.locator('.trip-map-viewport')).toHaveAttribute('aria-busy', 'false')
  }
  const walking = map.getByRole('region', { name: '两站之间，走多久？', exact: true })
  await expect(walking.getByRole('button', { name: '查询步行', exact: true })).toBeDisabled()
  await walking.getByRole('combobox', { name: '起点', exact: true }).selectOption(places[0].id)
  await walking.getByRole('combobox', { name: '终点', exact: true }).selectOption(places[1].id)
  return walking
}

test('walking query uses two explicitly selected POIs and displays only the provider distance and time', async ({ page, maps, mockApi }) => {
  void maps
  const requests: Array<{ body: Schema['WalkingRouteRequest']; token: string | undefined }> = []
  mockApi.on('POST', '/routes/walking', async (route) => {
    const request = route.request()
    const body = request.postDataJSON() as Schema['WalkingRouteRequest']
    requests.push({ body, token: request.headers().authorization })
    await route.fulfill({ json: { ...body, mode: 'walking', source: 'amap', distance_meters: 1860, duration_seconds: 1540 } })
  })
  const walking = await chooseWalkingStops(page)
  expect(requests).toHaveLength(0)
  await walking.getByRole('button', { name: '查询步行', exact: true }).click()
  await expect(walking.getByText('1.9公里', { exact: true })).toBeVisible()
  await expect(walking.getByText('26分钟', { exact: true })).toBeVisible()
  expect(requests).toEqual([{ body: { origin: places[0].coordinate, destination: places[1].coordinate }, token: 'Bearer mock-ui-session-only' }])
  await mkdir('output/playwright/walking-map', { recursive: true })
  await walking.screenshot({ path: 'output/playwright/walking-map/provider-estimate-zh.png', animations: 'disabled' })
  await walking.getByRole('button', { name: '交换起点与终点', exact: true }).click()
  await expect(walking.locator('.trip-walking-result')).toHaveCount(0)
  await expect(walking.getByRole('combobox', { name: '起点', exact: true })).toHaveValue(places[1].id)
  expect(requests).toHaveLength(1)
})

test('changing walking endpoints cancels a pending estimate and prevents the old result from reappearing', async ({ page, maps, mockApi }) => {
  void maps
  const hold = mockApi.hold('POST', '/routes/walking')
  const walking = await chooseWalkingStops(page)
  await walking.getByRole('button', { name: '查询步行', exact: true }).click()
  const pending = await hold.requested
  await expect(walking.getByRole('button', { name: '取消查询', exact: true })).toBeVisible()
  await walking.getByRole('combobox', { name: '终点', exact: true }).selectOption(places[0].id)
  await expect(walking.getByRole('button', { name: '查询步行', exact: true })).toBeDisabled()
  await expect(walking.getByRole('button', { name: '取消查询', exact: true })).toHaveCount(0)
  const body = pending.request().postDataJSON() as Schema['WalkingRouteRequest']
  await pending.fulfill({ json: { ...body, mode: 'walking', source: 'amap', distance_meters: 1860, duration_seconds: 1540 } }).catch(() => undefined)
  await settleBrowser(page)
  await expect(walking.locator('.trip-walking-result')).toHaveCount(0)
  await expect(walking.getByText('请选择两个不同的已定位地点。', { exact: true })).toBeVisible()
})

test('walking rate limits remain actionable and retry only after another click', async ({ page, maps, mockApi }) => {
  void maps
  let calls = 0
  mockApi.on('POST', '/routes/walking', async (route) => {
    calls += 1
    if (calls === 1) { await route.fulfill({ status: 429, json: { error: 'quota_exceeded' } }); return }
    const body = route.request().postDataJSON() as Schema['WalkingRouteRequest']
    await route.fulfill({ json: { ...body, mode: 'walking', source: 'amap', distance_meters: 640, duration_seconds: 480 } })
  })
  const walking = await chooseWalkingStops(page)
  await walking.getByRole('button', { name: '查询步行', exact: true }).click()
  await expect(walking.getByRole('alert')).toHaveText('步行查询暂时受限，请稍后再试。')
  await settleBrowser(page)
  expect(calls).toBe(1)
  await walking.getByRole('button', { name: '查询步行', exact: true }).click()
  await expect(walking.getByText('640米', { exact: true })).toBeVisible()
  await expect(walking.getByText('8分钟', { exact: true })).toBeVisible()
  await expect(walking.getByRole('alert')).toHaveCount(0)
  expect(calls).toBe(2)
})

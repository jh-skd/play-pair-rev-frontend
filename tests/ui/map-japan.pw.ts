import { expect, makeDraft, makePlanning, openTrip, test, tripA, type MockApi } from './mock-api'

const knownJapanPlaces: Record<string, { name: string; lat: number; lon: number }> = {
  浅草寺: { name: '浅草寺', lat: 35.7148, lon: 139.7967 },
  东京晴空塔: { name: '东京晴空塔', lat: 35.7101, lon: 139.8107 },
  大阪城: { name: '大阪城', lat: 34.6873, lon: 135.5259 },
  上海浦东: { name: '上海浦东', lat: 31.2304, lon: 121.4737 },
  东京成田: { name: '成田国际机场', lat: 35.772, lon: 140.3929 },
  东京市区酒店: { name: '东京市区酒店', lat: 35.6812, lon: 139.7671 },
}

function seedJapanPlan(mockApi: MockApi) {
  const plan = makeDraft('日本')
  plan.title = '日本七日暂定方案'
  plan.timezone = 'Asia/Tokyo'
  plan.destinations = ['日本', '东京', '大阪']
  plan.activities = [
    { start: '2027-03-22T09:00:00+09:00', end: '2027-03-22T11:00:00+09:00', location: '浅草寺', description: '浅草寺与仲见世通。', transport: '地铁' },
    { start: '2027-03-22T13:00:00+09:00', end: '2027-03-22T15:00:00+09:00', location: '东京晴空塔', description: '登塔看东京全景。', transport: '地铁' },
    { start: '2027-03-23T10:00:00+09:00', end: '2027-03-23T12:00:00+09:00', location: '大阪城', description: '大阪城公园与天守阁。', transport: 'JR' },
    { start: '2027-03-24T08:00:00+09:00', end: '2027-03-24T12:00:00+09:00', location: '上海浦东 → 东京成田', description: '国际航班。', transport: '航班' },
    { start: '2027-03-24T15:00:00+09:00', end: '2027-03-24T16:00:00+09:00', location: '东京市区酒店', description: '办理入住。', transport: '机场快线' },
  ]
  mockApi.states.set(tripA.id, makePlanning(tripA, { draft: plan, problems: [] }))
}

function mockPlaces(mockApi: MockApi, extras: () => boolean) {
  mockApi.placeResolver = (label) => {
    const known = extras() ? knownJapanPlaces : {
      浅草寺: knownJapanPlaces['浅草寺'],
      东京晴空塔: knownJapanPlaces['东京晴空塔'],
      大阪城: knownJapanPlaces['大阪城'],
    }
    const found = known[label as keyof typeof known]
    return found ? { name: found.name, lat: found.lat, lon: found.lon } : null
  }
  mockApi.on('GET', '/places/global', async (route) => {
    const url = new URL(route.request().url())
    const query = url.searchParams.get('query') ?? ''
    const city = url.searchParams.get('city') ?? ''
    const country = url.searchParams.get('country') ?? ''
    const known = extras() ? knownJapanPlaces : {
      浅草寺: knownJapanPlaces['浅草寺'],
      东京晴空塔: knownJapanPlaces['东京晴空塔'],
      大阪城: knownJapanPlaces['大阪城'],
    }
    const found = known[query]
    const places = found && (!country || country === 'JP')
      ? [{
          id: `osm:W:${query}`, name: found.name, address: city,
          coordinate: { latitude: found.lat, longitude: found.lon },
          country_code: 'JP', source: 'photon',
        }]
      : []
    await route.fulfill({ json: { places } })
  })
}

test('Japan itinerary marks resolved stops and leaves failed stops pending', async ({ page, mockApi }) => {
  seedJapanPlan(mockApi)
  mockPlaces(mockApi, () => false)
  await openTrip(page)
  const tools = page.getByRole('complementary', { name: '出行规划工具' })

  await expect(tools.locator('.trip-map-marker')).toHaveCount(3, { timeout: 15_000 })
  await expect(tools.getByText('位置待确认', { exact: true })).toHaveCount(0)
  await tools.getByRole('button', { name: '地点总览', exact: true }).click()
  const pending = tools.locator('.trip-place-item.is-unresolved')
  await expect(pending).toHaveCount(1)
  await expect(pending.filter({ hasText: '上海浦东 → 东京成田' })).toBeVisible()
  const hotel = tools.locator('.trip-place-item').filter({ hasText: '东京市区酒店' })
  await expect(hotel.getByText('无需地图定位', { exact: true })).toBeVisible()
  await tools.getByRole('button', { name: '地图', exact: true }).click()

  await tools.getByRole('button', { name: '3月23日', exact: true }).click()
  await expect(tools.locator('.trip-map-marker')).toHaveCount(1)
  await tools.getByRole('button', { name: '全部', exact: true }).click()
  await expect(tools.locator('.trip-map-marker')).toHaveCount(3)

  await page.getByRole('button', { name: '完整计划', exact: true }).click()
  await page.getByRole('button', { name: /在地图中查看 浅草寺/ }).click()
  await expect(tools.locator('.trip-selected-place')).toContainText('浅草寺')
  await expect(page.getByRole('button', { name: '发布 V1', exact: true })).toBeEnabled()
})

test('retry resolves a failed stop without dropping successful markers', async ({ page, mockApi }) => {
  seedJapanPlan(mockApi)
  let extras = false
  mockPlaces(mockApi, () => extras)
  await openTrip(page)
  const tools = page.getByRole('complementary', { name: '出行规划工具' })
  await expect(tools.locator('.trip-map-marker')).toHaveCount(3, { timeout: 15_000 })

  extras = true
  await tools.getByRole('button', { name: '地点总览', exact: true }).click()
  await tools.getByRole('button', { name: '重试定位 · 上海浦东 → 东京成田' }).click()
  await expect(tools.locator('.trip-place-item.is-unresolved')).toHaveCount(0)
  await tools.getByRole('button', { name: '地图', exact: true }).click()
  await expect(tools.locator('.trip-map-marker')).toHaveCount(5, { timeout: 15_000 })
})

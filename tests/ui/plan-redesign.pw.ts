import { mapSubjects } from '../../src/features/trip/trip-map-index'
import { expect, makeDraft, makePlanning, publishTrip, test, tripA } from './mock-api'

test('a first draft opens on the itinerary plan instead of the chat', async ({ page }) => {
  await page.goto('/trips/' + tripA.id)
  const plan = page.getByRole('region', { name: '计划', exact: true })
  await expect(plan).toBeVisible()
  await expect(plan.getByRole('heading', { level: 2, name: '杭州两日出行' })).toBeVisible()
  await expect(plan.getByRole('heading', { name: '行程安排', exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: '继续讨论群聊' })).toHaveCount(0)
})

test('plan and chat switch keeps the unsent message', async ({ page }) => {
  await page.goto('/trips/' + tripA.id)
  const plan = page.getByRole('region', { name: '计划', exact: true })
  await expect(plan).toBeVisible()
  await page.getByRole('button', { name: '聊天讨论', exact: true }).click()
  const composer = page.getByRole('textbox', { name: '继续讨论群聊' })
  await expect(composer).toBeVisible()
  await composer.fill('这段还没发送')
  await page.getByRole('button', { name: '完整计划', exact: true }).click()
  await expect(plan).toBeVisible()
  await page.getByRole('button', { name: '聊天讨论', exact: true }).click()
  await expect(composer).toHaveValue('这段还没发送')
})

test('the first generated draft automatically opens the plan', async ({ page, mockApi }) => {
  mockApi.states.set(tripA.id, makePlanning(tripA, {
    draft: null,
    messages: [{ role: 'assistant', content: '先确定去哪里。', question: { kind: 'single', field: 'destinations', title: '想去哪里？', options: [{ label: '东京', value: '东京' }] } }],
  }))
  mockApi.on('POST', '/trips/trip-a/messages', async (route) => {
    const state = mockApi.states.get(tripA.id)!
    const next = makePlanning(tripA, {
      revision: 2,
      messages: [...state.messages, { role: 'user', content: '东京' }, { role: 'assistant', content: '第一版计划已生成。' }],
      draft: makeDraft('杭州'),
    })
    mockApi.states.set(tripA.id, next)
    await route.fulfill({ json: next })
  })
  await page.goto('/trips/' + tripA.id)
  await page.getByRole('button', { name: '东京', exact: true }).click()
  await expect(page.getByRole('region', { name: '计划', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '行程安排', exact: true })).toBeVisible()
})

test('a published trip opens on the itinerary plan instead of the chat', async ({ page, mockApi }) => {
  publishTrip(mockApi, tripA)
  await page.goto('/trips/' + tripA.id)

  const plan = page.getByRole('region', { name: '计划', exact: true })
  await expect(plan).toBeVisible()
  await expect(plan.getByRole('heading', { level: 2, name: '杭州两日出行' })).toBeVisible()
  await expect(plan.getByRole('heading', { name: '行程安排', exact: true })).toBeVisible()
  await expect(plan.getByText('杭州湖边', { exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: '继续讨论群聊' })).toHaveCount(0)
  expect(await page.getByRole('tab').count()).toBe(0)
})

test('a real image loads with its source link and failed images offer retry', async ({ page, mockApi }) => {
  mockApi.mediaImages.set('hangzhou', {
    id: 'mock-image', image_url: '/media/images/mock-image', source_page_url: 'https://www.pexels.com/photo/1/',
    source: 'pexels', match_kind: 'pexels_search', author: 'A Photographer', license: 'Pexels License',
    license_url: 'https://www.pexels.com/license/', title: 'Hangzhou', width: 1200, height: 800, verified: false,
  })
  await page.goto('/trips/' + tripA.id)
  await expect(page.getByRole('img', { name: '杭州', exact: true })).toBeVisible()
  const source = page.getByRole('link', { name: /目的地通用封面 · Pexels/ }).first()
  await expect(source).toHaveAttribute('href', 'https://www.pexels.com/photo/1/')
})

test('unverified keyword images are not used as place photos', async ({ page, mockApi }) => {
  mockApi.mediaImages.set('杭州湖边', {
    id: 'unverified-place', image_url: '/media/images/unverified-place', source_page_url: 'https://www.pexels.com/photo/2/',
    source: 'pexels', match_kind: 'pexels_search', author: 'A Photographer', license: 'Pexels License',
    license_url: 'https://www.pexels.com/license/', title: 'Hangzhou lakeside', width: 1200, height: 800, verified: false,
  })
  await page.goto('/trips/' + tripA.id)
  await expect(page.getByRole('img', { name: '杭州湖边', exact: true })).toHaveCount(0)
  const stop = page.locator('.journey-place').filter({ hasText: '杭州湖边' })
  await expect(stop.locator('.journey-place-neutral')).toBeVisible()
  await expect(page.getByRole('link', { name: /地点示意图（未核实）/ })).toHaveCount(0)
})

test('missing images show a category illustration without a retry button', async ({ page }) => {
  await page.goto('/trips/' + tripA.id)
  const fallback = page.locator('.journey-place-photo .journey-place-neutral').first()
  await expect(fallback).toBeVisible()
  await expect(page.getByText('暂无已核实景点照片', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '重试加载图片' })).toHaveCount(0)
})

test('a self-taken cover does not require an original URL', async ({ page }) => {
  await page.goto('/trips/' + tripA.id)
  await page.getByRole('button', { name: '设置封面', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '设置行程封面', exact: true })
  await dialog.getByLabel('选择图片', { exact: true }).setInputFiles({
    name: 'self.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  })
  await dialog.getByRole('button', { name: '保存封面', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.journey-cover-source')).toHaveText(/本人拍摄/)
  expect(await page.locator('.journey-cover-source').evaluate((element) => element.tagName)).toBe('SPAN')
})

test('a manual cover with a real source appears on the plan and home cards', async ({ page }) => {
  await page.goto('/trips/' + tripA.id)
  await page.getByRole('button', { name: '设置封面', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '设置行程封面', exact: true })
  await dialog.getByLabel('选择图片', { exact: true }).setInputFiles({
    name: 'cover.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  })
  await dialog.getByLabel('第三方图片', { exact: true }).check()
  await dialog.getByLabel('来源名称', { exact: true }).fill('我的照片')
  await dialog.getByLabel('原文链接', { exact: true }).fill('https://example.test/my-photo')
  await dialog.getByLabel('作者（可选）', { exact: true }).fill('Jimmy')
  await dialog.getByRole('button', { name: '保存封面', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('img', { name: '杭州两日出行', exact: true })).toBeVisible()
  const source = page.getByRole('link', { name: /我的照片/ }).first()
  await expect(source).toHaveAttribute('href', 'https://example.test/my-photo')

  await page.reload()
  await expect(page.getByRole('img', { name: '杭州两日出行', exact: true })).toBeVisible()
  await page.getByRole('link', { name: '首页', exact: true }).click()
  const card = page.locator('.home-trip-card').filter({ hasText: tripA.idea })
  await expect(card.locator('img')).toBeVisible()
  await expect(card.getByRole('link', { name: /我的照片/ })).toHaveAttribute('href', 'https://example.test/my-photo')
})

test('clicking an itinerary place links it to the map selection', async ({ page }) => {
  await page.goto('/trips/' + tripA.id)
  await page.getByRole('button', { name: /在地图中查看 杭州湖边/ }).click()
  const tools = page.getByRole('complementary', { name: '出行规划工具' })
  await expect(tools.locator('.trip-selected-place')).toContainText('杭州湖边')
  await expect(tools.locator('.trip-map-marker')).toHaveCount(2, { timeout: 15_000 })
})

test('a failed Guangzhou lookup uses a city-scoped POI without presenting it as manually confirmed', async ({ page, mockApi }) => {
  const plan = makeDraft('广州')
  plan.activities = [{ ...plan.activities[0], location: 'Shamian Island' }]
  mockApi.states.set(tripA.id, makePlanning(tripA, { draft: plan, problems: [] }))
  mockApi.placeResolver = () => null
  const searches: [string | null, string | null][] = []
  mockApi.on('GET', '/places', async (route) => {
    const params = new URL(route.request().url()).searchParams
    searches.push([params.get('query'), params.get('city')])
    await route.fulfill({ json: { places: [{ id: 'island-fixture', name: '沙面岛', address: '广州市荔湾区',
      source: 'amap', coordinate: { longitude: 113.24, latitude: 23.11 } }] } })
  })
  await page.goto('/trips/' + tripA.id)
  const tools = page.getByRole('complementary', { name: '出行规划工具' })
  await expect(tools.locator('.trip-map-marker')).toHaveCount(1)
  expect(searches).toEqual([['沙面岛', '440100']])
  await tools.getByRole('button', { name: '地点总览', exact: true }).click()
  const item = tools.locator('.trip-place-item').filter({ hasText: 'Shamian Island' })
  await expect(item).toBeVisible()
  await expect(item.getByText('已手动确认', { exact: true })).toHaveCount(0)
  await expect(item.getByRole('button', { name: /手动选点/ })).toHaveCount(0)
  expect(mockApi.calls.filter(call => call.method === 'PUT' && call.path.includes('/places/'))).toHaveLength(1)
})

test('manual place selection rejects blank coordinates and keeps input for a failed save and retry', async ({ page, mockApi }) => {
  const plan = makeDraft('广州')
  plan.activities = [{ ...plan.activities[0], location: 'Near the hotel' }]
  mockApi.states.set(tripA.id, makePlanning(tripA, { draft: plan, problems: [] }))
  const [point] = mapSubjects(plan)
  const path = `/trips/${tripA.id}/places/${point.key}`
  const first = mockApi.hold('PUT', path)
  await page.goto('/trips/' + tripA.id)
  await page.getByRole('combobox', { name: '语言' }).selectOption('en')
  const tools = page.getByRole('complementary', { name: 'Trip planning tools' })
  await tools.getByRole('button', { name: 'Places', exact: true }).click()
  await tools.getByRole('button', { name: 'Pick location · Near the hotel' }).click()
  const submit = tools.getByRole('button', { name: 'Use coordinates' })
  const lat = tools.getByLabel('Latitude', { exact: true })
  const lon = tools.getByLabel('Longitude', { exact: true })
  await submit.click()
  await expect(tools.getByRole('alert')).toHaveText('Enter a valid latitude and longitude.')
  expect(mockApi.count('PUT', path)).toBe(0)
  await lat.fill('23.123')
  await lon.fill('113.234')
  await submit.click()
  await expect(submit).toBeDisabled()
  await first.respond({ error: 'unavailable' }, 503)
  await expect(tools.getByRole('alert')).toHaveText('Location was not saved. Please try again.')
  await expect(lat).toHaveValue('23.123')
  await expect(lon).toHaveValue('113.234')
  await expect(tools.getByText('Manually confirmed', { exact: true })).toHaveCount(0)

  const retry = mockApi.hold('PUT', path)
  await submit.click()
  const body = (await retry.requested).request().postDataJSON()
  expect(body.manual.coordinate).toEqual({ latitude: 23.123, longitude: 113.234 })
  await retry.respond({ ...body.manual, subject_key: point.key, label: point.label, kind: point.kind,
    place_id: body.manual.id, precision: 'exact', confirmed: true, resolved_at: '2026-10-24T08:00:00Z' })
  await expect(tools.getByText('Manually confirmed', { exact: true })).toBeVisible()
  await expect(submit).toHaveCount(0)
  expect(mockApi.count('PUT', path)).toBe(2)
})

for (const period of ['forecast', 'history'] as const) {
  test(`English weather shows localized conditions and units for ${period}`, async ({ page, mockApi }) => {
    const historical = period === 'history'
    const plan = makeDraft()
    if (historical) { plan.start_date = '2027-01-12'; plan.end_date = '2027-01-13' }
    mockApi.states.set(tripA.id, makePlanning(tripA, { draft: plan, problems: [] }))
    await page.goto('/trips/' + tripA.id)
    await page.getByRole('combobox', { name: '语言' }).selectOption('en')
    const tools = page.getByRole('complementary', { name: 'Trip planning tools' })
    await tools.getByRole('button', { name: 'Notes', exact: true }).click()
    const rows = tools.locator('.trip-weather-list li')
    await expect(rows).toHaveCount(2)
    await expect(rows.first()).toContainText(historical ? 'Partly cloudy' : 'Clear')
    await expect(rows.last()).toContainText(historical ? '10°C' : '18°C')
    await expect(rows.last()).toContainText(historical ? 'Light rain · 3.1 mm' : 'Light rain · 2.4 mm')
  })
}

test('weather is not shown as trip weather when the trip is outside the forecast range', async ({ page, mockApi }) => {
  const plan = makeDraft('杭州')
  plan.start_date = '2027-01-12'
  plan.end_date = '2027-01-13'
  mockApi.states.set(tripA.id, makePlanning(tripA, { draft: plan, problems: [] }))
  await page.goto('/trips/' + tripA.id)
  const tools = page.getByRole('complementary', { name: '出行规划工具' })
  await tools.getByRole('button', { name: '便签', exact: true }).click()
  await expect(tools.getByText('行程日期尚未进入预报范围。', { exact: false })).toHaveCount(0)
  await expect(tools.getByText('历史气候参考', { exact: true })).toBeVisible()
  await expect(tools.locator('.trip-weather-list').first()).toContainText('1月12日')
})

test('trip notes stay in the browser and are isolated per trip', async ({ page }) => {
  await page.goto('/trips/' + tripA.id)
  const tools = page.getByRole('complementary', { name: '出行规划工具' })
  await tools.getByRole('button', { name: '便签', exact: true }).click()
  await expect(tools.locator('.trip-weather-list')).toContainText('晴')
  await expect(tools.locator('.trip-weather-list')).toContainText('小雨')
  await expect(tools.locator('.trip-weather-list')).toContainText('72%')
  await expect(tools.getByRole('link', { name: 'MET Norway', exact: true })).toBeVisible()
  const notes = tools.getByRole('textbox', { name: '行程便签', exact: true })
  await notes.fill('带雨伞\n订餐厅')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('playpair.trip-notes.v1'))).toContain('带雨伞')

  await tools.getByRole('textbox', { name: '开支名称', exact: true }).fill('午餐')
  await tools.getByRole('spinbutton', { name: '开支金额', exact: true }).fill('80')
  await tools.getByRole('button', { name: '添加', exact: true }).click()
  await expect(tools.getByText('午餐', { exact: true })).toBeVisible()
  await expect(tools.locator('.trip-expense-list').getByText('¥80', { exact: true })).toBeVisible()

  await page.reload()
  const reloadedTools = page.getByRole('complementary', { name: '出行规划工具' })
  await reloadedTools.getByRole('button', { name: '便签', exact: true }).click()
  await expect(reloadedTools.getByRole('textbox', { name: '行程便签', exact: true })).toHaveValue('带雨伞\n订餐厅')
  await expect(reloadedTools.getByText('午餐', { exact: true })).toBeVisible()
  await expect(reloadedTools.locator('.trip-expense-list').getByText('¥80', { exact: true })).toBeVisible()
})

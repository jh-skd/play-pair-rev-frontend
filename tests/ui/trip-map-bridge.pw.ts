import type { Page } from '@playwright/test'
import { expect, pairedTestOrigin, test, tripA } from './mock-api'

test.beforeEach(async ({ page, mockApi, baseURL }) => {
  // Exercise the real paired origin without requiring either local map server or a key.
  await page.route(`${pairedTestOrigin}/**`, route => {
    const url = new URL(route.request().url())
    if (url.pathname.startsWith('/api/')) return mockApi.handle(route, pairedTestOrigin)
    return route.continue({ url: baseURL + url.pathname + url.search })
  })
})

async function openMappedTrip(page: Page, stallFirstLoad = false) {
  let loads = 0
  await page.route('http://127.0.0.1:5218/trip.html', route => {
    loads++
    const stalled = stallFirstLoad && loads === 1
    return route.fulfill({ contentType: 'text/html', body: `<body><script>
      window.addEventListener('message', ({ data, origin }) => {
        if (origin !== '${pairedTestOrigin}' || data?.channel !== 'pp-map-v1') return
        const send = kind => parent.postMessage({ channel: 'pp-map-v1', kind }, origin)
        if (data.kind === 'hello') send('ready')
        if (data.kind === 'view' || data.kind === 'journey-scene') {
          document.body.textContent = 'Pins: ' + data.pins.length
          if (!${stalled}) { send('tiles'); send('ready') }
        }
      })
    </script></body>` })
  })
  await page.goto(`${pairedTestOrigin}/trips/${tripA.id}`)
  return () => loads
}

test('the street map survives tab changes and the full preview receives the itinerary pins', async ({ page }) => {
  const loads = await openMappedTrip(page)
  await page.getByRole('combobox', { name: '语言' }).selectOption('en')
  const tools = page.getByRole('complementary', { name: 'Trip planning tools' })
  const map = tools.getByRole('region', { name: 'Trip street map' })
  await expect(map.frameLocator('iframe').locator('body')).toHaveText('Pins: 2')
  await expect(map).toHaveAttribute('data-map-phase', 'tiles')
  await expect(tools.locator('.trip-walking header p')).toHaveText('Choose two mapped stops to estimate walking distance and time.')
  await map.getByRole('button', { name: 'Day 1' }).click()
  await expect(map.frameLocator('iframe').locator('body')).toHaveText('Pins: 1')
  await tools.getByRole('button', { name: 'Notes', exact: true }).click()
  await expect(tools.locator('.concierge-map')).toBeHidden()
  await tools.getByRole('button', { name: 'Map', exact: true }).click()
  await expect(map.getByRole('button', { name: 'Day 1' })).toHaveAttribute('aria-pressed', 'true')
  await expect(map.frameLocator('iframe').locator('body')).toHaveText('Pins: 1')
  expect(loads()).toBe(1)
  await tools.getByRole('button', { name: 'View whole trip on map' }).click()
  const preview = page.getByRole('dialog', { name: 'Itinerary map film' })
  await expect(preview.frameLocator('iframe').locator('body')).toHaveText('Pins: 2')
  await expect(preview.locator('.jf-legend')).toContainText('No adjacent pinned stops on the same day')
})

test('a ready frame without tiles times out and a retry recovers the map', async ({ page }) => {
  await page.clock.install()
  const loads = await openMappedTrip(page, true)
  const map = page.getByRole('region', { name: 'Trip street map' })
  await expect(map).toHaveAttribute('data-map-phase', 'ready')
  await expect(map.frameLocator('iframe').locator('body')).toHaveText('Pins: 2')
  await page.clock.fastForward(21_000)
  await expect(map.getByRole('alert')).toContainText('Street map unavailable')
  await map.getByRole('button', { name: 'Retry' }).click()
  await expect(map).toHaveAttribute('data-map-phase', 'tiles')
  await page.clock.fastForward(21_000)
  await expect(map.getByRole('alert')).toHaveCount(0)
  await expect(map.frameLocator('iframe').locator('body')).toHaveText('Pins: 2')
  expect(loads()).toBe(2)
})

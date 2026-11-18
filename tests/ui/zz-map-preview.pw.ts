// Preview spec: seeds several confirmed stops and screenshots the trip tools into output/playwright/map-preview.
import { mkdir } from 'node:fs/promises'
import { test, expect, makeV1, makePlanning, openTrip, tripA } from './mock-api'

const out = 'output/playwright/map-preview'

test('map preview with confirmed stops', async ({ page, mockApi }) => {
  const plan = makeV1('杭州')
  plan.activities = [
    { start: '2026-10-24T09:00:00+08:00', end: '2026-10-24T10:30:00+08:00', location: '断桥残雪', description: '从北山街起步，看早晨的西湖。', transport: '地铁' },
    { start: '2026-10-24T11:00:00+08:00', end: '2026-10-24T12:30:00+08:00', location: '孤山', description: '沿白堤走到孤山，逛西泠印社。', transport: '步行' },
    { start: '2026-10-24T14:00:00+08:00', end: '2026-10-24T16:00:00+08:00', location: '灵隐寺', description: '飞来峰石刻与灵隐寺，留足步行时间。', transport: '公交' },
    { start: '2026-10-24T18:00:00+08:00', end: '2026-10-24T20:00:00+08:00', location: '河坊街', description: '晚饭与夜逛，南宋御街一带。', transport: '打车' },
    { start: '2026-10-25T09:30:00+08:00', end: '2026-10-25T11:30:00+08:00', location: '龙井村', description: '茶园散步，喝一杯龙井。', transport: '打车' },
    { start: '2026-10-25T13:30:00+08:00', end: '2026-10-25T15:30:00+08:00', location: '九溪烟树', description: '沿溪徒步下山。', transport: '步行' },
    { start: '2026-10-25T16:30:00+08:00', end: '2026-10-25T17:30:00+08:00', location: '钱塘江大桥', description: '江边骑行看日落后返程。', transport: '骑行' },
  ]
  mockApi.states.set(tripA.id, makePlanning(tripA, { draft: plan, problems: [], confirmed_assumptions: ['arrival'] }))
  await mkdir(out, { recursive: true })
  await openTrip(page)

  const tools = page.getByRole('complementary', { name: '出行规划工具' })
  await expect(tools.locator('.trip-map-marker')).toHaveCount(7, { timeout: 15_000 })
  await tools.screenshot({ path: `${out}/1-map.png` })
  await tools.getByRole('button', { name: '10月24日', exact: true }).click()
  await expect(tools.locator('.trip-map-marker')).toHaveCount(4)
  await tools.getByRole('button', { name: '全部', exact: true }).click()
  await expect(tools.locator('.trip-map-marker')).toHaveCount(7)
  await tools.getByRole('button', { name: '展开大地图', exact: true }).click()
  await expect(tools.locator('.trip-map-panel.is-expanded')).toBeVisible()
  await tools.getByRole('button', { name: '收起大地图', exact: true }).click()
  await tools.getByRole('button', { name: '查看地点：灵隐寺' }).click()
  await expect(tools.locator('.trip-selected-place')).toContainText('灵隐寺')
  await expect(tools.getByRole('button', { name: '查看完整行程', exact: true })).toBeVisible()
  await tools.screenshot({ path: `${out}/2-map-selected.png` })
  await page.screenshot({ path: `${out}/0-workspace.png` })
  await tools.getByRole('button', { name: '地点总览' }).click()
  await tools.screenshot({ path: `${out}/3-places.png` })
  await tools.getByRole('button', { name: '行程预览' }).click()
  await tools.screenshot({ path: `${out}/4-itinerary.png` })

  await tools.getByRole('button', { name: /播放行程预览/ }).click()
  const player = page.getByRole('dialog', { name: '行程动画预览' })
  await expect(player.locator('.trip-journey-pin')).toHaveCount(7, { timeout: 15_000 })
  const next = player.getByRole('button', { name: /^下一步/ })
  await expect(next).toBeEnabled()
  await page.screenshot({ path: `${out}/5-journey-start.png` })
  for (let i = 0; i < 3; i++) { await next.click(); await expect(next).toBeEnabled() }
  await page.screenshot({ path: `${out}/6-journey-mid.png` })
  for (let i = 0; i < 3; i++) { await next.click(); await expect(player.getByRole('button', { name: /^(下一步|返回行程总览)/ })).toBeEnabled() }
  await expect(player.getByText('全程总览', { exact: true })).toBeVisible()
  await page.screenshot({ path: `${out}/7-journey-complete.png` })
})

import { mkdir } from 'node:fs/promises'
import { test, expect, makePlanning, openTrip, tripA } from './mock-api'
import type { components } from '../../src/api/openapi'

type Question = components['schemas']['PlanningQuestion']
const dates: Question = {
  kind: 'date_range', field: 'dates', title: '想什么时候去日本？',
  options: [{ label: '只确定月份', value: '只确定月份' }, { label: '还没想好，让 AI 推荐', value: '__recommend__' }],
}

const planning = (question: Question) => makePlanning(tripA, {
  draft: null, messages: [{ role: 'assistant', content: '没关系，我们一次确定一件事。', question }],
})

test('calendar selects cross-month range, submits once and retains ordinary chat', async ({ page, mockApi }) => {
  mockApi.states.set(tripA.id, planning(dates))
  await openTrip(page)
  const card = page.locator('.guidance-card')
  await expect(card).toBeVisible()
  await card.getByRole('button', { name: '下个月' }).click()
  const month = await card.locator('.guidance-month strong').innerText()
  const [year, number] = month.split('/').map(Number)
  const first = `${year}-${String(number).padStart(2, '0')}-28`
  await card.getByRole('button', { name: first, exact: true }).click()
  await card.getByRole('button', { name: '下个月' }).click()
  const next = new Date(year, number, 2)
  const last = `${next.getFullYear()}-${String(next.getMonth()+1).padStart(2,'0')}-02`
  await card.getByRole('button', { name: last, exact: true }).click()
  await expect(card.locator('.guidance-range')).toContainText(first)
  await expect(card.locator('.guidance-range')).toContainText(last)
  await mkdir('output/playwright', { recursive: true })
  await page.screenshot({ path: 'output/playwright/guidance-calendar.png', fullPage: true })
  const held = mockApi.hold('POST', '/trips/trip-a/messages')
  await card.getByRole('button', { name: '确认日期', exact: true }).click()
  const request = await held.requested
  expect(request.request().postDataJSON().message).toContain(first)
  expect(request.request().postDataJSON().message).toContain(last)
  await expect(card.getByRole('button', { name: '确认日期', exact: true })).toBeDisabled()
  await held.respond(makePlanning(tripA, { revision: 3 }))
  await expect(card).toHaveCount(0)
  expect(mockApi.count('POST', '/trips/trip-a/messages')).toBe(1)
  await expect(page.getByRole('region', { name: '计划', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '聊天讨论', exact: true }).click()
  await expect(page.getByRole('textbox', { name: '继续讨论群聊' })).toBeEditable()
})

test('recommendation is last and asks AI to generate a complete plan with assumptions', async ({ page, mockApi }) => {
  mockApi.states.set(tripA.id, planning(dates))
  await openTrip(page)
  const card = page.locator('.guidance-card')
  await expect(card.locator('button').last()).toHaveText('还没想好，让 AI 推荐')
  await card.locator('button').last().click()
  await expect(card).toHaveCount(0)
  const sent = mockApi.calls.find((call) => call.method === 'POST' && call.path.endsWith('/messages'))
  const message = (sent?.body as { message: string }).message
  expect(message).toContain(dates.title)
  expect(message).toContain('recommend an option and draft the full itinerary')
  expect(message).toMatch(/label (?:any )?provisional choices as assumptions/i)
})

test('generate now sends an explicit complete-plan request when details are missing', async ({ page, mockApi }) => {
  mockApi.states.set(tripA.id, planning(dates))
  await openTrip(page)
  const card = page.locator('.guidance-card')
  await card.getByRole('button', { name: '先生成计划', exact: true }).click()
  await expect(card).toHaveCount(0)
  const sent = mockApi.calls.find((call) => call.method === 'POST' && call.path.endsWith('/messages'))
  const message = (sent?.body as { message: string }).message
  expect(message).toContain('draft the full itinerary now')
  expect(message).toMatch(/label (?:any )?provisional choices as assumptions/i)
})

test('multi-select survives failure and reload restores server question', async ({ page, mockApi }) => {
  const interests: Question = { kind: 'multiple', field: 'interests', title: '喜欢哪些体验？', options: [
    { label: '美食', value: '美食' }, { label: '自然风景', value: '自然风景' }, { label: 'AI 推荐', value: '__recommend__' },
  ] }
  mockApi.states.set(tripA.id, planning(interests))
  mockApi.on('POST', '/trips/trip-a/messages', (route) => route.fulfill({ status: 429, json: { code: 'rate_limited', message: '稍后重试' } }))
  await openTrip(page)
  const card = page.locator('.guidance-card')
  await card.getByRole('button', { name: '美食', exact: true }).click()
  await card.getByRole('button', { name: '自然风景', exact: true }).click()
  expect(mockApi.count('POST', '/trips/trip-a/messages')).toBe(0)
  await card.getByRole('button', { name: '确认这些选择' }).click()
  await expect(card.getByRole('button', { name: '美食', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(card.getByRole('alert')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: '喜欢哪些体验？' })).toBeVisible()
})

test('empty trip starts guidance exactly once and mobile card fits viewport', async ({ page, mockApi }) => {
  mockApi.states.set(tripA.id, makePlanning(tripA, { draft: null, messages: [] }))
  mockApi.on('POST', '/trips/trip-a/messages', async (route) => {
    const next = planning(dates)
    next.revision = 3
    mockApi.states.set(tripA.id, next)
    await route.fulfill({ json: next })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await openTrip(page)
  await expect(page.locator('.guidance-card')).toBeVisible()
  expect(mockApi.count('POST', '/trips/trip-a/messages')).toBe(1)
  await page.reload()
  await expect(page.locator('.guidance-card')).toBeVisible()
  expect(mockApi.count('POST', '/trips/trip-a/messages')).toBe(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await mkdir('output/playwright', { recursive: true })
  await page.screenshot({ path: 'output/playwright/guidance-mobile.png', fullPage: true })
})

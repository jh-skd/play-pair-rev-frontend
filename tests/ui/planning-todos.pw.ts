import { mkdir } from 'node:fs/promises'
import type { PlanTodo } from '../../src/domain'
import { test, expect, makePlanning, makeV1, openTrip, publishTrip, tripA } from './mock-api'

function task(overrides: Partial<PlanTodo> = {}): PlanTodo {
  return { id: 'meal', kind: 'information', subject: 'meal', title: '出发前选一家餐厅', description: '午餐安排可以出发前再定。', status: 'pending', blocks_publish: false, ...overrides }
}

for (const width of [1440, 375]) {
  test(`optional information and confirmation do not block publishing at ${width}px`, async ({ page, mockApi }) => {
    await page.setViewportSize({ width, height: 950 })
    const draft = { ...makeV1(), todos: [task(), task({ id: 'photo', kind: 'confirmation', title: '可选：带上相机' })] }
    mockApi.states.set(tripA.id, makePlanning(tripA, { draft, problems: [], can_publish: true }))
    await openTrip(page)
    await page.getByRole('button', { name: '核对完整方案' }).click()
    const optional = page.getByRole('region', { name: '出发前提醒', exact: true })
    await expect(optional).toContainText('这些事项不影响发布，可以稍后完善。')
    await expect(optional.getByRole('checkbox')).not.toBeChecked()
    await expect(page.getByRole('region', { name: '发布前需处理', exact: true })).toHaveCount(0)
    await page.getByRole('checkbox', { name: '所有信息确认无误' }).check()
    await expect(page.getByRole('button', { name: '发布初步方案' })).toBeEnabled()
    expect(mockApi.count('PUT', '/trips/trip-a/todos/confirmations')).toBe(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await mkdir('output/playwright/todos', { recursive: true })
    await page.screenshot({ path: `output/playwright/todos/reminders-${width}.png`, fullPage: true })
  })
}

test('publication follows server readiness even when no visible task blocks it', async ({ page, mockApi }) => {
  mockApi.states.set(tripA.id, makePlanning(tripA, { draft: { ...makeV1(), todos: [] }, problems: [], can_publish: false }))
  await openTrip(page)
  await page.getByRole('button', { name: '核对完整方案' }).click()
  await page.getByRole('checkbox', { name: '所有信息确认无误' }).check()
  await expect(page.getByRole('button', { name: '发布初步方案' })).toBeDisabled()
  await expect(page.getByText('请处理发布前待办，或等待 AI 回复后刷新状态。')).toBeVisible()
  expect(mockApi.count('POST', '/trips/trip-a/plan')).toBe(0)
})

for (const kind of ['information', 'conflict'] as const) {
  test(`${kind} tasks need discussion rather than a confirmation checkbox`, async ({ page, mockApi }) => {
    const todo = task({ kind, blocks_publish: true })
    mockApi.states.set(tripA.id, makePlanning(tripA, { draft: { ...makeV1(), todos: [todo] }, problems: [], can_publish: false }))
    await openTrip(page)
    await page.getByRole('textbox', { name: '继续讨论群聊' }).fill('我希望节奏轻松。')
    await page.getByRole('button', { name: '核对完整方案' }).click()
    const blocking = page.getByRole('region', { name: '发布前需处理', exact: true })
    await expect(blocking.getByRole('checkbox')).toHaveCount(0)
    await blocking.getByRole('button', { name: new RegExp(todo.title) }).click()
    const composer = page.getByRole('textbox', { name: '继续讨论群聊' })
    await expect(composer).toBeFocused()
    await expect(composer).toHaveValue('我希望节奏轻松。\n关于这项待办「出发前选一家餐厅」：')
    expect(mockApi.count('POST', '/trips/trip-a/messages')).toBe(0)
    expect(mockApi.count('PUT', '/trips/trip-a/todos/confirmations')).toBe(0)
  })
}

test('confirmation uses the new endpoint and a changed revision invalidates overall review', async ({ page, mockApi }) => {
  const draft = { ...makeV1(), todos: [task({ id: 'arrival', kind: 'confirmation', title: '确认集合时间', blocks_publish: true })] }
  mockApi.states.set(tripA.id, makePlanning(tripA, { draft, problems: [], can_publish: false }))
  const pending = mockApi.hold('PUT', '/trips/trip-a/todos/confirmations')
  await openTrip(page)
  await page.getByRole('button', { name: '核对完整方案' }).click()
  const review = page.getByRole('checkbox', { name: '所有信息确认无误' })
  await review.check()
  await page.getByRole('checkbox', { name: '确认集合时间' }).click()
  const request = await pending.requested
  expect(request.request().postDataJSON()).toEqual({ revision: 1, todo_ids: ['arrival'] })
  await pending.respond(makePlanning(tripA, { revision: 2, draft, confirmed_todos: ['arrival'], problems: [], can_publish: true }))
  await expect(review).not.toBeChecked()
  await review.check()
  await expect(page.getByRole('button', { name: '发布初步方案' })).toBeEnabled()
})

test('AI resolved status cannot impersonate user confirmation; cancelled tasks stay inactive', async ({ page, mockApi }) => {
  const draft = { ...makeV1(), todos: [task({ kind: 'confirmation', status: 'resolved', blocks_publish: true }), task({ id: 'cancelled', kind: 'confirmation', status: 'cancelled', title: '已取消的住宿选择', blocks_publish: true })] }
  mockApi.states.set(tripA.id, makePlanning(tripA, { draft, problems: [], can_publish: false }))
  await openTrip(page)
  await page.getByRole('button', { name: '核对完整方案' }).click()
  await expect(page.getByRole('checkbox', { name: '出发前选一家餐厅' })).not.toBeChecked()
  await page.getByText('已处理事项', { exact: false }).click()
  await expect(page.getByText('已取消的住宿选择')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: '已取消的住宿选择' })).toHaveCount(0)
})

test('a backend destination validation error is readable in both languages', async ({ page, mockApi }) => {
  mockApi.states.set(tripA.id, makePlanning(tripA, { problems: ['required destination is missing'], can_publish: false }))
  await openTrip(page)
  await page.getByRole('button', { name: '核对完整方案' }).click()
  await expect(page.getByText('目的地未满足必去地点要求，请让 AI 检查地点名称与安排。', { exact: true })).toBeVisible()
  await page.getByRole('combobox', { name: '语言', exact: true }).selectOption('en')
  await expect(page.getByText('required destination is missing', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Publish initial plan', exact: true })).toBeDisabled()
})

test('the owner sidebar reads confirmations from the current shared plan', async ({ page, mockApi }) => {
  const todo = task({ id: 'shared-confirmation', kind: 'confirmation', title: '确认新的集合点' })
  publishTrip(mockApi, tripA, { plan: { ...makeV1(), todos: [...makeV1().todos, todo] }, confirmed_todos: ['arrival', todo.id] })
  await page.goto('/trips/' + tripA.id)
  await expect(page.getByRole('heading', { level: 1, name: makeV1().title, exact: true })).toBeVisible()
  const tools = page.getByRole('complementary', { name: '出行规划工具', exact: true })
  await tools.getByRole('button', { name: '地点总览', exact: true }).click()
  await expect(tools.getByText('暂无待确认事项。', { exact: true })).toBeVisible()
  await expect(tools.getByText(todo.title, { exact: false })).toHaveCount(0)
})

import { test, expect, makePlanning, makeV1, testUser, tripA, tripB } from './mock-api'

const section = '行程建议'
const path = `/trips/${tripA.id}`

test('one action marks every suggestion read and only new or changed tips turn unread', async ({ page, mockApi, context }) => {
  const draft = makeV1()
  draft.assumptions.push({ id: 'lunch', text: '带上野餐垫' })
  mockApi.states.set(tripA.id, makePlanning(tripA, { draft, confirmed_assumptions: ['arrival'] }))
  await page.goto(path)
  const tips = page.getByRole('region', { name: section })
  await expect(tips.getByRole('status')).toHaveText('2 条未读')
  await expect(tips.getByRole('checkbox')).toHaveCount(0)
  await expect(tips.getByRole('button')).toHaveCount(1)
  const other = await context.newPage()
  await other.goto(path)
  const mirrored = other.getByRole('region', { name: section })
  await expect(mirrored.getByRole('status')).toHaveText('2 条未读')
  await tips.getByRole('button', { name: '一键已读' }).press('Space')
  await expect(tips.getByRole('button', { name: '全部已读' })).toBeFocused()
  await expect(tips.getByRole('button', { name: '全部已读' })).toBeDisabled()
  await expect(mirrored.getByRole('status')).toHaveText('0 条未读')
  await other.close()
  await page.reload()
  await expect(tips.getByRole('status')).toHaveText('0 条未读')
  draft.assumptions = [{ id: 'lunch', text: '请提前订午餐' }, draft.assumptions[0], { id: 'new', text: '带雨伞' }]
  mockApi.states.set(tripA.id, makePlanning(tripA, { draft, revision: 5, confirmed_assumptions: ['arrival'] }))
  await page.reload()
  await expect(tips.getByRole('status')).toHaveText('2 条未读')
  await expect(tips.getByRole('listitem').filter({ hasText: '周六上午九点可以到达' }).getByText('已读', { exact: true })).toBeVisible()
  for (const text of ['请提前订午餐', '带雨伞']) await expect(tips.getByRole('listitem').filter({ hasText: text }).getByText('未读', { exact: true })).toBeVisible()
  await page.goto(`/trips/${tripB.id}`)
  await expect(tips.getByRole('status')).toHaveText('1 条未读')
  expect(mockApi.count('PUT', path + '/assumptions')).toBe(0)
  expect(mockApi.count('POST', path + '/plan')).toBe(0)
  expect(mockApi.states.get(tripA.id)!.confirmed_assumptions).toEqual(['arrival'])
})

for (const markFirst of [false, true]) {
  test(`publishing with ${markFirst ? 'read' : 'unread'} suggestions preserves the reader and never confirms a tip`, async ({ page, mockApi }) => {
    mockApi.states.set(tripA.id, makePlanning(tripA, { draft: makeV1(), problems: [] }))
    await page.goto(path)
    const tips = page.getByRole('region', { name: section })
    await expect(tips.getByRole('status')).toHaveText('1 条未读')
    if (markFirst) await tips.getByRole('button', { name: '一键已读' }).click()
    await page.getByRole('button', { name: '发布 V1', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: '查看行程' }).click()
    await expect(page.locator('.shared-plan-page')).toBeVisible()
    await expect(tips.getByRole('status')).toHaveText(markFirst ? '0 条未读' : '1 条未读')
    await expect(tips.getByText('已确认', { exact: true })).toHaveCount(0)
    await expect(tips.getByRole('checkbox')).toHaveCount(0)
    expect(mockApi.calls.filter(c => c.method === 'POST' && c.path === path + '/plan').map(c => c.body)).toEqual([{ revision: 1 }])
    expect(mockApi.states.get(tripA.id)!.published!.confirmed_assumptions).toEqual([])
    if (!markFirst) await tips.getByRole('button', { name: '一键已读' }).click()
    await page.reload()
    await expect(tips.getByRole('status')).toHaveText('0 条未读')
    mockApi.on('GET', '/users/me', async route => { await route.fulfill({ json: { ...testUser, id: 'another-member' } }) })
    await page.reload()
    await expect(tips.getByRole('status')).toHaveText('1 条未读')
    expect(mockApi.count('PUT', path + '/assumptions')).toBe(0)
    expect(mockApi.count('PUT', path + '/shared-plan')).toBe(0)
  })
}

test('no suggestions means no read control; a failed save leaves the action available', async ({ page, mockApi }) => {
  const draft = makeV1()
  mockApi.states.set(tripA.id, makePlanning(tripA, { draft: { ...draft, assumptions: [] } }))
  await page.goto(path)
  await expect(page.getByRole('button', { name: '发布 V1' })).toBeEnabled()
  await expect(page.getByRole('region', { name: section })).toHaveCount(0)
  mockApi.states.set(tripA.id, makePlanning(tripA, { draft }))
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('playpair.suggestion-reads.')) throw new DOMException('full', 'QuotaExceededError')
      return original.call(this, key, value)
    }
  })
  await page.reload()
  const tips = page.getByRole('region', { name: section })
  await tips.getByRole('button', { name: '一键已读' }).click()
  await expect(tips.getByRole('alert')).toBeVisible()
  await expect(tips.getByRole('status')).toHaveText('1 条未读')
  await expect(page.getByRole('button', { name: '发布 V1' })).toBeEnabled()
})

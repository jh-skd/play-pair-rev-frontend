import { mkdir } from 'node:fs/promises'
import { test, expect, makeV1, type MockApi } from './mock-api'
import type { Trip } from '../../src/domain'
import { test as negotiationTest, exampleProposal, openNegotiation } from './negotiation-fixture'

const friendTrip: Trip = { id: 'trip-plan-changes', owner_id: 'friend-owner', idea: '一起慢游成都', revision: 4, created_at: '2026-10-10T08:00:00Z', updated_at: '2026-10-10T08:00:00Z' }

function seedSharedPlan(mockApi: MockApi) {
  mockApi.trips.set(friendTrip.id, friendTrip)
  mockApi.shared.set(friendTrip.id, { trip_id: friendTrip.id, revision: 4, plan: makeV1('成都'), confirmed_assumptions: ['arrival'], editor_id: friendTrip.owner_id, updated_at: '2026-10-20T08:00:00Z' })
}

test('an existing activity is compared before save and only its changed row is marked after acknowledgement', async ({ page, mockApi }) => {
  seedSharedPlan(mockApi)
  await page.goto('/trips/' + friendTrip.id)
  await page.getByRole('button', { name: '编辑计划', exact: true }).click()
  const editor = page.getByRole('form', { name: '编辑当前计划', exact: true })
  const locations = editor.getByRole('textbox', { name: '地点', exact: true })
  await expect(locations).toHaveCount(2)
  await expect(locations.first()).toHaveValue('成都湖边')
  await expect(locations.last()).toHaveValue('成都老街')
  await locations.last().fill('成都书店')
  const preview = editor.getByRole('region', { name: '计划变更预览', exact: true })
  await expect(preview.locator('.plan-change')).toHaveCount(1)
  await expect(preview.locator('.plan-change-before')).toContainText('成都老街')
  await expect(preview.locator('.plan-change-after')).toContainText('成都书店')
  await expect(preview.getByText('成都湖边', { exact: true })).toHaveCount(0)
  await mkdir('output/playwright', { recursive: true })
  await preview.screenshot({ path: 'output/playwright/shared-plan-change-preview.png' })

  const save = mockApi.hold('PUT', `/trips/${friendTrip.id}/shared-plan`)
  await editor.getByRole('button', { name: '保存修改', exact: true }).click()
  const request = await save.requested
  await expect(locations.last()).toBeDisabled()
  await expect(locations.last()).toHaveValue('成都书店')
  await expect(editor.getByRole('button', { name: '添加活动', exact: true })).toBeDisabled()
  await expect(editor.getByRole('button', { name: '取消编辑', exact: true })).toBeDisabled()
  await expect(page.locator('.activity-changed')).toHaveCount(0)
  const body = request.request().postDataJSON() as { plan: ReturnType<typeof makeV1>; confirmed_assumptions: string[] }
  const saved = { ...mockApi.shared.get(friendTrip.id)!, revision: 5, plan: body.plan, confirmed_assumptions: body.confirmed_assumptions, editor_id: 'user-ui' }
  mockApi.shared.set(friendTrip.id, saved)
  await save.respond(saved)

  await expect(editor).toHaveCount(0)
  await expect(page.locator('.journey-place')).toHaveCount(2)
  await expect(page.locator('.activity-changed')).toHaveCount(1)
  await expect(page.locator('.activity-changed')).toHaveAttribute('data-activity-index', '1')
  await expect(page.locator('.journey-place').first()).toContainText('成都湖边')
  await expect(page.getByRole('status').filter({ hasText: '修改已保存，更新的活动已在原行程中标出。' })).toBeVisible()
})

test('a conflicting save preserves edited activities and never marks them saved', async ({ page, mockApi }) => {
  seedSharedPlan(mockApi)
  await page.goto('/trips/' + friendTrip.id)
  await page.getByRole('button', { name: '编辑计划', exact: true }).click()
  const editor = page.getByRole('form', { name: '编辑当前计划', exact: true })
  await editor.getByRole('textbox', { name: '地点', exact: true }).last().fill('尚未保存的书店')
  const current = mockApi.shared.get(friendTrip.id)!
  mockApi.shared.set(friendTrip.id, { ...current, revision: 5, editor_id: 'another-member' })
  await editor.getByRole('button', { name: '保存修改', exact: true }).click()
  await expect(editor.getByRole('alert')).toContainText('其他成员刚刚保存了修订 5。')
  await expect(editor.getByRole('textbox', { name: '地点', exact: true }).last()).toHaveValue('尚未保存的书店')
  await expect(page.locator('.activity-changed')).toHaveCount(0)
  await expect(page.getByText('修改已保存，更新的活动已在原行程中标出。', { exact: true })).toHaveCount(0)
  expect(mockApi.count('PUT', `/trips/${friendTrip.id}/shared-plan`)).toBe(1)
})

test('a pending shared save locks the submitted draft and unlocks the same values after failure', async ({ page, mockApi }) => {
  seedSharedPlan(mockApi)
  await page.goto('/trips/' + friendTrip.id)
  await page.getByRole('button', { name: '编辑计划', exact: true }).click()
  const editor = page.getByRole('form', { name: '编辑当前计划', exact: true })
  const title = editor.getByRole('textbox', { name: '计划标题', exact: true })
  const place = editor.getByRole('textbox', { name: '地点', exact: true }).last()
  await title.fill('等大家一起确认的慢游')
  await place.fill('保留草稿中的书店')
  const save = mockApi.hold('PUT', `/trips/${friendTrip.id}/shared-plan`)
  await editor.getByRole('button', { name: '保存修改', exact: true }).click()
  const request = await save.requested
  expect(request.request().postDataJSON()).toMatchObject({ plan: { title: '等大家一起确认的慢游', activities: [{ location: '成都湖边' }, { location: '保留草稿中的书店' }] } })
  await expect(title).toBeDisabled()
  await expect(place).toBeDisabled()
  await expect(editor.getByRole('textbox', { name: '说明', exact: true }).first()).toBeDisabled()
  await expect(editor.getByRole('radio', { name: '不需要住宿', exact: true })).toBeDisabled()
  await expect(editor.getByRole('button', { name: '删除这项活动', exact: true }).first()).toBeDisabled()
  await save.respond({ error: 'internal_server_error' }, 500)
  await expect(editor.getByRole('alert')).toBeVisible()
  await expect(title).toBeEnabled()
  await expect(title).toHaveValue('等大家一起确认的慢游')
  await expect(place).toBeEnabled()
  await expect(place).toHaveValue('保留草稿中的书店')
  await expect(editor.getByRole('button', { name: '添加活动', exact: true })).toBeEnabled()
  await title.fill('失败后继续完善的慢游')
  await expect(title).toHaveValue('失败后继续完善的慢游')
  expect(mockApi.count('PUT', `/trips/${friendTrip.id}/shared-plan`)).toBe(1)
})

negotiationTest('private suggestion saving also locks the draft, preserves it after failure, and closes after success', async ({ page, negotiation }) => {
  const workspace = await openNegotiation(page)
  await workspace.getByRole('tab', { name: 'Decisions', exact: true }).click()
  await workspace.getByRole('button', { name: 'Create plan suggestion', exact: true }).click()
  const editor = workspace.getByRole('form', { name: 'Suggest plan changes', exact: true })
  const title = editor.getByRole('textbox', { name: 'Plan title', exact: true })
  await title.fill('A preserved private suggestion')
  const failedSave = negotiation.hold('POST', '/trips/trip-a/plan-proposals')
  await editor.getByRole('button', { name: 'Save private suggestion', exact: true }).click()
  await failedSave.requested
  await expect(title).toBeDisabled()
  await expect(editor.getByRole('button', { name: 'Add activity', exact: true })).toBeDisabled()
  await expect(editor.getByRole('button', { name: 'Cancel editing', exact: true })).toBeDisabled()
  await failedSave.respond({ error: 'internal_server_error' }, 500)
  await expect(title).toBeEnabled()
  await expect(title).toHaveValue('A preserved private suggestion')
  await title.fill('A complete private suggestion')

  const successfulSave = negotiation.hold('POST', '/trips/trip-a/plan-proposals')
  await editor.getByRole('button', { name: 'Save private suggestion', exact: true }).click()
  const request = await successfulSave.requested
  await expect(title).toBeDisabled()
  const body = request.request().postDataJSON()
  const proposal = exampleProposal({ plan: body.plan, confirmed_assumptions: body.confirmed_assumptions })
  negotiation.snapshots.get('trip-a')!.proposals.push(proposal)
  negotiation.touch()
  await successfulSave.respond(proposal, 201)
  await expect(editor).toHaveCount(0)
  await expect(workspace.getByRole('article', { name: 'A complete private suggestion', exact: true })).toBeVisible()
  expect(negotiation.count('POST', '/trips/trip-a/plan-proposals')).toBe(2)
})

test('a successful HTTP status without a newer revision keeps the form and never reports saved', async ({ page, mockApi }) => {
  seedSharedPlan(mockApi)
  mockApi.on('PUT', `/trips/${friendTrip.id}/shared-plan`, (route) => route.fulfill({ json: mockApi.shared.get(friendTrip.id)! }))
  await page.goto('/trips/' + friendTrip.id)
  await page.getByRole('button', { name: '编辑计划', exact: true }).click()
  const editor = page.getByRole('form', { name: '编辑当前计划', exact: true })
  await editor.getByRole('textbox', { name: '地点', exact: true }).last().fill('仍需保存的书店')
  await editor.getByRole('button', { name: '保存修改', exact: true }).click()
  await expect(editor.getByRole('alert')).toHaveText('尚未确认计划更新，请刷新核对后再决定是否重试。')
  await expect(editor.getByRole('textbox', { name: '地点', exact: true }).last()).toHaveValue('仍需保存的书店')
  await expect(page.locator('.activity-changed')).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: '已保存为修订' })).toHaveCount(0)
  expect(mockApi.count('PUT', `/trips/${friendTrip.id}/shared-plan`)).toBe(1)
})

import { mkdir } from 'node:fs/promises'
import { test, expect, makeV1, openChat, openDiscussion, publishTrip, testUser, tripA, type MockApi } from './mock-api'
import type { Trip } from '../../src/domain'

const friendTrip: Trip = { id: 'trip-f', owner_id: 'user-friend', idea: 'F 朋友的成都行', revision: 4, created_at: '2026-10-10T08:00:00Z', updated_at: '2026-10-10T08:00:00Z' }
const inviteToken = 'A'.repeat(42) + 'b'

function seedFriendTrip(mockApi: MockApi, joined: boolean) {
  if (joined) mockApi.trips.set(friendTrip.id, friendTrip)
  else mockApi.joinable.set(friendTrip.id, friendTrip)
  mockApi.shared.set(friendTrip.id, {
    trip_id: friendTrip.id, revision: friendTrip.revision, plan: makeV1('成都'), confirmed_assumptions: ['arrival'],
    editor_id: friendTrip.owner_id, updated_at: '2026-10-20T08:00:00Z',
  })
  mockApi.invitations.set(inviteToken, { id: 'inv-f', tripId: friendTrip.id })
}

test('unpublished trips explain invitation prerequisites without creating an invite or reading the shared plan', async ({ page, mockApi }) => {
  await page.goto('/trips/' + tripA.id)
  await openChat(page)
  await expect(page.getByRole('textbox', { name: '继续讨论群聊' })).toBeEnabled()
  await page.getByRole('button', { name: '邀请朋友' }).click()
  const dialog = page.getByRole('dialog', { name: '邀请朋友加入' })
  await expect(dialog.getByText('先发布初步方案，再邀请朋友')).toBeVisible()
  await expect(dialog.getByRole('button', { name: '生成行程邀请' })).toBeDisabled()
  expect(mockApi.count('POST', '/trips/trip-a/invitations')).toBe(0)
  await dialog.getByRole('button', { name: '查看计划并发布' }).click()
  await expect(page.getByRole('region', { name: '计划', exact: true })).toBeVisible()
  expect(mockApi.count('GET', '/trips/trip-a/shared-plan')).toBe(0)
})

test('owner creates a one-time-visible invite link and revokes it', async ({ page, mockApi }) => {
  publishTrip(mockApi, tripA)
  await page.goto('/trips/' + tripA.id)
  await openDiscussion(page)
  await expect(page.getByText('初步方案已发布', { exact: false }).first()).toBeVisible()
  await page.getByRole('button', { name: '邀请朋友' }).click()
  const dialog = page.getByRole('dialog', { name: '邀请朋友加入' })
  await dialog.getByText('邀请说明', { exact: true }).click()
  await expect(dialog.getByText('每条行程邀请 7 天内有效，可以多人使用。')).toBeVisible()
  await dialog.getByRole('button', { name: '生成行程邀请' }).click()
  const link = dialog.getByRole('textbox', { name: '邀请链接' })
  await expect(link).toHaveValue(/^http:\/\/127\.0\.0\.1:5191\/invite\/k{42}1$/)
  expect(mockApi.calls.find((call) => call.method === 'POST' && call.path === '/trips/trip-a/invitations')?.body).toEqual({})

  await dialog.getByRole('button', { name: '撤销这条行程邀请' }).click()
  await expect(dialog.getByText('已撤销')).toBeVisible()
  expect(mockApi.count('DELETE', '/trips/trip-a/invitations/inv-1')).toBe(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: '邀请朋友' })).toBeFocused()
})

test('a signed-in friend previews the initial plan, joins, and only sees the shared plan', async ({ page, mockApi }) => {
  seedFriendTrip(mockApi, false)
  await page.goto('/invite/' + inviteToken)
  await expect(page.getByRole('heading', { level: 1, name: '成都两日出行' })).toBeVisible()
  await expect(page.getByText('预览只读。加入前不会看到发起人的私人讨论。')).toBeVisible()
  await expect(page.getByRole('button', { name: '先看行程安排' })).toBeVisible()
  expect(mockApi.count('POST', `/invitations/${inviteToken}/accept`)).toBe(0)
  await page.getByRole('button', { name: '同意并加入' }).click()

  await expect(page).toHaveURL(/\/trips\/trip-f$/)
  const success = page.getByRole('dialog', { name: '已加入这次相聚' })
  await expect(success).toBeVisible()
  await expect(success.getByRole('button', { name: '查看行程' })).toBeFocused()
  await success.getByRole('button', { name: '查看行程' }).click()
  await expect(page.getByText('你是这次出行的成员')).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: '成都两日出行' })).toBeVisible()
  await expect(page.getByRole('link', { name: /F 朋友的成都行/ })).toBeVisible()
  expect(mockApi.calls.find((call) => call.path === `/invitations/${inviteToken}/accept`)?.body).toEqual({})
  // Members never touch the owner's private M1 endpoints.
  expect(mockApi.calls.filter((call) => /\/(planning|messages|assumptions|plan)$/.test(call.path))).toEqual([])
})

test('an expired or revoked invite explains itself', async ({ page }) => {
  await page.goto('/invite/' + 'z'.repeat(43))
  await expect(page.getByRole('alert')).toContainText('这条行程邀请无效、已过期或已被撤销。')
})

test('a failed acceptance keeps the preview and never reports joining success', async ({ page, mockApi }) => {
  seedFriendTrip(mockApi, false)
  mockApi.on('POST', `/invitations/${inviteToken}/accept`, (route) => route.fulfill({ status: 503, json: { error: 'dependency_unavailable' } }))
  await page.goto('/invite/' + inviteToken)
  await page.getByRole('button', { name: '同意并加入' }).click()
  await expect(page.getByRole('alert')).not.toHaveText('')
  await expect(page).toHaveURL(new RegExp(`/invite/${inviteToken}$`))
  await expect(page.getByRole('dialog', { name: '已加入这次相聚' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '同意并加入' })).toBeEnabled()
  expect(mockApi.count('POST', `/invitations/${inviteToken}/accept`)).toBe(1)
})

test('joining stays explicit and pending until the accept request succeeds', async ({ page, mockApi }) => {
  seedFriendTrip(mockApi, false)
  const pending = mockApi.hold('POST', `/invitations/${inviteToken}/accept`)
  await page.goto('/invite/' + inviteToken)
  await page.getByRole('button', { name: '先看行程安排' }).click()
  await expect(page.locator('#invite-plan-preview')).toBeFocused()
  expect(mockApi.count('POST', `/invitations/${inviteToken}/accept`)).toBe(0)
  await page.getByRole('button', { name: '同意并加入' }).click()
  await pending.requested
  await expect(page.getByRole('button', { name: '正在加入…' })).toBeDisabled()
  await expect(page.getByRole('dialog', { name: '已加入这次相聚' })).toHaveCount(0)
  expect(mockApi.count('POST', `/invitations/${inviteToken}/accept`)).toBe(1)
  mockApi.trips.set(friendTrip.id, friendTrip)
  mockApi.joinable.delete(friendTrip.id)
  await pending.respond({ trip_id: friendTrip.id })
  const success = page.getByRole('dialog', { name: '已加入这次相聚' })
  await expect(success).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(success).toHaveCount(0)
  await expect(page).toHaveURL(/\/trips\/trip-f$/)
})

test('a signed-out visitor previews first and returns to the invite after signing in', async ({ page, mockApi }) => {
  seedFriendTrip(mockApi, false)
  await page.addInitScript(() => sessionStorage.removeItem('playpair.m1.session.v1'))
  mockApi.on('POST', '/sessions', (route) => route.fulfill({ status: 201, json: { token: 'fresh-session', user: testUser, expires_at: '2026-10-27T08:00:00Z' } }))
  await page.goto('/invite/' + inviteToken)
  await expect(page.getByRole('heading', { level: 1, name: '成都两日出行' })).toBeVisible()
  expect(mockApi.count('GET', '/users/me')).toBe(0)
  await page.getByRole('button', { name: '登录后加入' }).click()

  await expect(page.getByRole('status').filter({ hasText: '登录后会回到行程邀请' })).toBeVisible()
  await page.getByPlaceholder('邮箱').fill('ui-fixture@example.test')
  await page.getByPlaceholder('密码').fill('a-long-password')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/invite/${inviteToken}$`))
  await page.getByRole('button', { name: '同意并加入' }).click()
  await expect(page).toHaveURL(/\/trips\/trip-f$/)
})

test('home accepts a pasted invite link and rejects other text', async ({ page }) => {
  await page.goto('/')
  const field = page.getByRole('textbox', { name: '通过行程邀请加入' })
  await field.fill('hello')
  await page.getByRole('button', { name: '查看邀请' }).click()
  await expect(page.getByRole('alert')).toHaveText('没有识别出行程邀请，请粘贴完整的邀请码或邀请链接。')
  await field.fill(`  https://playpair.example/#/invite/${inviteToken}  `)
  await page.getByRole('button', { name: '查看邀请' }).click()
  await expect(page).toHaveURL(new RegExp(`/invite/${inviteToken}$`))
})

test('a member edits the current plan with local checks before saving', async ({ page, mockApi }) => {
  seedFriendTrip(mockApi, true)
  await page.goto('/trips/' + friendTrip.id)
  await page.getByRole('button', { name: '编辑计划' }).click()
  const editor = page.getByRole('form', { name: '编辑当前计划' })
  const save = editor.getByRole('button', { name: '保存修改' })
  await expect(save).toBeDisabled()
  await expect(editor.getByText('还没有修改')).toBeVisible()

  // Raising a budget item past the agreed cap is caught locally; no request is sent.
  await editor.getByRole('textbox', { name: '预算金额 1' }).fill('1200')
  await expect(editor.getByText('预算超过了约定的上限。')).toBeVisible()
  await expect(editor.getByText('预算合计需要等于各项明细之和。')).toHaveCount(0)
  await expect(save).toBeDisabled()
  await editor.getByRole('textbox', { name: '预算金额 1' }).fill('900')

  // Existing needs are locked; new ones can be added.
  await expect(editor.getByRole('listitem').filter({ hasText: '希望安排节奏轻松一些' })).toBeVisible()
  await editor.getByRole('button', { name: '添加需要' }).click()
  await editor.getByRole('textbox', { name: '新的需要 1' }).fill('晚上想看演出')
  await editor.getByRole('textbox', { name: '计划标题' }).fill('成都慢游')
  await editor.getByLabel('开始', { exact: true }).first().fill('10:00')
  await expect(editor.getByText('将保存为修订 5')).toBeVisible()
  await mkdir('output/playwright', { recursive: true })
  await page.screenshot({ path: 'output/playwright/shared-editor-1440.png', fullPage: true })
  await save.click()

  await expect(page.getByRole('status').filter({ hasText: '已保存为修订 5。' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: '成都慢游' })).toBeVisible()
  await expect(page.getByText('你更新于', { exact: false })).toBeVisible()
  const body = mockApi.calls.find((call) => call.method === 'PUT' && call.path.endsWith('/shared-plan'))!.body as { revision: number; plan: ReturnType<typeof makeV1>; confirmed_assumptions: string[] }
  expect(body.revision).toBe(4)
  expect(body.confirmed_assumptions).toEqual(['arrival'])
  expect(body.plan.requirements).toEqual(['希望安排节奏轻松一些', '晚上想看演出'])
  expect(body.plan.budget).toEqual({ currency: 'CNY', total_minor: 130000, items: [{ label: '交通与住宿', amount_minor: 90000 }, { label: '餐饮与活动', amount_minor: 40000 }] })
  expect(body.plan.activities[0].start).toBe('2026-10-24T02:00:00Z')
  expect(body.plan.activities[0].end).toBe('2026-10-24T03:30:00Z')
  expect(body.plan.sources).toEqual(makeV1('成都').sources)
})

test('a stale save keeps the edits and lets the user continue on the newest revision', async ({ page, mockApi }) => {
  seedFriendTrip(mockApi, true)
  await page.goto('/trips/' + friendTrip.id)
  await page.getByRole('button', { name: '编辑计划' }).click()
  const editor = page.getByRole('form', { name: '编辑当前计划' })
  await editor.getByRole('textbox', { name: '计划标题' }).fill('我的标题')

  // Another member saves first.
  const current = mockApi.shared.get(friendTrip.id)!
  mockApi.shared.set(friendTrip.id, { ...current, revision: 5, editor_id: 'user-other', plan: { ...current.plan, requirements: [...current.plan.requirements, '带上小朋友'] } })
  await editor.getByRole('button', { name: '保存修改' }).click()

  const conflict = editor.getByRole('alert').filter({ hasText: '其他成员刚刚保存了修订 5。' })
  await expect(conflict).toBeVisible()
  await expect(editor.getByRole('textbox', { name: '计划标题' })).toHaveValue('我的标题')
  await expect(editor.getByRole('button', { name: '保存修改' })).toBeDisabled()
  await conflict.getByRole('button', { name: '基于最新版本继续编辑' }).click()
  await expect(conflict).toHaveCount(0)
  await expect(editor.getByRole('listitem').filter({ hasText: '带上小朋友' })).toBeVisible()
  await editor.getByRole('button', { name: '保存修改' }).click()

  await expect(page.getByRole('status').filter({ hasText: '已保存为修订 6。' })).toBeVisible()
  const puts = mockApi.calls.filter((call) => call.method === 'PUT' && call.path.endsWith('/shared-plan')).map((call) => call.body as { revision: number; plan: { title: string; requirements: string[] } })
  expect(puts.map((item) => item.revision)).toEqual([4, 5])
  expect(puts[1].plan.title).toBe('我的标题')
  expect(puts[1].plan.requirements).toEqual(['希望安排节奏轻松一些', '带上小朋友'])
})

test('the owner edits the same shared plan after publishing, in English', async ({ page, mockApi }) => {
  await page.addInitScript(() => localStorage.setItem('playpair.locale.v1', 'en'))
  publishTrip(mockApi, tripA)
  await page.goto('/trips/' + tripA.id)
  await expect(page.getByText('Current plan · Revision 1')).toBeVisible()
  await page.getByRole('button', { name: 'Edit plan' }).click()
  const editor = page.getByRole('form', { name: 'Edit current plan' })
  await editor.getByRole('radio', { name: 'No lodging needed' }).check()
  await expect(editor.getByText('Will save as revision 2')).toBeVisible()
  await editor.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Saved as revision 2.' })).toBeVisible()
  const body = mockApi.calls.find((call) => call.method === 'PUT' && call.path.endsWith('/shared-plan'))!.body as { plan: { lodging_needed: boolean; lodging: unknown[] } }
  expect(body.plan).toMatchObject({ lodging_needed: false, lodging: [] })
})

import { mkdir } from 'node:fs/promises'
import { test, expect, publishTrip, tripA } from './mock-api'

const inviteToken = 'Q'.repeat(43)

test('an unpublished trip explains the invitation prerequisite and opens the plan', async ({ page, mockApi }) => {
  await page.goto('/trips/' + tripA.id)
  await page.getByRole('button', { name: '邀请朋友', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '邀请朋友加入' })
  await expect(dialog.getByText('先发布 V1，再邀请朋友')).toBeVisible()
  await expect(dialog.getByRole('button', { name: '生成行程邀请' })).toBeDisabled()
  expect(mockApi.count('POST', '/trips/trip-a/invitations')).toBe(0)
  await dialog.getByRole('button', { name: '查看计划并发布 V1' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 2, name: '杭州两日出行', exact: true })).toBeVisible()
})

test('a generated invite exposes a usable code and a clearly local link in English', async ({ page, mockApi }) => {
  await page.addInitScript(() => {
    localStorage.setItem('playpair.locale.v1', 'en')
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { (window as Window & { copiedInvite?: string }).copiedInvite = text } },
    })
  })
  publishTrip(mockApi, tripA)
  const pending = mockApi.hold('POST', '/trips/trip-a/invitations')
  await page.goto('/trips/' + tripA.id)
  await page.getByRole('button', { name: 'Invite friends', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Invite friends to join' })
  await dialog.getByRole('button', { name: 'Create trip invite' }).click()
  await pending.requested
  await expect(dialog.getByRole('button', { name: 'Please wait…' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await pending.respond({ id: 'inv-code', trip_id: tripA.id, token: inviteToken, created_at: '2026-11-03T10:00:00Z', expires_at: '2026-11-10T10:00:00Z' }, 201)

  await expect(dialog.getByRole('textbox', { name: 'Invite code', exact: true })).toHaveValue(inviteToken)
  await expect(dialog.getByRole('textbox', { name: 'Invite link', exact: true })).toHaveValue(`http://127.0.0.1:5191/invite/${inviteToken}`)
  await expect(dialog.getByText('This local link opens only on this computer.', { exact: false })).toBeVisible()
  expect(mockApi.count('POST', '/trips/trip-a/invitations')).toBe(1)

  await dialog.getByRole('button', { name: 'Copy invite code', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Invite code copied.' })).toBeVisible()
  expect(await page.evaluate(() => (window as Window & { copiedInvite?: string }).copiedInvite)).toBe(inviteToken)
  await dialog.getByRole('button', { name: 'Copy link', exact: true }).click()
  expect(await page.evaluate(() => (window as Window & { copiedInvite?: string }).copiedInvite)).toBe(`http://127.0.0.1:5191/invite/${inviteToken}`)
})

test('a bare invite code can be pasted into the existing join flow', async ({ page, mockApi }) => {
  publishTrip(mockApi, tripA)
  mockApi.invitations.set(inviteToken, { id: 'inv-code', tripId: tripA.id })
  await page.goto('/')
  await page.getByRole('textbox', { name: '通过行程邀请加入' }).fill(inviteToken)
  await page.getByRole('button', { name: '查看邀请' }).click()
  await expect(page).toHaveURL(new RegExp(`/invite/${inviteToken}$`))
  await expect(page.getByText('这是你发起的出行。')).toBeVisible()
  expect(mockApi.count('POST', `/invitations/${inviteToken}/accept`)).toBe(0)
})

test('the plan page keeps invitations available on a narrow English screen', async ({ page, mockApi }) => {
  await page.setViewportSize({ width: 320, height: 900 })
  await page.addInitScript(() => localStorage.setItem('playpair.locale.v1', 'en'))
  publishTrip(mockApi, tripA)
  await page.goto('/trips/' + tripA.id)
  await page.getByRole('button', { name: 'View published plan', exact: true }).click()
  const plan = page.getByRole('region', { name: 'Plan', exact: true })
  await plan.getByRole('button', { name: 'Invite friends', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Invite friends to join' })
  await dialog.getByRole('button', { name: 'Create trip invite' }).click()
  const code = dialog.getByRole('textbox', { name: 'Invite code', exact: true })
  await expect(code).toHaveValue(/^k{42}1$/)
  await expect(dialog.getByRole('button', { name: 'Copy invite code', exact: true })).toBeVisible()
  const bounds = await code.boundingBox()
  expect(bounds).not.toBeNull()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320)
  await mkdir('output/playwright', { recursive: true })
  await page.screenshot({ path: 'output/playwright/invite-sharing-320-en.png', fullPage: true })
})

test('a failed generation shows its error without pretending a code exists or retrying', async ({ page, mockApi }) => {
  publishTrip(mockApi, tripA)
  mockApi.on('POST', '/trips/trip-a/invitations', (route) => route.fulfill({ status: 503, json: { error: 'dependency_unavailable' } }))
  await page.goto('/trips/' + tripA.id)
  await page.getByRole('button', { name: '邀请朋友', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '邀请朋友加入' })
  await dialog.getByRole('button', { name: '生成行程邀请' }).click()
  await expect(dialog.getByRole('alert')).not.toHaveText('')
  await expect(dialog.getByRole('textbox', { name: '邀请码', exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('textbox', { name: '邀请链接', exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: '生成行程邀请' })).toBeEnabled()
  expect(mockApi.count('POST', '/trips/trip-a/invitations')).toBe(1)
})

test('clipboard failure selects the code and revoked invites cannot be copied', async ({ page, mockApi }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => { throw new Error('Clipboard unavailable in this isolated test') } },
    })
  })
  publishTrip(mockApi, tripA)
  await page.goto('/trips/' + tripA.id)
  await page.getByRole('button', { name: '邀请朋友', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '邀请朋友加入' })
  await dialog.getByRole('button', { name: '生成行程邀请' }).click()
  const code = dialog.getByRole('textbox', { name: '邀请码', exact: true })
  await expect(code).toHaveValue(/^k{42}1$/)
  await dialog.getByRole('button', { name: '复制邀请码', exact: true }).click()
  await expect(dialog.getByRole('alert')).toHaveText('无法自动复制，请手动选中后复制。')
  await expect(code).toBeFocused()
  expect(await code.evaluate((element: HTMLInputElement) => [element.selectionStart, element.selectionEnd])).toEqual([0, 43])
  await dialog.getByRole('button', { name: '撤销这条行程邀请' }).click()
  await expect(code).toBeDisabled()
  await expect(dialog.getByRole('textbox', { name: '邀请链接', exact: true })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: '复制邀请码', exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: '复制链接', exact: true })).toHaveCount(0)
})

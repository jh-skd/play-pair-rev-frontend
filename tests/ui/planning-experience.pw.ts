import { mkdir } from 'node:fs/promises'
import { test, expect, makePlanning, makeV1, openTrip, publishTrip, settleBrowser, testUser, tripA } from './mock-api'

test('the AI itinerary card opens the real map and shortcuts only compose a message', async ({ page, mockApi }) => {
  await openTrip(page)
  const card = page.getByRole('region', { name: '行程摘要', exact: true })
  await expect(card.getByRole('heading', { name: '杭州两日出行' })).toBeVisible()
  await expect(card).toContainText('计划 2 人')
  await card.getByRole('button', { name: '在地图上看看' }).click()
  await expect(page.getByRole('heading', { name: '真实地图', exact: true })).toBeFocused()
  const composer = page.getByRole('textbox', { name: '继续讨论群聊' })
  await composer.fill('我希望周末出发。')
  await page.getByRole('button', { name: '轻松一点', exact: true }).click()
  await expect(composer).toHaveValue('我希望周末出发。\n希望安排节奏轻松一些，留出自由活动时间。')
  await expect(composer).toBeFocused()
  expect(mockApi.count('POST', '/trips/trip-a/messages')).toBe(0)
})

test('overall review is required and is invalidated when the server revision changes', async ({ page, mockApi }) => {
  mockApi.states.set(tripA.id, makePlanning(tripA, { draft: makeV1(), problems: [], can_publish: true, confirmed_todos: ['arrival'] }))
  await openTrip(page)
  await page.getByRole('button', { name: '核对完整方案' }).click()
  const review = page.getByRole('checkbox', { name: '所有信息确认无误' })
  const publish = page.getByRole('button', { name: '发布初步方案' })
  await expect(publish).toBeDisabled()
  await review.check()
  await expect(publish).toBeEnabled()
  await page.getByRole('button', { name: '返回聊天' }).click()
  await page.getByRole('textbox', { name: '继续讨论群聊' }).fill('希望再留一点自由活动时间。')
  await page.getByRole('button', { name: '发送消息' }).click()
  await expect(page.getByText('已收到补充。', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '核对完整方案' }).click()
  await expect(review).not.toBeChecked()
  await expect(publish).toBeDisabled()
  expect(mockApi.count('POST', '/trips/trip-a/plan')).toBe(0)
})

for (const succeeds of [true, false]) {
  test(`publishing ${succeeds ? 'shows the trip poster only after success' : 'keeps the plan and shows no celebration on failure'}`, async ({ page, mockApi }) => {
    const plan = makeV1()
    mockApi.states.set(tripA.id, makePlanning(tripA, { draft: plan, problems: [], can_publish: true, confirmed_todos: ['arrival'] }))
    const pending = mockApi.hold('POST', '/trips/trip-a/plan')
    await openTrip(page)
    await page.getByRole('button', { name: '核对完整方案' }).click()
    await page.getByRole('checkbox', { name: '所有信息确认无误' }).check()
    await page.getByRole('button', { name: '发布初步方案' }).click()
    await pending.requested
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '保存中…' })).toBeDisabled()
    expect(mockApi.count('POST', '/trips/trip-a/plan')).toBe(1)
    if (succeeds) {
      publishTrip(mockApi, tripA)
      const published = mockApi.states.get(tripA.id)!.published!
      await pending.respond(published)
      const dialog = page.getByRole('dialog', { name: '初步方案已发布', exact: true })
      await expect(dialog).toBeVisible()
      await expect(dialog.getByRole('heading', { name: plan.title })).toBeVisible()
      await expect(dialog.getByRole('button', { name: '查看行程' })).toBeFocused()
      await mkdir('output/playwright/planning-experience', { recursive: true })
      await dialog.screenshot({ path: 'output/playwright/planning-experience/published-poster.png' })
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await expect(page.getByText('这是大家共同编辑的当前计划；发布时的方案会保留。')).toBeVisible()
    } else {
      await pending.respond({ error: 'internal_server_error' }, 500)
      await expect(page.getByRole('alert')).toBeVisible()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page.getByRole('checkbox', { name: '所有信息确认无误' })).toBeChecked()
      await expect(page.getByRole('button', { name: '发布初步方案' })).toBeEnabled()
    }
  })
}

test('the success poster fits a phone and reduced motion removes movement without delaying actions', async ({ page, mockApi }) => {
  await page.setViewportSize({ width: 375, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  mockApi.states.set(tripA.id, makePlanning(tripA, { draft: makeV1(), problems: [], can_publish: true, confirmed_todos: ['arrival'] }))
  mockApi.on('POST', '/trips/trip-a/plan', async (route) => {
    publishTrip(mockApi, tripA)
    await route.fulfill({ json: mockApi.states.get(tripA.id)!.published! })
  })
  await openTrip(page)
  await page.getByRole('button', { name: '核对完整方案' }).click()
  await page.getByRole('checkbox', { name: '所有信息确认无误' }).check()
  await page.getByRole('button', { name: '发布初步方案' }).click()
  const dialog = page.getByRole('dialog', { name: '初步方案已发布', exact: true })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('article', { name: '已发布的行程' })).toHaveCSS('transform', 'none')
  await expect(dialog.getByRole('button', { name: '查看行程' })).toBeFocused()
  expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
  await mkdir('output/playwright/planning-experience', { recursive: true })
  await page.screenshot({ path: 'output/playwright/planning-experience/published-poster-375.png' })
  await dialog.getByRole('button', { name: '查看行程' }).click()
  await expect(dialog).toHaveCount(0)
})

test('joined member count comes from a full server snapshot even when the cursor is unchanged', async ({ page, mockApi }) => {
  publishTrip(mockApi, tripA)
  let memberIds = [testUser.id]
  mockApi.on('GET', '/trips/trip-a/negotiation', async (route) => {
    expect(new URL(route.request().url()).searchParams.get('after_cursor')).toBe('0')
    const shared = mockApi.shared.get(tripA.id)!
    await route.fulfill({ json: {
      trip_id: tripA.id, cursor: 1, current_revision: shared.revision, current_plan: shared.plan,
      plan_blocked: false, problems: [], members: memberIds.map((user_id) => ({ user_id, is_self: user_id === testUser.id })),
      messages: [], ai_calls: [], requirements: [], candidates: [], proposals: [], positions: [], position_summaries: [],
    } })
  })
  await page.goto('/trips/trip-a')
  const members = page.getByRole('group', { name: '出行成员' })
  await expect(members).toContainText('已加入 1 人')
  memberIds = [testUser.id, 'new-member']
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(members).toContainText('已加入 2 人')
})

for (const returnToInvitation of [false, true]) {
  test(`a late accepted invitation cannot take over after leaving${returnToInvitation ? ' and returning to the same invite' : ''}`, async ({ page, mockApi }) => {
    const invite = 'q'.repeat(43)
    const friend = { ...tripA, id: 'trip-friend', owner_id: 'friend-owner', idea: '朋友的周末计划' }
    mockApi.joinable.set(friend.id, friend)
    mockApi.shared.set(friend.id, { trip_id: friend.id, revision: 1, plan: makeV1(), confirmed_todos: ['arrival'], editor_id: friend.owner_id, updated_at: '2026-11-09T08:00:00Z' })
    mockApi.invitations.set(invite, { id: 'invite-friend', tripId: friend.id })
    const pending = mockApi.hold('POST', `/invitations/${invite}/accept`)
    await page.goto('/invite/' + invite)
    await page.getByRole('button', { name: '同意并加入' }).click()
    await pending.requested
    await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '首页', exact: true }).click()
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('heading', { name: '下一站，去哪里？' })).toBeVisible()
    if (returnToInvitation) {
      await page.goBack()
      await expect(page).toHaveURL('/invite/' + invite)
      await expect(page.getByRole('button', { name: '同意并加入' })).toBeEnabled()
    }
    await pending.respond({ trip_id: friend.id })
    await settleBrowser(page)
    await expect(page).toHaveURL(returnToInvitation ? '/invite/' + invite : '/')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
}

for (const width of [1440, 768, 375]) {
  test(`planning experience remains readable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 900 })
    await openTrip(page)
    const card = page.getByRole('region', { name: '行程摘要', exact: true })
    await expect(card).toBeInViewport()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(await card.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
    await expect(page.getByRole('textbox', { name: '继续讨论群聊' })).toBeInViewport()
    await mkdir('output/playwright/planning-experience', { recursive: true })
    await page.screenshot({ path: `output/playwright/planning-experience/chat-${width}.png`, fullPage: true })
  })
}

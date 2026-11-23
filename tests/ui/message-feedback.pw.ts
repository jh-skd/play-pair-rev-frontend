import { test, expect, makePlanning, openChat, openTrip, tripA, tripB } from './mock-api'

test('a delayed AI reply clears the composer immediately and shows one pending message', async ({ page, mockApi }) => {
  const request = mockApi.hold('POST', '/trips/trip-a/messages')
  await openTrip(page)
  const composer = page.getByRole('textbox', { name: '继续讨论群聊' })
  await composer.fill('先确认大家的到达时间')
  await composer.press('Enter')
  await request.requested
  await expect(composer).toHaveValue('')
  const pending = page.getByRole('article', { name: '待确认的消息' })
  await expect(pending).toContainText('先确认大家的到达时间')
  await expect(pending.getByRole('status')).toHaveText('发送中…')
  await composer.fill('另外想找一家安静的咖啡馆')
  await composer.press('Enter')
  expect(mockApi.count('POST', '/trips/trip-a/messages')).toBe(1)
  await request.respond(makePlanning(tripA, { revision: 2, messages: [
    { role: 'user', content: '先确认大家的到达时间' },
    { role: 'assistant', content: '可以，我们先核对到达时间。' },
  ] }))
  await expect(pending).toHaveCount(0)
  await expect(page.getByText('先确认大家的到达时间', { exact: true })).toHaveCount(1)
  await expect(composer).toHaveValue('另外想找一家安静的咖啡馆')
  await expect(page.getByRole('button', { name: '发送消息' })).toBeEnabled()
})

test('a failed submission returns to an otherwise empty composer', async ({ page, mockApi }) => {
  const request = mockApi.hold('POST', '/trips/trip-a/messages')
  await openTrip(page)
  const composer = page.getByRole('textbox', { name: '继续讨论群聊' })
  await composer.fill('  请保留原来的消息和空格  ')
  await composer.press('Enter')
  await request.requested
  await expect(composer).toHaveValue('')
  await request.respond({ error: 'internal_server_error' }, 500)
  await expect(composer).toHaveValue('  请保留原来的消息和空格  ')
  await expect(page.getByRole('article', { name: '待确认的消息' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '恢复到输入框' })).toHaveCount(0)
})

test('a failed submission preserves both the original message and a newer unsent draft', async ({ page, mockApi }) => {
  const request = mockApi.hold('POST', '/trips/trip-a/messages')
  await openTrip(page)
  const composer = page.getByRole('textbox', { name: '继续讨论群聊' })
  await composer.fill('需要恢复的第一条消息')
  await composer.press('Enter')
  await request.requested
  await composer.fill('这条新草稿也不能被覆盖')
  await request.respond({ error: 'internal_server_error' }, 500)
  await expect(composer).toHaveValue('这条新草稿也不能被覆盖')
  const recovery = page.locator('.message-recovery')
  await expect(recovery.getByText('需要恢复的第一条消息', { exact: true })).toBeVisible()
  const restore = recovery.getByRole('button', { name: '恢复到输入框' })
  await expect(restore).toBeDisabled()
  await composer.fill('')
  await restore.click()
  await expect(composer).toHaveValue('需要恢复的第一条消息')
  await expect(recovery).toHaveCount(0)
  expect(mockApi.count('POST', '/trips/trip-a/messages')).toBe(1)
})

test('an explicitly saved input is not restored or offered for duplicate submission', async ({ page, mockApi }) => {
  const request = mockApi.hold('POST', '/trips/trip-a/messages')
  await openTrip(page)
  const composer = page.getByRole('textbox', { name: '继续讨论群聊' })
  await composer.fill('服务器已经保存的消息')
  await composer.press('Enter')
  await request.requested
  mockApi.states.set(tripA.id, makePlanning(tripA, { revision: 2, messages: [{ role: 'user', content: '服务器已经保存的消息' }] }))
  await request.respond({ error: 'dependency_unavailable', input_saved: true }, 503)
  await expect(page.getByText('服务器已经保存的消息', { exact: true })).toHaveCount(1)
  await expect(page.getByRole('article', { name: '待确认的消息' })).toHaveCount(0)
  await expect(composer).toHaveValue('')
  await expect(page.locator('.message-recovery')).toHaveCount(0)
  expect(mockApi.count('POST', '/trips/trip-a/messages')).toBe(1)
})

test('a delayed failed message cannot reappear as pending or recovered text in another trip', async ({ page, mockApi }) => {
  const request = mockApi.hold('POST', '/trips/trip-a/messages')
  await openTrip(page)
  await page.getByRole('textbox', { name: '继续讨论群聊' }).fill('仅属于 A 的未确认消息')
  await page.getByRole('textbox', { name: '继续讨论群聊' }).press('Enter')
  await request.requested
  await page.getByRole('navigation', { name: '我的群聊' }).getByRole('link').filter({ hasText: tripB.idea }).click()
  await openChat(page)
  const composer = page.getByRole('textbox', { name: '继续讨论群聊' })
  await composer.fill('B 的独立草稿')
  await request.respond({ error: 'internal_server_error' }, 500)
  await expect(composer).toHaveValue('B 的独立草稿')
  await expect(page.getByText('仅属于 A 的未确认消息', { exact: true })).toHaveCount(0)
  await expect(page.locator('.message-recovery')).toHaveCount(0)
})

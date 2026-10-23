import { test, expect } from './mock-api'

test('settings categories show the signed-in account and revoke the session on logout', async ({ page, mockApi }) => {
  await page.goto('/')
  await page.getByRole('link', { name: '设置', exact: true }).click()
  await expect(page).toHaveURL('/settings')
  await expect(page.getByRole('heading', { name: '个人资料' })).toBeVisible()
  await expect(page.locator('.settings-profile').getByText('ui-fixture@example.test')).toBeVisible()
  await expect(page.getByRole('link', { name: '返回我的出行' })).toBeVisible()
  await expect(page.locator('.settings-route > .sidebar')).toBeHidden()
  await page.getByRole('button', { name: '登录与安全 会话和退出' }).click()
  await expect(page.getByText('Bearer Token · 当前浏览器会话')).toBeVisible()
  const logout = mockApi.hold('DELETE', '/sessions/current')
  await page.getByRole('button', { name: '退出登录' }).last().click()
  await logout.respond(null, 204)
  await expect(page.getByRole('heading', { name: '欢迎回来。' })).toBeVisible()
  expect(mockApi.count('DELETE', '/sessions/current')).toBe(1)
})

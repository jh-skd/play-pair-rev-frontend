import { mkdir } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { components } from '../../src/api/openapi'

const user: components['schemas']['User'] = {
  id: 'locale-admin', email: 'admin@example.test', role: 'admin', created_at: '2026-10-01T00:00:00Z',
}
const config: components['schemas']['AIConfig'] = {
  ai_enabled: true, account_daily: 5, global_daily: 50, model_calls: 4, search_calls: 3,
  pow_mode: 'registration_only', pow_difficulty_bits: 18,
}

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', (route) => route.fulfill({ contentType: 'text/css', body: '' }))
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort())
})

test('new visitors start in English and language selection persists across reloads', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 })
  await page.goto('/login')
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Language' })).toHaveValue('en')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page).toHaveTitle('Play Pair · Trip planning')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect((await page.locator('body').innerText()).replaceAll('简体中文', '')).not.toMatch(/[\u3400-\u9fff]/)
  await mkdir('output/playwright', { recursive: true })
  await page.screenshot({ path: 'output/playwright/locale-login-320.png', fullPage: true })
  await page.getByRole('button', { name: 'Create one', exact: true }).click()
  await expect(page.getByLabel('Registration code', { exact: true })).toBeVisible()

  await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN')
  await expect(page.getByLabel('邮箱', { exact: true })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
  await expect(page).toHaveTitle('Play Pair · 出行计划')

  await page.reload()
  await expect(page.getByRole('combobox', { name: '语言' })).toHaveValue('zh-CN')
  await page.getByRole('combobox', { name: '语言' }).selectOption('en')
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
})

test('the English admin workspace fits a narrow screen and switches in place', async ({ page }) => {
  const unexpected: string[] = []
  await page.addInitScript(() => {
    sessionStorage.setItem('playpair.m1.session.v1', 'locale-test-session')
    localStorage.removeItem('playpair.locale.v1')
  })
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== 'http://127.0.0.1:5191') {
      await route.fulfill({ contentType: 'text/css', body: '' })
      return
    }
    if (!url.pathname.startsWith('/api/')) {
      await route.continue()
      return
    }

    const method = request.method()
    const path = url.pathname.slice(4)
    if (path === '/users/me') { await route.fulfill({ json: user }); return }
    if (path === '/trips') { await route.fulfill({ json: { trips: [] } }); return }
    if (path === '/admin/registration-codes') { await route.fulfill({ json: { codes: [{ id: 'code-1', state: 'available', created_by: 'operator', created_at: '2026-10-01T00:00:00Z', expires_at: '2099-10-01T00:00:00Z' }] } }); return }
    if (path === '/admin/ai-config' && method === 'GET') { await route.fulfill({ json: config }); return }
    if (path === '/admin/audit') { await route.fulfill({ json: { events: [] } }); return }
    unexpected.push(method + ' ' + path)
    await route.fulfill({ status: 501, json: { error: 'unmocked_request' } })
  })
  await page.setViewportSize({ width: 320, height: 844 })
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: 'AI usage settings', exact: true })).toBeVisible()
  await expect(page.getByText('Available', { exact: true })).toBeVisible()
  await expect(page.getByRole('article', { name: 'Registration code code-1' })).toBeVisible()
  expect((await page.locator('body').innerText()).replaceAll('简体中文', '')).not.toMatch(/[\u3400-\u9fff]/)
  await mkdir('output/playwright', { recursive: true })
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (width === 1440 || width === 320) {
      await page.screenshot({ path: `output/playwright/locale-admin-${width}.png`, fullPage: true })
    }
  }

  await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN')
  await expect(page.getByRole('heading', { name: 'AI 使用设置', exact: true })).toBeVisible()
  expect(unexpected).toEqual([])
})

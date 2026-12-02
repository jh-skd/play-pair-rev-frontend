import { createHash } from 'node:crypto'
import { test as base, expect, type Route } from '@playwright/test'
import type { components } from '../../src/api/openapi'
import { fulfillMapTile, makePlanning, openChat, tripA as sharedTripA } from './mock-api'

type Schemas = components['schemas']
type Call = { method: string; path: string; body: Record<string, unknown> | null }
const origin = 'http://127.0.0.1:5191'
const member: Schemas['User'] = { id: 'launch-member', email: 'member@example.test', role: 'member', created_at: '2026-10-01T00:00:00Z' }
// Owned by the signed-in member so M1 owner-only planning stays in scope (members read the shared plan instead).
const tripA = { ...sharedTripA, owner_id: member.id }
const config: Schemas['AIConfig'] = { ai_enabled: true, account_daily: 5, global_daily: 50, model_calls: 4, search_calls: 3, pow_mode: 'registration_only', pow_difficulty_bits: 18 }
const code = (id: string, state: Schemas['RegistrationCodeState'] = 'available', expires = '2099-10-01T00:00:00Z'): Schemas['RegistrationCode'] => ({ id, state, created_by: 'operator', created_at: '2026-10-01T00:00:00Z', expires_at: expires, ...(state === 'consumed' ? { used_by: member.id } : {}) })

class LaunchApi {
  user = member
  signedIn = true
  calls: Call[] = []
  unexpected: string[] = []
  config = { ...config }
  codes = [code('available'), code('consumed', 'consumed'), code('revoked', 'revoked'), code('expired', 'available', '2020-01-01T00:00:00Z')]
  handlers = new Map<string, (route: Route, body: Record<string, unknown>) => Promise<void>>()
  count(method: string, path: string) { return this.calls.filter((call) => call.method === method && call.path === path).length }
  async handle(route: Route) {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === 'https://fonts.googleapis.com') { await route.fulfill({ contentType: 'text/css', body: '' }); return }
    if (url.hostname === 'server.arcgisonline.com') { await fulfillMapTile(route); return }
    if (url.origin !== origin) { this.unexpected.push(request.url()); await route.abort(); return }
    if (!url.pathname.startsWith('/api/')) { await route.continue(); return }
    const method = request.method()
    const path = url.pathname.slice(4)
    const body = request.postData() ? request.postDataJSON() as Record<string, unknown> : {}
    this.calls.push({ method, path, body })
    const custom = this.handlers.get(method + ' ' + path)
    if (custom) { await custom(route, body); return }
    if (path === '/users/me') { await route.fulfill({ json: this.user }); return }
    if (path === '/sessions' && method === 'POST') { await route.fulfill({ json: { token: 'launch-token', expires_at: '2099-01-01T00:00:00Z', user: this.user } }); return }
    if (path === '/trips') { await route.fulfill({ json: { trips: [tripA] } }); return }
    if (path === '/trips/trip-a') { await route.fulfill({ json: tripA }); return }
    if (path === '/trips/trip-a/planning') { await route.fulfill({ json: makePlanning(tripA) }); return }
    if (path === '/trips/trip-a/cover') { await route.fulfill({ status: 404, json: { error: 'not_found' } }); return }
    if (path === '/media/images') { await route.fulfill({ json: { images: [] } }); return }
    if (/^\/trips\/[^/]+\/places$/.test(path) && method === 'GET') { await route.fulfill({ json: { places: [] } }); return }
    if (/^\/trips\/[^/]+\/places\/[^/]+$/.test(path) && method === 'PUT') {
      const label = String((body as { label?: string }).label ?? '')
      await route.fulfill({ json: {
        subject_key: path.split('/')[3], label, kind: (body as { kind?: string }).kind ?? 'place', place_id: `osm:W:${label}`,
        name: label, address: '中国 · 杭州', source: 'photon', country_code: 'CN',
        coordinate: { latitude: 30.27, longitude: 120.15 }, precision: 'exact', confirmed: false, resolved_at: '2027-01-01T00:00:00Z',
      } }); return
    }
    if (/^\/trips\/[^/]+\/images$/.test(path) && method === 'GET') { await route.fulfill({ json: { images: [] } }); return }
    if (/^\/trips\/[^/]+\/images\/[^/]+$/.test(path) && method === 'PUT') { await route.fulfill({ status: 404, json: { error: 'not_found' } }); return }
    if (path.startsWith('/admin/') && this.user.role !== 'admin') { await route.fulfill({ status: 403, json: { error: 'forbidden' } }); return }
    if (path === '/admin/registration-codes' && method === 'GET') { await route.fulfill({ json: { codes: this.codes } }); return }
    if (path === '/admin/registration-codes' && method === 'POST') {
      const created = code('new-code')
      this.codes.unshift(created)
      await route.fulfill({ status: 201, json: { ...created, plaintext: 'ONE-TIME-SECRET' } }); return
    }
    if (path.startsWith('/admin/registration-codes/') && method === 'DELETE') {
      this.codes = this.codes.map((item) => item.id === path.split('/').at(-1) ? { ...item, state: 'revoked' } : item)
      await route.fulfill({ status: 204 }); return
    }
    if (path === '/admin/ai-config') {
      if (method === 'PUT') this.config = body as Schemas['AIConfig']
      await route.fulfill({ json: this.config }); return
    }
    if (path === '/admin/audit') { await route.fulfill({ json: { events: [] } }); return }
    if (path === '/places/global') {
      const query = url.searchParams.get('query') ?? ''
      await route.fulfill({ json: { places: [{ id: 'osm:W:1', name: query || '杭州', address: '中国 · 杭州', coordinate: { longitude: 120.15, latitude: 30.27 }, country_code: 'CN', source: 'photon' }] } })
      return
    }
    this.unexpected.push(method + ' ' + path)
    await route.fulfill({ status: 501, json: { error: 'unexpected_mock_request' } })
  }
}

const test = base.extend<{ launch: LaunchApi }>({
  launch: [async ({ context }, use) => {
    const launch = new LaunchApi()
    const errors: string[] = []
    context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))
    await context.addInitScript(() => {
      if (location.origin === 'http://127.0.0.1:5191') {
        sessionStorage.setItem('playpair.m1.session.v1', 'launch-token')
        localStorage.setItem('playpair.locale.v1', 'zh-CN')
      }
    })
    await context.route('**/*', (route) => launch.handle(route))
    await use(launch)
    expect(launch.unexpected).toEqual([])
    expect(errors).toEqual([])
  }, { auto: true }],
})

test('members cannot navigate to admin actions even by direct URL', async ({ page, launch }) => {
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: '没有管理员权限' })).toBeVisible()
  await expect(page.getByRole('link', { name: '管理控制台', exact: true })).toHaveCount(0)
  await page.goto('/settings')
  await expect(page.getByRole('link', { name: /管理中心/ })).toHaveCount(0)
  expect(launch.calls.filter((call) => call.path.startsWith('/admin/'))).toEqual([])
})

test('admin code lifecycle keeps plaintext ephemeral and permits only eligible revocation', async ({ page, launch }) => {
  launch.user = { ...member, role: 'admin' }
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: '注册码', exact: true })).toBeVisible()
  for (const id of ['consumed', 'revoked', 'expired']) await expect(page.getByRole('article', { name: '注册码 ' + id, exact: true }).getByRole('button', { name: '撤销', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '创建注册码', exact: true }).click()
  await expect(page.getByText('ONE-TIME-SECRET', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '已保存，隐藏注册码', exact: true }).click()
  await expect(page.getByText('ONE-TIME-SECRET', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '刷新注册码', exact: true }).click()
  await expect(page.getByText('ONE-TIME-SECRET', { exact: true })).toHaveCount(0)
  await page.getByRole('article', { name: '注册码 available', exact: true }).getByRole('button', { name: '撤销', exact: true }).click()
  await expect(page.getByRole('article', { name: '注册码 available', exact: true }).getByText('已撤销', { exact: true })).toBeVisible()
  expect(launch.count('DELETE', '/admin/registration-codes/available')).toBe(1)
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('ONE-TIME-SECRET')
})

test('revocation conflict preserves the existing registration-code list', async ({ page, launch }) => {
  launch.user = { ...member, role: 'admin' }
  launch.handlers.set('DELETE /admin/registration-codes/available', async (route) => { await route.fulfill({ status: 409, json: { error: 'conflict' } }) })
  await page.goto('/admin')
  await page.getByRole('article', { name: '注册码 available', exact: true }).getByRole('button', { name: '撤销', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText(/变化|冲突|更新/)
  await expect(page.getByRole('article', { name: '注册码 consumed', exact: true })).toBeVisible()
})

test('AI settings round-trip with zero quota and require confirmation before pause', async ({ page, launch }) => {
  launch.user = { ...member, role: 'admin' }
  await page.goto('/admin')
  await page.getByLabel('每账号每日讨论额度', { exact: true }).fill('0')
  await page.getByLabel('全站每日讨论额度', { exact: true }).fill('75')
  await page.getByLabel('单次模型调用上限', { exact: true }).fill('3')
  await page.getByLabel('单次搜索调用上限', { exact: true }).fill('2')
  await page.getByLabel('PoW 模式', { exact: true }).selectOption('all_ai')
  await page.getByLabel('PoW 难度（位）', { exact: true }).fill('19')
  await page.getByLabel('启用 AI 讨论', { exact: true }).uncheck()
  await page.getByRole('button', { name: '保存 AI 设置', exact: true }).click()
  await expect(page.getByRole('alertdialog', { name: '确认暂停 AI' })).toBeVisible()
  expect(launch.count('PUT', '/admin/ai-config')).toBe(0)
  await page.getByRole('button', { name: '取消暂停', exact: true }).click()
  expect(launch.count('PUT', '/admin/ai-config')).toBe(0)
  await page.getByRole('button', { name: '保存 AI 设置', exact: true }).click()
  await page.getByRole('button', { name: '确认暂停并保存', exact: true }).click()
  await expect.poll(() => launch.count('PUT', '/admin/ai-config')).toBe(1)
  expect(launch.config).toEqual({ ai_enabled: false, account_daily: 0, global_daily: 75, model_calls: 3, search_calls: 2, pow_mode: 'all_ai', pow_difficulty_bits: 19 })
  await expect(page.getByLabel('每账号每日讨论额度', { exact: true })).toHaveValue('0')
})

test('model and search hard maxima prevent invalid config submission', async ({ page, launch }) => {
  launch.user = { ...member, role: 'admin' }
  await page.goto('/admin')
  const models = page.getByLabel('单次模型调用上限', { exact: true })
  await models.fill('5')
  await page.getByRole('button', { name: '保存 AI 设置', exact: true }).click()
  expect(launch.count('PUT', '/admin/ai-config')).toBe(0)
  await expect(models).toHaveAttribute('max', '4')
  await models.fill('4')
  const searches = page.getByLabel('单次搜索调用上限', { exact: true })
  await searches.fill('4')
  await page.getByRole('button', { name: '保存 AI 设置', exact: true }).click()
  expect(launch.count('PUT', '/admin/ai-config')).toBe(0)
  await expect(searches).toHaveAttribute('max', '3')
})

test('server-side permission denial removes administrator controls', async ({ page, launch }) => {
  launch.user = { ...member, role: 'admin' }
  launch.handlers.set('GET /admin/registration-codes', async (route) => { await route.fulfill({ status: 403, json: { error: 'forbidden' } }) })
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: '无权访问管理控制台' })).toBeVisible()
  await expect(page.getByRole('button', { name: '创建注册码', exact: true })).toHaveCount(0)
})

function challenge(purpose: 'registration' | 'ai_discussion'): Schemas['PoWChallenge'] {
  return { nonce: 'a'.repeat(64), purpose, difficulty: 4, expires_at: new Date(Date.now() + 300_000).toISOString() }
}
function verifyProof(body: Record<string, unknown>) {
  const proof = body.pow as Schemas['PoWProof']
  expect(proof.nonce).toBe('a'.repeat(64))
  expect(proof.solution).toMatch(/^\d+$/)
  expect(createHash('sha256').update(proof.nonce + proof.solution).digest()[0]).toBeLessThan(16)
}

test('registration retains its code and uses a real worker proof after pow_required', async ({ page, launch }) => {
  launch.handlers.set('POST /users', async (route, body) => {
    if (!body.pow) { await route.fulfill({ status: 403, json: { error: 'pow_required' } }); return }
    verifyProof(body)
    expect(body.registration_code).toBe('INVITE-ONE')
    await route.fulfill({ status: 201, json: member })
  })
  launch.handlers.set('POST /pow/challenges', async (route, body) => {
    expect(body.purpose).toBe('registration')
    await route.fulfill({ json: challenge('registration') })
  })
  await page.addInitScript(() => sessionStorage.clear())
  await page.goto('/login')
  await page.getByRole('tab', { name: '注册账号', exact: true }).click()
  await page.getByLabel('邮箱', { exact: true }).fill(member.email)
  await page.getByLabel('密码', { exact: true }).fill('test-password-123')
  await page.getByLabel('注册码', { exact: true }).fill('INVITE-ONE')
  await page.getByRole('button', { name: '注册并开始', exact: false }).click()
  await expect(page.getByRole('navigation', { name: '主导航' })).toBeVisible()
  expect(launch.count('POST', '/pow/challenges')).toBe(1)
  expect(launch.count('POST', '/users')).toBe(2)
})

test('AI discussion satisfies a challenge and preserves revision/message payload', async ({ page, launch }) => {
  launch.handlers.set('POST /trips/trip-a/messages', async (route, body) => {
    if (!body.pow) { await route.fulfill({ status: 403, json: { error: 'pow_required' } }); return }
    verifyProof(body)
    expect(body.revision).toBe(1)
    expect(body.message).toBe('安排轻松一点')
    await route.fulfill({ json: makePlanning(tripA, { revision: 2 }) })
  })
  launch.handlers.set('POST /pow/challenges', async (route, body) => {
    expect(body.purpose).toBe('ai_discussion')
    expect(route.request().headers().authorization).toBe('Bearer launch-token')
    await route.fulfill({ json: challenge('ai_discussion') })
  })
  await page.goto('/trips/trip-a')
  await openChat(page)
  await page.getByRole('textbox', { name: '继续讨论群聊' }).fill('安排轻松一点')
  await page.getByRole('button', { name: '发送消息' }).click()
  await expect(page.getByRole('textbox', { name: '继续讨论群聊' })).toHaveValue('')
  await expect.poll(() => launch.count('POST', '/trips/trip-a/messages')).toBe(2)
  await expect(page.getByRole('article', { name: '待确认的消息' })).toHaveCount(0)
})

for (const error of [{ code: 'pow_invalid', status: 400, text: /校验.*失效|校验.*失败|校验.*无效/ }, { code: 'quota_exceeded', status: 429, text: /额度/ }, { code: 'ai_disabled', status: 503, text: /暂停|关闭/ }]) {
  test(error.code + ' gives actionable feedback and keeps the discussion draft', async ({ page, launch }) => {
    launch.handlers.set('POST /trips/trip-a/messages', async (route) => { await route.fulfill({ status: error.status, json: { error: error.code } }) })
    launch.handlers.set('POST /pow/challenges', async (route) => { await route.fulfill({ json: challenge('ai_discussion') }) })
    await page.goto('/trips/trip-a')
  await openChat(page)
    const composer = page.getByRole('textbox', { name: '继续讨论群聊' })
    await composer.fill('不要丢失这条消息')
    await page.getByRole('button', { name: '发送消息' }).click()
    await expect(page.getByRole('alert').first()).toContainText(error.text)
    await expect(composer).toHaveValue('不要丢失这条消息')
    expect(launch.count('POST', '/trips/trip-a/messages')).toBe(error.code === 'pow_invalid' ? 3 : 1)
    await page.getByRole('button', { name: '查看完整计划与建议' }).click()
    await expect(page.getByRole('heading', { name: '杭州两日出行', exact: true })).toBeVisible()
  })
}


test('long-running PoW stays cancellable without posting or losing the draft', async ({ page, launch }) => {
  launch.handlers.set('POST /trips/trip-a/messages', async (route) => { await route.fulfill({ status: 403, json: { error: 'pow_required' } }) })
  launch.handlers.set('POST /pow/challenges', async (route) => { await route.fulfill({ json: { ...challenge('ai_discussion'), difficulty: 64 } }) })
  await page.goto('/trips/trip-a')
  await openChat(page)
  const composer = page.getByRole('textbox', { name: '继续讨论群聊' })
  await composer.fill('取消后保留')
  await page.getByRole('button', { name: '发送消息' }).click()
  await expect(page.getByRole('button', { name: '取消校验', exact: true })).toBeVisible()
  await composer.fill('校验期间仍能输入')
  await page.getByRole('button', { name: '取消校验', exact: true }).click()
  await expect(page.getByRole('button', { name: '取消校验', exact: true })).toHaveCount(0)
  await expect(composer).toHaveValue('校验期间仍能输入')
  await expect(page.getByRole('button', { name: '发送消息' })).toBeEnabled()
  expect(launch.count('POST', '/trips/trip-a/messages')).toBe(1)
})

test('expired challenges are refreshed before a proof is submitted', async ({ page, launch }) => {
  launch.handlers.set('POST /trips/trip-a/messages', async (route, body) => {
    if (!body.pow) { await route.fulfill({ status: 403, json: { error: 'pow_required' } }); return }
    verifyProof(body)
    await route.fulfill({ json: makePlanning(tripA, { revision: 2 }) })
  })
  launch.handlers.set('POST /pow/challenges', async (route) => {
    const count = launch.count('POST', '/pow/challenges')
    await route.fulfill({ json: { ...challenge('ai_discussion'), ...(count === 1 ? { expires_at: '2020-01-01T00:00:00Z' } : {}) } })
  })
  await page.goto('/trips/trip-a')
  await openChat(page)
  await page.getByRole('textbox', { name: '继续讨论群聊' }).fill('刷新校验')
  await page.getByRole('button', { name: '发送消息' }).click()
  await expect(page.getByRole('textbox', { name: '继续讨论群聊' })).toHaveValue('')
  await expect.poll(() => launch.count('POST', '/pow/challenges')).toBe(2)
  await expect.poll(() => launch.count('POST', '/trips/trip-a/messages')).toBe(2)
  await expect(page.getByRole('article', { name: '待确认的消息' })).toHaveCount(0)
})

for (const width of [1440, 390, 320]) {
  test('admin and registration layouts have no horizontal overflow at ' + width + 'px', async ({ page, launch }) => {
    launch.user = { ...member, role: 'admin' }
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/admin')
    await expect(page.getByRole('heading', { name: 'AI 使用设置', exact: true })).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: 'output/playwright/launch-admin-' + width + '.png', fullPage: true })
    await page.addInitScript(() => sessionStorage.clear())
    await page.goto('/login')
    await page.getByRole('tab', { name: '注册账号', exact: true }).click()
    await expect(page.getByLabel('注册码', { exact: true })).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: 'output/playwright/launch-register-' + width + '.png', fullPage: true })
  })
}

test('cancelling a pending challenge request releases the UI before the server responds', async ({ page, launch }) => {
  let receive!: (route: Route) => void
  const requested = new Promise<Route>((resolve) => { receive = resolve })
  launch.handlers.set('POST /trips/trip-a/messages', async (route) => { await route.fulfill({ status: 403, json: { error: 'pow_required' } }) })
  launch.handlers.set('POST /pow/challenges', async (route) => { receive(route) })
  await page.goto('/trips/trip-a')
  await openChat(page)
  const composer = page.getByRole('textbox', { name: '继续讨论群聊' })
  await composer.fill('取消等待校验请求')
  await page.getByRole('button', { name: '发送消息' }).click()
  const pending = await requested
  await page.getByRole('button', { name: '取消校验', exact: true }).click()
  // The HTTP response remains held: cancellation must not depend on the server finishing.
  await expect(page.getByRole('button', { name: '取消校验', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '发送消息' })).toBeEnabled()
  await expect(composer).toHaveValue('取消等待校验请求')
  expect(launch.count('POST', '/trips/trip-a/messages')).toBe(1)
  await pending.fulfill({ json: challenge('ai_discussion') })
})

test('successful registration followed by login failure retries login without consuming the code twice', async ({ page, launch }) => {
  launch.handlers.set('POST /users', async (route) => { await route.fulfill({ status: 201, json: member }) })
  launch.handlers.set('POST /sessions', async (route) => {
    if (launch.count('POST', '/sessions') === 1) { await route.fulfill({ status: 503, json: { error: 'internal_server_error' } }); return }
    await route.fulfill({ json: { token: 'new-session', expires_at: '2099-01-01T00:00:00Z', user: member } })
  })
  await page.addInitScript(() => sessionStorage.clear())
  await page.goto('/login')
  await page.getByRole('tab', { name: '注册账号', exact: true }).click()
  await page.getByLabel('邮箱', { exact: true }).fill(member.email)
  await page.getByLabel('密码', { exact: true }).fill('test-password-123')
  await page.getByLabel('注册码', { exact: true }).fill('SINGLE-USE')
  await page.getByRole('button', { name: '注册并开始', exact: false }).click()
  await expect(page.getByRole('alert')).toContainText('账号已创建，请直接登录')
  await expect(page.getByLabel('注册码', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('邮箱', { exact: true })).toHaveValue(member.email)
  await expect(page.getByLabel('密码', { exact: true })).toHaveValue('test-password-123')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.getByRole('navigation', { name: '主导航' })).toBeVisible()
  expect(launch.count('POST', '/users')).toBe(1)
  expect(launch.count('POST', '/sessions')).toBe(2)
})

for (const status of [200, 401]) {
  test('a stale account-A list refresh (' + status + ') cannot replace account-B state', async ({ page, launch }) => {
    let receive!: (route: Route) => void
    const requested = new Promise<Route>((resolve) => { receive = resolve })
    const userB = { ...member, id: 'user-b', email: 'b@example.test' }
    const tripB = { ...tripA, id: 'b-private-trip', owner_id: userB.id, idea: 'B 的私有出行' }
    launch.handlers.set('GET /trips', async (route) => {
      const authorization = route.request().headers().authorization
      if (authorization === 'Bearer account-b-token') { await route.fulfill({ json: { trips: [tripB] } }); return }
      if (launch.count('GET', '/trips') === 1) { await route.fulfill({ json: { trips: [tripA] } }); return }
      receive(route)
    })
    launch.handlers.set('DELETE /sessions/current', async (route) => { await route.fulfill({ status: 204 }) })
    launch.handlers.set('POST /sessions', async (route) => { await route.fulfill({ json: { token: 'account-b-token', expires_at: '2099-01-01T00:00:00Z', user: userB } }) })
    await page.goto('/chats')
    await page.getByRole('button', { name: '刷新列表', exact: true }).click()
    const pending = await requested
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await page.getByLabel('邮箱', { exact: true }).fill(userB.email)
    await page.getByLabel('密码', { exact: true }).fill('test-password-123')
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '聊天', exact: true }).click()
    await expect(page.getByRole('navigation', { name: '我的群聊' })).toContainText(tripB.idea)
    const response = page.waitForResponse((item) => item.request() === pending.request())
    await pending.fulfill({ status, json: status === 200 ? { trips: [tripA] } : { error: 'unauthenticated' } })
    await (await response).finished()
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    await expect(page.getByRole('navigation', { name: '我的群聊' })).toContainText(tripB.idea)
    await expect(page.getByRole('navigation', { name: '我的群聊' })).not.toContainText(tripA.idea)
    expect(await page.evaluate(() => sessionStorage.getItem('playpair.m1.session.v1'))).toBe('account-b-token')
    await expect(page.getByRole('button', { name: '退出登录', exact: true })).toBeVisible()
  })
}

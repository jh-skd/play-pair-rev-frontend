import { expect, makeDraft, makePlanning, openTrip, test, tripA, tripB, type MockApi } from './mock-api'

function seedHokkaido(mockApi: MockApi) {
  const plan = makeDraft('北海道')
  plan.title = '北海道雪国温泉11日（2人·2027冬）草稿'
  plan.timezone = 'Asia/Tokyo'
  plan.start_date = '2027-01-24'
  plan.end_date = '2027-02-03'
  plan.destinations = ['北海道', '札幌']
  plan.activities = [
    { start: '2027-01-25T09:00:00+09:00', end: '2027-01-25T11:00:00+09:00', location: '札幌・二条市场（中央区）', description: '逛市场。', transport: '步行' },
    { start: '2027-01-26T09:00:00+09:00', end: '2027-01-26T13:00:00+09:00', location: '小樽（运河、堺町通）', description: '半日散步。', transport: 'JR' },
    { start: '2027-01-27T10:00:00+09:00', end: '2027-01-27T15:00:00+09:00', location: '登别温泉', description: '泡温泉。', transport: 'JR' },
  ]
  plan.sources = [
    {
      url: 'https://www.snowfes.com/sites/odori/', title: '大通会場 - さっぽろ雪まつり',
      excerpt: '# 大通会場\n札幌の冬を代表するイベント。', retrieved_at: '2026-11-14T03:31:09Z',
    },
    {
      url: 'https://www.callcenter.city.sapporo.jp/sapporo/cc/web/knowledge1448.html', title: 'さっぽろ雪まつりについて知りたい',
      excerpt: '開催期間と観賞時間についての公式案内。', retrieved_at: '2026-11-14T03:31:09Z',
    },
  ]
  mockApi.states.set(tripA.id, makePlanning(tripA, { draft: plan, problems: [] }))
}

function seedGuangzhou(mockApi: MockApi) {
  const plan = makeDraft('广州')
  plan.title = '广州周末'
  plan.start_date = '2027-04-02'
  plan.end_date = '2027-04-04'
  plan.destinations = ['广州']
  plan.activities = [
    { start: '2027-04-02T09:00:00+08:00', end: '2027-04-02T11:00:00+08:00', location: '广州塔', description: '登塔。', transport: '地铁' },
    { start: '2027-04-03T09:00:00+08:00', end: '2027-04-03T11:00:00+08:00', location: '沙面', description: '散步。', transport: '地铁' },
  ]
  plan.sources = [{
    url: 'https://mallwap.cantontower.com/park/detail?parkId=193744162363891714', title: '广州塔',
    excerpt: '广州塔官方购票与景点信息。', retrieved_at: '2026-11-14T02:44:05Z',
  }]
  mockApi.states.set(tripB.id, makePlanning(tripB, { draft: plan, problems: [] }))
}

test('inspiration follows the Hokkaido trip and never leaks into Guangzhou', async ({ page, mockApi }) => {
  seedHokkaido(mockApi)
  seedGuangzhou(mockApi)
  await openTrip(page)
  const tools = page.getByRole('complementary', { name: '出行规划工具' })

  await expect(tools.getByRole('button', { name: '灵感', exact: true })).toBeVisible()
  await tools.getByRole('button', { name: '灵感', exact: true }).click()

  await expect(tools.getByText('旅行灵感', { exact: true })).toBeVisible()
  await expect(tools.getByText('冬季 · 北海道 / 札幌', { exact: true })).toBeVisible()
  await expect(tools.getByRole('link', { name: /北海道 冬季玩法/ })).toHaveAttribute('href', /xiaohongshu\.com\/search_result\?keyword=/)
  await expect(tools.getByRole('link', { name: /札幌 冬季玩法/ })).toBeVisible()
  await expect(tools.getByRole('link', { name: /小樽 半日路线/ })).toBeVisible()
  await expect(tools.getByRole('link', { name: /登别温泉 半日路线/ })).toBeVisible()

  const official = tools.getByRole('article').filter({ hasText: '大通会場 - さっぽろ雪まつり' })
  await expect(official).toBeVisible()
  await expect(official.locator('.trip-inspiration-meta > span')).toHaveText('snowfes.com')
  const officialCover = official.locator('.trip-inspiration-source-cover')
  await expect(officialCover).toContainText('网页攻略')
  await expect(officialCover).toContainText('snowfes.com')
  await expect(official.getByRole('link', { name: '查看原文' })).toHaveAttribute('href', 'https://www.snowfes.com/sites/odori/')
  await expect(official.getByRole('link', { name: '大通会場 - さっぽろ雪まつり' })).toHaveAttribute('target', '_blank')

  await tools.getByRole('button', { name: '添加灵感' }).click()
  await tools.getByRole('textbox', { name: '标题' }).fill('小樽半日路线（测试收藏）')
  await tools.getByRole('textbox', { name: '原文链接' }).fill('https://www.xiaohongshu.com/explore/test-note-hokkaido')
  await tools.getByRole('button', { name: '保存' }).click()

  const savedCard = tools.getByRole('article').filter({ hasText: '小樽半日路线（测试收藏）' })
  await expect(savedCard.locator('.trip-inspiration-meta > span')).toHaveText('小红书')
  const savedCover = savedCard.locator('.trip-inspiration-source-cover')
  await expect(savedCover).toContainText('小红书')
  await expect(savedCover).toHaveCSS('background-color', 'rgb(255, 36, 66)')
  await expect(savedCard.getByRole('link', { name: '查看原文' })).toHaveAttribute('href', 'https://www.xiaohongshu.com/explore/test-note-hokkaido')

  const composer = page.getByRole('textbox', { name: '继续讨论群聊' })
  await composer.fill('我想先保留自己的想法')
  await savedCard.getByRole('button', { name: '作为修改参考' }).click()
  await expect(composer).toBeVisible()
  await expect(composer).toHaveValue(/我想先保留自己的想法/)
  await expect(composer).toHaveValue(/小樽半日路线（测试收藏）/)
  await expect(composer).toHaveValue(/https:\/\/www\.xiaohongshu\.com\/explore\/test-note-hokkaido/)
  expect(mockApi.count('POST', '/trips/trip-a/messages')).toBe(0)

  await openTrip(page, tripB)
  const guangzhouTools = page.getByRole('complementary', { name: '出行规划工具' })
  await guangzhouTools.getByRole('button', { name: '灵感', exact: true }).click()
  await expect(guangzhouTools.getByText('春季 · 广州', { exact: true })).toBeVisible()
  await expect(guangzhouTools.getByRole('link', { name: /广州 春季玩法/ })).toBeVisible()
  await expect(guangzhouTools.getByText('广州塔', { exact: true }).first()).toBeVisible()
  await expect(guangzhouTools.getByText('大通会場 - さっぽろ雪まつり')).toHaveCount(0)
  await expect(guangzhouTools.getByText('小樽半日路线（测试收藏）')).toHaveCount(0)
})

import type { PlanDraft } from '../../src/domain'
import { examplePlan, expect, test } from './negotiation-fixture'

test('an inspiration reference pre-fills the plan change request without submitting', async ({ page, negotiation }) => {
  const plan: PlanDraft = examplePlan('Hokkaido winter draft')
  plan.timezone = 'Asia/Tokyo'
  plan.start_date = '2027-01-24'
  plan.end_date = '2027-02-03'
  plan.destinations = ['Hokkaido', 'Sapporo']
  plan.activities = [
    { start: '2027-01-25T09:00:00+09:00', end: '2027-01-25T11:00:00+09:00', location: 'Sapporo Nijo Market', description: 'Market breakfast.', transport: 'Walk' },
    { start: '2027-01-26T09:00:00+09:00', end: '2027-01-26T13:00:00+09:00', location: 'Otaru', description: 'Canal walk.', transport: 'JR' },
  ]
  plan.sources = [
    {
      url: 'https://www.snowfes.com/sites/odori/',
      title: '大通会場 - さっぽろ雪まつり',
      excerpt: '札幌の冬を代表するイベント。',
      retrieved_at: '2026-11-14T03:31:09Z',
    },
    {
      url: 'https://www.callcenter.city.sapporo.jp/sapporo/cc/web/knowledge1448.html',
      title: 'さっぽろ雪まつりについて知りたい',
      excerpt: '開催期間と観賞時間についての公式案内。',
      retrieved_at: '2026-11-14T03:31:09Z',
    },
  ]
  negotiation.shared.get('trip-a')!.plan = plan
  negotiation.snapshots.get('trip-a')!.current_plan = plan

  await page.goto('/trips/trip-a')
  const tools = page.getByRole('complementary', { name: 'Trip planning tools' })
  await tools.getByRole('button', { name: 'Inspiration', exact: true }).click()

  const card = tools.getByRole('article').filter({ hasText: '大通会場 - さっぽろ雪まつり' })
  await card.getByRole('button', { name: 'Use as edit reference', exact: true }).click()

  const workspace = page.getByRole('region', { name: 'Shared negotiation', exact: true })
  const instruction = workspace.getByRole('textbox', { name: 'Describe the change you want', exact: true })
  await expect(instruction).toHaveValue(/大通会場 - さっぽろ雪まつり/)
  await expect(instruction).toHaveValue(/https:\/\/www\.snowfes\.com\/sites\/odori\//)
  await expect(instruction).toBeFocused()

  const second = tools.getByRole('article').filter({ hasText: 'さっぽろ雪まつりについて知りたい' })
  await second.getByRole('button', { name: 'Use as edit reference', exact: true }).click()
  await expect(instruction).toHaveValue(/さっぽろ雪まつりについて知りたい/)
  await expect(instruction).toHaveValue(/knowledge1448\.html/)
  await expect(instruction).toBeFocused()
  expect(negotiation.count('POST', '/trips/trip-a/assistant/plan')).toBe(0)
})

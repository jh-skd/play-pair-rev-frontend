import { describe, expect, it } from 'vitest'
import type { PlanDraft } from '../../domain'
import {
  inspirationBrand, inspirationPlatform, loadSavedInspiration, planSourceCards, saveSavedInspiration,
  searchIdeas, seasonLabel, tripPlaces, tripSeason, type SavedInspiration,
} from './trip-inspiration'

function plan(overrides: Partial<PlanDraft> = {}): PlanDraft {
  return {
    title: '测试行程', timezone: 'Asia/Tokyo', start_date: '2027-01-24', end_date: '2027-02-03',
    participants: 2, destinations: ['北海道', '札幌'], requirements: [],
    constraints: { earliest_date: '2027-01-24', latest_date: '2027-02-03', max_budget_minor: null, required_destinations: [] },
    unresolved: [],
    activities: [
      { start: '2027-01-25T09:00:00+09:00', end: '2027-01-25T11:00:00+09:00', location: '札幌・二条市场（中央区）', description: '', transport: '步行' },
      { start: '2027-01-26T09:00:00+09:00', end: '2027-01-26T13:00:00+09:00', location: '小樽（运河、堺町通）', description: '', transport: 'JR' },
      { start: '2027-01-27T10:00:00+09:00', end: '2027-01-27T15:00:00+09:00', location: '登别温泉', description: '', transport: 'JR' },
      { start: '2027-01-24T08:00:00+09:00', end: '2027-01-24T12:00:00+09:00', location: '上海浦东 → 新千岁机场', description: '', transport: '航班' },
    ],
    budget: { currency: 'CNY', total_minor: 0, items: [] },
    lodging_needed: false, lodging: [], assumptions: [], facts: [],
    sources: [],
    ...overrides,
  }
}

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  }
}

function saved(id: string, url: string, cover_url?: string): SavedInspiration {
  return { id, title: `收藏 ${id}`, url, ...(cover_url ? { cover_url } : {}), added_at: '2026-11-14T00:00:00Z' }
}

describe('trip inspiration context', () => {
  it('matches the trip season from the start date', () => {
    expect(tripSeason('2027-01-24')).toBe('winter')
    expect(tripSeason('2027-03-01')).toBe('spring')
    expect(tripSeason('2027-07-01')).toBe('summer')
    expect(tripSeason('2027-10-01')).toBe('autumn')
    expect(tripSeason('')).toBe('unknown')
  })

  it('keeps destination and planned stops, without transport entries or addresses', () => {
    expect(tripPlaces(plan())).toEqual({
      destinations: ['北海道', '札幌'],
      stops: ['札幌・二条市场', '小樽', '登别温泉'],
    })
  })

  it('localizes season labels in both English and Chinese', () => {
    expect(seasonLabel('winter')).toBe('Winter')
    expect(seasonLabel('spring', 'en')).toBe('Spring')
    expect(seasonLabel('winter', 'zh-CN')).toBe('冬季')
    expect(seasonLabel('unknown')).toBe('')
  })

  it('builds searches from destination, season and stops in both locales, without leaking another trip', () => {
    const hokkaidoEn = searchIdeas(plan()).map((idea) => idea.label)
    expect(hokkaidoEn).toContain('北海道 winter things to do')
    expect(hokkaidoEn).toContain('札幌 winter things to do')
    expect(hokkaidoEn).toContain('北海道 travel guide')
    expect(hokkaidoEn).toContain('小樽 half-day route')
    expect(hokkaidoEn).toContain('登别温泉 half-day route')

    const hokkaido = searchIdeas(plan(), 'zh-CN').map((idea) => idea.label)
    expect(hokkaido).toContain('北海道 冬季玩法')
    expect(hokkaido).toContain('札幌 冬季玩法')
    expect(hokkaido).toContain('北海道 攻略')
    expect(hokkaido).toContain('小樽 半日路线')
    expect(hokkaido).toContain('登别温泉 半日路线')

    const guangzhou = searchIdeas(plan({
      start_date: '2027-04-02', end_date: '2027-04-04', destinations: ['广州'],
      activities: [{ start: '2027-04-02T09:00:00+08:00', end: '2027-04-02T11:00:00+08:00', location: '广州塔', description: '', transport: '地铁' }],
    }), 'zh-CN').map((idea) => idea.label)
    expect(guangzhou).toContain('广州 春季玩法')
    expect(guangzhou.join(' ')).not.toContain('北海道')
    expect(guangzhou.join(' ')).not.toContain('小樽')

    const guangzhouEn = searchIdeas(plan({
      start_date: '2027-04-02', end_date: '2027-04-04', destinations: ['Guangzhou'],
      activities: [{ start: '2027-04-02T09:00:00+08:00', end: '2027-04-02T11:00:00+08:00', location: 'Canton Tower', description: '', transport: 'Metro' }],
    }), 'en').map((idea) => idea.label)
    expect(guangzhouEn).toContain('Guangzhou spring things to do')
    expect(guangzhouEn).toContain('Guangzhou travel guide')
    expect(guangzhouEn).toContain('Canton Tower half-day route')
  })

  it('labels known platforms in both locales and falls back to the hostname', () => {
    expect(inspirationPlatform('https://www.xiaohongshu.com/explore/abc')).toBe('Xiaohongshu')
    expect(inspirationPlatform('https://www.xiaohongshu.com/explore/abc', 'zh-CN')).toBe('小红书')
    expect(inspirationPlatform('https://in.trip.com/moments/detail/1')).toBe('Trip.com')
    expect(inspirationPlatform('https://www.snowfes.com/sites/odori/')).toBe('snowfes.com')
    expect(inspirationPlatform('not a url')).toBe('')
  })

  it('builds a branded source cover in both locales when the post has no image', () => {
    expect(inspirationBrand('https://www.xiaohongshu.com/explore/abc')).toMatchObject({
      key: 'xiaohongshu', label: 'Xiaohongshu', background: '#ff2442', foreground: '#fff7f5',
    })
    expect(inspirationBrand('https://www.xiaohongshu.com/explore/abc', 'zh-CN')).toMatchObject({
      key: 'xiaohongshu', label: '小红书', background: '#ff2442', foreground: '#fff7f5',
    })
    expect(inspirationBrand('https://www.dianping.com/shop/1')).toMatchObject({ key: 'dianping', label: 'Dianping' })
    expect(inspirationBrand('https://www.dianping.com/shop/1', 'zh-CN')).toMatchObject({ key: 'dianping', label: '大众点评' })
    const unknown = inspirationBrand('https://luggagent.com/zh-CN/travel-guide/1')
    expect(unknown).toMatchObject({ key: 'web', label: 'Web guide', site: 'luggagent.com' })
    expect(inspirationBrand('https://luggagent.com/zh-CN/travel-guide/1', 'zh-CN')).toMatchObject({ key: 'web', label: '网页攻略', site: 'luggagent.com' })
    expect(inspirationBrand('https://luggagent.com/other').background).toBe(unknown.background)
    expect(inspirationBrand('not a url')).toMatchObject({ key: 'web', label: 'Web guide', site: 'Web guide' })
    expect(inspirationBrand('not a url', 'zh-CN')).toMatchObject({ key: 'web', label: '网页攻略', site: '网页攻略' })
  })
})

describe('trip inspiration sources', () => {
  it('maps only real, titled and deduplicated plan sources', () => {
    const cards = planSourceCards(plan({
      sources: [
        { url: 'https://www.snowfes.com/sites/odori/', title: '大通会場 - さっぽろ雪まつり', excerpt: '# 大通会場\n- トップページ', retrieved_at: '2026-11-14T00:00:00Z' },
        { url: 'https://www.snowfes.com/sites/odori/#map', title: '重复的大通会场', excerpt: 'duplicate', retrieved_at: '2026-11-14T00:00:00Z' },
        { url: 'not-a-url', title: '无效链接', excerpt: '', retrieved_at: '2026-11-14T00:00:00Z' },
        { url: 'https://example.test/no-title', title: '   ', excerpt: '', retrieved_at: '2026-11-14T00:00:00Z' },
        { url: 'https://luggagent.com/zh-CN/travel-guide/universal-studios-japan-guide', title: '日本环球影城攻略', excerpt: '门票与交通', retrieved_at: '2026-11-14T00:00:00Z' },
      ],
    }))
    expect(cards).toHaveLength(2)
    expect(cards[0]).toMatchObject({ title: '大通会場 - さっぽろ雪まつり', platform: 'snowfes.com', excerpt: '大通会場 - トップページ' })
    expect(cards[1].platform).toBe('luggagent.com')
  })

  it('lets a manually saved link replace the same automatic source', () => {
    const manual = saved('1', 'https://www.snowfes.com/sites/odori/', 'https://example.test/cover.jpg')
    const cards = planSourceCards(plan({
      sources: [{ url: 'https://www.snowfes.com/sites/odori/', title: '自动标题', excerpt: '', retrieved_at: '2026-11-14T00:00:00Z' }],
    }), [manual])
    expect(cards).toEqual([])
  })
})

describe('saved trip inspiration', () => {
  it('isolates saved links by trip and keeps covers', () => {
    const storage = memoryStorage()
    saveSavedInspiration('trip-hokkaido', [saved('1', 'https://www.xiaohongshu.com/explore/abc', 'https://example.test/cover.jpg')], storage)
    saveSavedInspiration('trip-guangzhou', [saved('2', 'https://www.xiaohongshu.com/explore/def')], storage)
    expect(loadSavedInspiration('trip-hokkaido', storage)).toHaveLength(1)
    expect(loadSavedInspiration('trip-hokkaido', storage)[0].cover_url).toBe('https://example.test/cover.jpg')
    expect(loadSavedInspiration('trip-guangzhou', storage)[0].url).toContain('/def')
    expect(loadSavedInspiration('trip-other', storage)).toEqual([])
  })

  it('drops corrupt entries without failing the whole list', () => {
    const storage = memoryStorage()
    storage.setItem('playpair.trip-inspiration.v1', JSON.stringify({
      'trip-a': [
        { id: '1', title: '正常', url: 'https://example.test/a', added_at: '' },
        { id: '2', title: '', url: 'https://example.test/b', added_at: '' },
        { id: '3', title: '没有链接', url: 'javascript:alert(1)', added_at: '' },
        { id: '4', title: '坏封面', url: 'https://example.test/c', cover_url: 'javascript:alert(1)', added_at: '' },
      ],
      'trip-b': 'wrong',
    }))
    expect(loadSavedInspiration('trip-a', storage).map((item) => item.id)).toEqual(['1', '4'])
    expect(loadSavedInspiration('trip-a', storage)[1].cover_url).toBeUndefined()
    expect(loadSavedInspiration('trip-b', storage)).toEqual([])

    const corrupt = memoryStorage()
    corrupt.setItem('playpair.trip-inspiration.v1', '{not json')
    expect(loadSavedInspiration('trip-a', corrupt)).toEqual([])
  })

  it('removes the trip entry when no saved links remain', () => {
    const storage = memoryStorage()
    saveSavedInspiration('trip-a', [saved('1', 'https://example.test/a')], storage)
    saveSavedInspiration('trip-a', [], storage)
    expect(loadSavedInspiration('trip-a', storage)).toEqual([])
  })
})

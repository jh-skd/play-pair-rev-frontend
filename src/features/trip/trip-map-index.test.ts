import { describe, expect, it } from 'vitest'
import type { PlanDraft } from '../../domain'
import { mapSubjects, precisionOf, subjectHash } from './trip-map-index'

const draft = (locations: string[], destinations = ['郴州']): PlanDraft => ({
  title: 'test', destinations, start_date: '2026-12-05', end_date: '2026-12-06', timezone: 'Asia/Shanghai',
  participants: 1, currency: 'CNY', activities: locations.map((location, index) => ({
    start: `2026-12-05T0${8 + index}:00:00+08:00`, end: `2026-12-05T0${9 + index}:00:00+08:00`,
    location, description: '', transport: '',
  })),
  lodging: [], requirements: [], unresolved: [], facts: [], sources: [], assumptions: [], budget: { currency: 'CNY', items: [], total_minor: 0 },
} as unknown as PlanDraft)

describe('trip map subjects', () => {
  it('keeps a named island at the start of a compound row but does not double count a bilingual museum', () => {
    const s = mapSubjects(draft(['Shamian Island, Canton Customs, Yanjiang West Road', 'Chen Clan Academy (Guangdong Folk Art Museum)', 'Near the hotel'], ['Guangzhou', 'Shamian Island', 'Chen Clan Academy']))
    expect(s.filter(p => p.activityIndex === 0).map(p => p.label)).toEqual(['Shamian Island','Canton Customs','Yanjiang West Road'])
    expect(s.filter(p => p.activityIndex === 1)).toHaveLength(1)
    expect(s.at(-1)?.kind).toBe('generic')
  })
  it('splits each transit row into independent endpoints', () => {
    const subjects = mapSubjects(draft(['佛山站 → 郴州西站']))
    expect(subjects.map((subject) => [subject.label, subject.kind])).toEqual([
      ['佛山站', 'transit'],
      ['郴州西站', 'transit'],
    ])
  })

  it('splits a compound stop into its named places and keeps the city as context', () => {
    const subjects = mapSubjects(draft(['札幌・二条市场、大通公园、札幌电视塔'], ['日本', '北海道', '札幌']))
    expect(subjects.map((subject) => subject.label)).toEqual(['二条市场', '大通公园', '札幌电视塔'])
    expect(subjects.every((subject) => subject.city === '札幌')).toBe(true)
  })

  it('uses the leading city of a parenthetical stop for all of its places', () => {
    const subjects = mapSubjects(draft(['小樽（运河、堺町通、音乐盒堂）'], ['日本', '北海道', '小樽']))
    expect(subjects.map((subject) => subject.label)).toEqual(['运河', '堺町通', '音乐盒堂'])
    expect(subjects.every((subject) => subject.city === '小樽')).toBe(true)
  })

  it('drops generic onsen streets but keeps the named attraction', () => {
    const subjects = mapSubjects(draft(['登别地狱谷、温泉街'], ['日本', '北海道', '登别']))
    expect(subjects.map((subject) => subject.label)).toEqual(['登别地狱谷'])
  })

  it('keeps every leg of a multi-airport transit row', () => {
    const subjects = mapSubjects(draft(['上海浦东 → 新千岁机场（CTS）→ 札幌站前酒店'], ['日本', '北海道', '札幌']))
    expect(subjects.map((subject) => [subject.label, subject.kind])).toEqual([
      ['上海浦东', 'transit'],
      ['新千岁机场', 'transit'],
      ['札幌站前酒店', 'generic'],
    ])
  })

  it('splits a plus-separated row and drops the lodging half', () => {
    const subjects = mapSubjects(draft(['金榜上街 + 酒店休息'], ['佛山顺德大良']))
    expect(subjects.map((subject) => subject.label)).toEqual(['金榜上街'])
  })

  it('keeps unnamed meals out of geocoding', () => {
    const subjects = mapSubjects(draft(['东江镇本地餐馆']))
    expect(subjects[0]).toMatchObject({ label: '东江镇本地餐馆', kind: 'generic' })
  })

  it('reuses the key while a stop is unchanged and changes it when the place changes', () => {
    const first = mapSubjects(draft(['清晖园']))[0]
    const same = mapSubjects(draft(['清晖园']))[0]
    const changed = mapSubjects(draft(['逢简水乡']))[0]
    expect(first.key).toBe(same.key)
    expect(first.fingerprint).toBe(same.fingerprint)
    expect(changed.key).not.toBe(first.key)
  })

  it('changes the fingerprint when the destination context changes', () => {
    const shunde = mapSubjects(draft(['清晖园'], ['佛山顺德大良']))[0]
    const chenzhou = mapSubjects(draft(['清晖园'], ['郴州']))[0]
    expect(shunde.fingerprint).not.toBe(chenzhou.fingerprint)
  })

  it('never reports a missing point as exact', () => {
    expect(precisionOf(undefined, 'place')).toBe('unresolved')
    expect(precisionOf(undefined, 'generic')).toBe('generic')
  })

  it('hashes to a server-safe opaque key', () => {
    expect(subjectHash('佛山站')).toMatch(/^[0-9a-f]{1,16}$/)
  })
})

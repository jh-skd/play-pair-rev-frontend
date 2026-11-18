import { describe, expect, it } from 'vitest'
import type { PlanActivity, PlanDraft } from '../../domain'
import {
  adjustInstruction, continuationInstruction, instructionTarget, isDecisionFollowUp, matchActivities,
  replacementInstruction, replacementTarget,
} from './plan-intent'

const activity = (location: string, start: string, end: string): PlanActivity => ({
  location, start, end, transport: '地铁', description: `${location} visit`,
})

const plan = (activities: PlanActivity[]): PlanDraft => ({
  title: '北海道雪国温泉11日', timezone: 'Asia/Tokyo', start_date: '2027-01-24', end_date: '2027-02-03', participants: 2,
  destinations: ['北海道', '札幌'], requirements: [],
  constraints: { earliest_date: '', latest_date: '', max_budget_minor: null, required_destinations: [] },
  unresolved: [], activities,
  budget: { currency: 'CNY', total_minor: 4000000, items: [] },
  lodging_needed: true, lodging: [], assumptions: [], facts: [], sources: [],
})

const hokkaido = plan([
  activity('札幌・二条市场、大通公园、札幌电视塔', '2027-01-25T09:30:00+09:00', '2027-01-25T12:00:00+09:00'),
  activity('白色恋人公园（西区）', '2027-01-25T13:30:00+09:00', '2027-01-25T17:00:00+09:00'),
  activity('小樽（运河、堺町通、音乐盒堂）', '2027-01-26T09:00:00+09:00', '2027-01-26T18:00:00+09:00'),
])

describe('replacement intent', () => {
  it('resolves the named place even though another activity contains 公园', () => {
    const target = replacementTarget('帮我把白色恋人公园换成附近别的景点')
    expect(target).toBe('白色恋人公园')
    expect(matchActivities(hokkaido, target)).toEqual([1])
  })

  it('treats a bare category as genuinely ambiguous', () => {
    expect(matchActivities(hokkaido, '公园')).toEqual([0, 1])
  })

  it('matches a component of a combined location', () => {
    expect(matchActivities(hokkaido, '二条市场')).toEqual([0])
  })

  it('does not mistake a time adjustment for a replacement', () => {
    expect(replacementTarget('第二天别起那么早，市场挪到中午')).toBe('')
  })

  it('recognises a decision follow-up', () => {
    expect(isDecisionFollowUp('白色恋人公园（西区），剩下的细节你帮我决定')).toBe(true)
    expect(isDecisionFollowUp('换去小樽')).toBe(false)
  })

  it('makes the resolved row explicit while keeping the member wording', () => {
    const instruction = replacementInstruction(hokkaido, '帮我把白色恋人公园换成附近别的景点', hokkaido.activities[1], false)
    expect(instruction).toContain('帮我把白色恋人公园换成附近别的景点')
    expect(instruction).toContain('第 2 天 13:30–17:00 的「白色恋人公园（西区）」')
    expect(instruction).toContain('保留原来的日期和时段')
  })

  it('continues the original replacement when the member supplies the place name', () => {
    const pending = { kind: 'replace' as const, original: '帮我把公园换成附近别的景点', target: '公园', options: ['大通公园', '白色恋人公园（西区）'] }
    const instruction = continuationInstruction(hokkaido, pending, '白色恋人公园（西区），剩下的细节你帮我决定', hokkaido.activities[1], true)
    expect(instruction).toContain('帮我把公园换成附近别的景点')
    expect(instruction).toContain('白色恋人公园（西区）')
    expect(instruction).toContain('其余细节由你决定')
    expect(instruction).not.toContain('你指的是哪一处安排')
  })

  it('finds the named activity in a move request so it can ask once when ambiguous', () => {
    const markets = plan([
      activity('西湖市场', '2027-01-24T09:30:00+08:00', '2027-01-24T11:00:00+08:00'),
      activity('Nijo Market 海鲜市场', '2027-01-25T09:30:00+08:00', '2027-01-25T11:00:00+08:00'),
    ])
    expect(instructionTarget('把市场挪到中午')).toEqual({ text: '市场', kind: 'adjust' })
    expect(matchActivities(markets, '市场')).toEqual([0, 1])
  })

  it('makes a resolved move request explicit without inventing a replacement', () => {
    const instruction = adjustInstruction(hokkaido, '把二条市场挪到中午', hokkaido.activities[0])
    expect(instruction).toContain('把二条市场挪到中午')
    expect(instruction).toContain('第 2 天 09:30–12:00 的「札幌・二条市场、大通公园、札幌电视塔」')
    expect(instruction).toContain('其他安排保持原样')
    expect(instruction).not.toContain('替换')
  })
})

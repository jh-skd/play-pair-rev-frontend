import { describe, expect, it } from 'vitest'
import type { PlanActivity, PlanDraft } from '../../domain'
import { summarizePlanChanges } from './plan-changes'

const activity = (location: string, start: string, end: string, transport = 'Walk'): PlanActivity => ({
  location, start, end, transport, description: `${location} visit`,
})

const plan = (activities: PlanActivity[], overrides: Partial<PlanDraft> = {}): PlanDraft => ({
  title: 'Hokkaido winter', timezone: 'Asia/Tokyo', start_date: '2027-01-24', end_date: '2027-01-25', participants: 2,
  destinations: ['北海道', '札幌'], requirements: [], constraints: { earliest_date: '', latest_date: '', max_budget_minor: null, required_destinations: [] },
  unresolved: [],
  activities,
  budget: { currency: 'CNY', total_minor: 120000, items: [{ label: 'Travel', amount_minor: 120000 }] },
  lodging_needed: false, lodging: [], assumptions: [], facts: [], sources: [], ...overrides,
})

const dayOne = [
  activity('大通公园', '2027-01-24T09:00:00+09:00', '2027-01-24T11:00:00+09:00'),
  activity('札幌电视塔', '2027-01-24T12:00:00+09:00', '2027-01-24T13:00:00+09:00'),
]
const dayTwo = [activity('二条市场', '2027-01-25T09:30:00+09:00', '2027-01-25T10:30:00+09:00')]

describe('summarizePlanChanges', () => {
  it('lists only the actual time change and names the day', () => {
    const summary = summarizePlanChanges(plan([...dayOne, ...dayTwo]), plan([...dayOne, activity('二条市场', '2027-01-25T12:00:00+09:00', '2027-01-25T13:00:00+09:00')]))
    expect(summary.hasChanges).toBe(true)
    expect(summary.changes).toEqual(['Day 2: 二条市场 moved from 09:30–10:30 to 12:00–13:00.'])
    expect(summary.related).toBe(false)
  })

  it('reports no changes when unrelated fields and ordering stay intact', () => {
    const summary = summarizePlanChanges(plan([...dayOne, ...dayTwo]), plan([...dayOne, ...dayTwo]))
    expect(summary).toEqual({ changes: [], related: false, hasChanges: false })
  })

  it('ignores equivalent timestamps written with a different UTC offset', () => {
    const shifted = plan([...dayOne, activity('二条市场', '2027-01-25T00:30:00Z', '2027-01-25T01:30:00Z')])
    expect(summarizePlanChanges(plan([...dayOne, ...dayTwo]), shifted).hasChanges).toBe(false)
  })

  it('marks connected shifts so the preview can explain the knock-on effect', () => {
    const next = [
      activity('大通公园', '2027-01-24T10:00:00+09:00', '2027-01-24T12:00:00+09:00'),
      activity('札幌电视塔', '2027-01-24T13:00:00+09:00', '2027-01-24T14:00:00+09:00'),
    ]
    const summary = summarizePlanChanges(plan([...dayOne, ...dayTwo]), plan([...next, ...dayTwo]))
    expect(summary.changes).toHaveLength(2)
    expect(summary.related).toBe(true)
  })

  it('describes a replaced row without repeating unchanged detail', () => {
    const summary = summarizePlanChanges(plan([...dayOne]), plan([dayOne[0], activity('白色恋人公园', '2027-01-24T15:00:00+09:00', '2027-01-24T16:30:00+09:00')]))
    expect(summary.changes).toEqual([
      'Day 1: place changed from “札幌电视塔” to “白色恋人公园”.',
      'Day 1: 白色恋人公园 moved from 12:00–13:00 to 15:00–16:30.',
    ])
  })

  it('includes top-level changes before day details', () => {
    const next = plan([...dayOne, ...dayTwo], { participants: 3, budget: { currency: 'CNY', total_minor: 150000, items: [{ label: 'Travel', amount_minor: 150000 }] } })
    const summary = summarizePlanChanges(plan([...dayOne, ...dayTwo]), next)
    expect(summary.changes[0]).toBe('Participants changed from 2 to 3.')
    expect(summary.changes[1]).toContain('Total budget changed')
  })
})

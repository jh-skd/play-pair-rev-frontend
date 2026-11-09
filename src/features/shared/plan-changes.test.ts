import { describe, expect, it } from 'vitest'
import type { PlanDraft } from '../../domain'
import { changedActivityIndices, changePathLabel, formatChangeValue, planChanges } from './plan-changes'

function plan(): PlanDraft {
  return {
    title: '杭州两日出行', timezone: 'Asia/Shanghai', start_date: '2026-10-24', end_date: '2026-10-25', participants: 2,
    destinations: ['杭州'], requirements: ['节奏轻松'],
    constraints: { earliest_date: '2026-10-24', latest_date: '2026-10-25', max_budget_minor: 150000, required_destinations: ['杭州'] },
    activities: [
      { start: '2026-10-24T01:00:00Z', end: '2026-10-24T03:30:00Z', location: '湖边', description: '散步', transport: '步行' },
      { start: '2026-10-25T06:00:00Z', end: '2026-10-25T08:30:00Z', location: '老街', description: '逛街', transport: '地铁' },
    ],
    budget: { currency: 'CNY', total_minor: 120099, items: [{ label: '交通', amount_minor: 80000 }, { label: '餐饮', amount_minor: 40099 }] },
    lodging_needed: true, lodging: [{ place: '酒店', check_in: '2026-10-24', check_out: '2026-10-25' }],
    todos: [{ id: 'arrival', kind: 'confirmation', subject: 'general', title: '九点到达', description: '', status: 'pending', blocks_publish: true }], facts: [], sources: [],
  }
}

describe('plan change preview', () => {
  it('shows only replaced values and keeps the other existing activity unchanged', () => {
    const before = plan()
    const after = plan()
    after.activities[1].location = '咖啡馆'
    expect(planChanges(before, after)).toEqual([{ path: '/activities/1/location', before: '老街', after: '咖啡馆', beforeActivityIndex: 1, afterActivityIndex: 1 }])
    expect(changedActivityIndices(before, after)).toEqual([1])
  })

  it('does not call unchanged activities edited after insertion or deletion', () => {
    const before = plan()
    const after = plan()
    const inserted = { start: '2026-10-24T00:00:00Z', end: '2026-10-24T00:30:00Z', location: '校门', description: '集合', transport: '步行' }
    after.activities.unshift(inserted)
    expect(planChanges(before, after)).toEqual([{ path: '/activities/0', after: inserted, afterActivityIndex: 0 }])
    expect(changedActivityIndices(before, after)).toEqual([0])
    expect(planChanges(after, before)).toEqual([{ path: '/activities/0', before: inserted, beforeActivityIndex: 0 }])
    expect(changedActivityIndices(after, before)).toEqual([])
  })

  it('compares equivalent timestamps by their actual instant', () => {
    const before = plan()
    const after = plan()
    after.activities[0].start = '2026-10-24T09:00:00+08:00'
    after.activities[0].end = '2026-10-24T11:30:00+08:00'
    expect(planChanges(before, after)).toEqual([])
  })

  it('keeps all different fields when replacing an activity between unchanged anchors', () => {
    const before = plan()
    const after = plan()
    after.activities[1] = { ...after.activities[1], location: '新展馆', description: '看展', transport: '公交' }
    expect(planChanges(before, after).map((change) => change.path)).toEqual(['/activities/1/location', '/activities/1/description', '/activities/1/transport'])
    expect(changedActivityIndices(before, after)).toEqual([1])
  })

  it('formats structured task enums without exposing protocol values', () => {
    const current = plan()
    expect(formatChangeValue('information', '/todos/0/kind', current)).toBe('补充信息')
    expect(formatChangeValue('pending', '/todos/0/status', current)).toBe('待处理')
    expect(formatChangeValue('meeting_point', '/todos/0/subject', current)).toBe('集合地点')
    expect(formatChangeValue('pending', '/title', current)).toBe('pending')
  })

  it('formats money without losing cents and dates in the plan timezone', () => {
    const current = plan()
    expect(formatChangeValue(40099, '/budget/items/0/amount_minor', current)).toContain('400.99')
    expect(formatChangeValue(40099, '/budget/items/0/amount_minor', current)).toContain('CNY')
    expect(formatChangeValue('2026-10-24T01:00:00Z', '/activities/0/start', current)).toBe('2026/10/24 09:00 · Asia/Shanghai')
    expect(formatChangeValue('2026-10-24', '/start_date', current)).toBe('2026/10/24')
  })

  it('formats whole added rows, booleans, missing values and pointer paths without JSON', () => {
    const current = plan()
    const activity = formatChangeValue(current.activities[0], '/activities/0', current)
    expect(activity).toContain('地点：湖边')
    expect(activity).toContain('开始：2026/10/24 09:00 · Asia/Shanghai')
    expect(activity).not.toContain('{')
    expect(formatChangeValue(undefined, '/activities/0', current)).toBe('此项不存在')
    expect(formatChangeValue(false, '/lodging_needed', current)).toBe('不需要住宿')
    expect(changePathLabel('/budget/items/0/amount_minor')).toBe('预算 · 预算项目 · 1 · 金额')
    expect(changePathLabel('/notes~1local/0/a~0b')).toBe('notes/local · 1 · a~b')
  })
})

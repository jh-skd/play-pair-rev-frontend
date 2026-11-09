import { describe, expect, it } from 'vitest'
import type { PlanDraft } from '../../domain'
import { constraintRegressions, localParts, planProblems, sharedSaveProblems, zonedInstant } from './plan-rules'

function plan(): PlanDraft {
  return {
    title: '杭州两日出行', timezone: 'Asia/Shanghai', start_date: '2026-10-24', end_date: '2026-10-25', participants: 2,
    destinations: ['杭州'], requirements: ['节奏轻松'],
    constraints: { earliest_date: '2026-10-24', latest_date: '2026-10-25', max_budget_minor: 150000, required_destinations: ['杭州'] },
    activities: [
      { start: '2026-10-24T01:00:00Z', end: '2026-10-24T03:30:00Z', location: '湖边', description: '散步', transport: '步行' },
      { start: '2026-10-25T06:00:00Z', end: '2026-10-25T08:30:00Z', location: '老街', description: '逛街', transport: '地铁' },
    ],
    budget: { currency: 'CNY', total_minor: 120000, items: [{ label: '交通', amount_minor: 80000 }, { label: '餐饮', amount_minor: 40000 }] },
    lodging_needed: true,
    lodging: [{ place: '酒店', check_in: '2026-10-24', check_out: '2026-10-25' }],
    todos: [{ id: 'arrival', kind: 'confirmation', subject: 'general', title: '九点到达', description: '', status: 'pending', blocks_publish: true }],
    facts: [{ claim: '地铁可达', source_urls: ['https://example.test/metro'], pending: false, note: '' }],
    sources: [{ url: 'https://example.test/metro', title: '', excerpt: '', retrieved_at: '2026-10-21T08:00:00Z' }],
  }
}

describe('shared plan rules', () => {
  it('accepts a complete published plan', () => {
    expect(planProblems(plan())).toEqual([])
    expect(sharedSaveProblems(plan(), plan(), ['arrival'])).toEqual([])
  })

  it('converts between plan-local wall clock and instants', () => {
    expect(zonedInstant('2026-10-24', '09:00', 'Asia/Shanghai')).toBe('2026-10-24T01:00:00Z')
    expect(localParts('2026-10-24T01:00:00Z', 'Asia/Shanghai')).toEqual({ date: '2026-10-24', time: '09:00' })
    expect(zonedInstant('2026-07-01', '09:00', 'Europe/Berlin')).toBe('2026-07-01T07:00:00Z')
    expect(zonedInstant('2026-02-30', '09:00', 'UTC')).toBe('')
  })

  it('reports budget, day coverage and lodging gaps like the backend', () => {
    const next = plan()
    next.budget.items[0].amount_minor = 90000
    next.activities = next.activities.slice(0, 1)
    next.lodging = []
    expect(planProblems(next)).toEqual([
      '每一天都需要至少一项活动。',
      '预算合计需要等于各项明细之和。',
      '需要住宿时，请至少填写一处住宿。',
      '有晚上还没有安排住宿。',
    ])
  })

  it('detects overlaps and activities outside the trip dates', () => {
    const next = plan()
    next.activities.push({ start: '2026-10-24T02:00:00Z', end: '2026-10-24T04:00:00Z', location: 'A', description: 'B', transport: 'C' })
    next.activities.push({ start: '2026-10-25T16:30:00Z', end: '2026-10-25T17:00:00Z', location: 'A', description: 'B', transport: 'C' })
    expect(planProblems(next)).toEqual(['有活动时间互相重叠。', '有活动不在行程日期内。'])
  })

  it('rejects weakened constraints and removed requirements', () => {
    const next = plan()
    next.constraints = { earliest_date: '', latest_date: '2026-10-25', max_budget_minor: 200000, required_destinations: [] }
    next.requirements = ['  节奏轻松 ', '多拍照']
    expect(constraintRegressions(plan(), next)).toEqual(['最早日期只能保持或推后。', '预算上限只能保持或降低。', '不能删除必须包含的地点。'])
    next.requirements = ['多拍照']
    expect(constraintRegressions(plan(), next)).toContain('不能删除已记录的需要。')
  })

  it('requires every assumption to stay confirmed', () => {
    expect(sharedSaveProblems(plan(), plan(), [])).toEqual(['还有发布前待办未处理。'])
    expect(sharedSaveProblems(plan(), plan(), ['arrival', 'arrival'])).toEqual(['待办确认记录无效，请刷新后再试。'])
  })
})


describe('structured task publication rules', () => {
  it('allows optional information and optional confirmations to remain pending', () => {
    const next = plan()
    next.todos = [
      { id: 'meal', kind: 'information', subject: 'meal', title: '选择餐厅', description: '', status: 'pending', blocks_publish: false },
      { id: 'photo', kind: 'confirmation', subject: 'general', title: '带上相机', description: '', status: 'pending', blocks_publish: false },
    ]
    expect(sharedSaveProblems(next, next, [])).toEqual([])
  })

  it('requires user approval even if the model marks a confirmation resolved', () => {
    const next = plan()
    next.todos[0].status = 'resolved'
    expect(sharedSaveProblems(next, next, [])).toEqual(['还有发布前待办未处理。'])
    expect(sharedSaveProblems(next, next, ['arrival'])).toEqual([])
  })

  it('does not let confirmation IDs bypass information or conflict tasks', () => {
    for (const kind of ['information', 'conflict'] as const) {
      const next = plan()
      next.todos[0].kind = kind
      expect(sharedSaveProblems(next, next, ['arrival'])).toEqual(['待办确认记录无效，请刷新后再试。'])
      expect(sharedSaveProblems(next, next, [])).toEqual(['还有发布前待办未处理。'])
      next.todos[0].status = 'resolved'
      expect(sharedSaveProblems(next, next, [])).toEqual([])
    }
  })

  it('excludes cancelled confirmations from approval and publication requirements', () => {
    const next = plan()
    next.todos[0].status = 'cancelled'
    expect(sharedSaveProblems(next, next, [])).toEqual([])
    expect(sharedSaveProblems(next, next, ['arrival'])).toEqual(['待办确认记录无效，请刷新后再试。'])
  })

  it('does not relax hard plan rules when every reminder is optional', () => {
    const next = plan()
    next.todos[0].blocks_publish = false
    next.budget.total_minor += 1
    expect(sharedSaveProblems(next, next, [])).toContain('预算合计需要等于各项明细之和。')
  })
})

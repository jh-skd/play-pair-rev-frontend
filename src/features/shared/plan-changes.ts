import type { PlanDraft } from '../../domain'
import { todoKindLabel } from './plan-todos'

export type PlanChange = {
  path: string
  before?: unknown
  after?: unknown
  beforeActivityIndex?: number
  afterActivityIndex?: number
}

type Translate = (value: string) => string

const fieldNames: Record<string, string> = {
  title: '计划标题', timezone: '时区', start_date: '开始日期', end_date: '结束日期', participants: '人数',
  destinations: '目的地', requirements: '已记录的需要', activities: '每日安排', start: '开始', end: '结束',
  location: '地点', description: '说明', transport: '交通方式', budget: '预算', currency: '币种',
  total_minor: '合计', items: '预算项目', label: '项目', amount_minor: '金额', lodging_needed: '是否需要住宿',
  lodging: '住宿', place: '住宿地点', check_in: '入住', check_out: '退房', constraints: '硬性边界',
  earliest_date: '最早日期', latest_date: '最晚日期', max_budget_minor: '预算上限', required_destinations: '必须包含的地点',
  todos: '规划待办', id: '标识', kind: '类型', subject: '主题', status: '状态', blocks_publish: '是否阻止发布', facts: '事实依据',
  claim: '信息', source_urls: '来源链接', pending: '待核实', note: '备注', sources: '参考来源',
  url: '链接', excerpt: '摘要', retrieved_at: '获取时间',
}

const instantFields = new Set(['start', 'end', 'retrieved_at'])
const dateFields = new Set(['start_date', 'end_date', 'earliest_date', 'latest_date', 'check_in', 'check_out'])
const amountFields = new Set(['total_minor', 'amount_minor', 'max_budget_minor'])

export function changePathParts(path: string) {
  return path.split('/').filter(Boolean).map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))
}

export function changePathLabel(path: string, translate: Translate = (value) => value) {
  return changePathParts(path).map((part) => /^\d+$/.test(part) ? String(Number(part) + 1) : translate(fieldNames[part] ?? part)).join(' · ')
}

function normalized(value: unknown, key = ''): unknown {
  if (typeof value === 'string' && instantFields.has(key)) {
    const time = Date.parse(value)
    return Number.isFinite(time) ? time : value
  }
  if (Array.isArray(value)) return value.map((item) => normalized(item, key))
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([name, item]) => [name, normalized(item, name)]))
  }
  return value
}

function equal(before: unknown, after: unknown, key = '') {
  return JSON.stringify(normalized(before, key)) === JSON.stringify(normalized(after, key))
}

function collect(before: unknown, after: unknown, path: string, changes: PlanChange[], indices: Pick<PlanChange, 'beforeActivityIndex' | 'afterActivityIndex'> = {}) {
  const key = changePathParts(path).at(-1) ?? ''
  if (equal(before, after, key)) return
  if (before === undefined || after === undefined || before === null || after === null || typeof before !== 'object' || typeof after !== 'object') {
    changes.push({ path, before, after, ...indices })
    return
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    for (let index = 0; index < Math.max(before.length, after.length); index += 1) collect(before[index], after[index], `${path}/${index}`, changes, indices)
    return
  }
  if (Array.isArray(before) || Array.isArray(after)) {
    changes.push({ path, before, after, ...indices })
    return
  }
  const left = before as Record<string, unknown>
  const right = after as Record<string, unknown>
  for (const name of new Set([...Object.keys(left), ...Object.keys(right)])) collect(left[name], right[name], `${path}/${name.replace(/~/g, '~0').replace(/\//g, '~1')}`, changes, indices)
}

/** Unchanged rows anchor the comparison so an insertion does not mark every following activity as edited. */
function activityChanges(before: PlanDraft['activities'], after: PlanDraft['activities'], changes: PlanChange[]) {
  const left = before.map((activity) => JSON.stringify(normalized(activity)))
  const right = after.map((activity) => JSON.stringify(normalized(activity)))
  const lengths = Array.from({ length: left.length + 1 }, () => new Uint32Array(right.length + 1))
  for (let a = left.length - 1; a >= 0; a -= 1) {
    for (let b = right.length - 1; b >= 0; b -= 1) lengths[a][b] = left[a] === right[b] ? lengths[a + 1][b + 1] + 1 : Math.max(lengths[a + 1][b], lengths[a][b + 1])
  }
  const anchors: Array<[number, number]> = []
  let a = 0
  let b = 0
  while (a < left.length && b < right.length) {
    if (left[a] === right[b]) { anchors.push([a++, b++]); continue }
    if (lengths[a + 1][b] >= lengths[a][b + 1]) a += 1
    else b += 1
  }
  let previousA = 0
  let previousB = 0
  for (const [nextA, nextB] of [...anchors, [left.length, right.length]]) {
    const paired = Math.min(nextA - previousA, nextB - previousB)
    for (let index = 0; index < paired; index += 1) {
      const beforeIndex = previousA + index
      const afterIndex = previousB + index
      collect(before[beforeIndex], after[afterIndex], `/activities/${afterIndex}`, changes, { beforeActivityIndex: beforeIndex, afterActivityIndex: afterIndex })
    }
    for (let index = previousA + paired; index < nextA; index += 1) changes.push({ path: `/activities/${index}`, before: before[index], beforeActivityIndex: index })
    for (let index = previousB + paired; index < nextB; index += 1) changes.push({ path: `/activities/${index}`, after: after[index], afterActivityIndex: index })
    previousA = nextA + 1
    previousB = nextB + 1
  }
}

export function planChanges(before: PlanDraft, after: PlanDraft): PlanChange[] {
  const changes: PlanChange[] = []
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof PlanDraft>) {
    if (key === 'activities') activityChanges(before.activities, after.activities, changes)
    else collect(before[key], after[key], `/${key}`, changes)
  }
  return changes
}

export function changedActivityIndices(before: PlanDraft, after: PlanDraft) {
  return [...new Set(planChanges(before, after).flatMap((change) => change.afterActivityIndex === undefined ? [] : [change.afterActivityIndex]))].sort((left, right) => left - right)
}

export function formatChangeValue(value: unknown, path: string, plan: PlanDraft, locale = 'zh-CN', translate: Translate = (text) => text): string {
  const key = changePathParts(path).at(-1) ?? ''
  if (value === undefined) return translate('此项不存在')
  if (value === null || value === '') return translate('未填写')
  if (typeof value === 'boolean') {
    if (key === 'lodging_needed') return translate(value ? '需要住宿' : '不需要住宿')
    if (key === 'pending') return translate(value ? '待核实' : '已核实')
    return translate(value ? '是' : '否')
  }
  if (typeof value === 'number' && amountFields.has(key)) {
    if (!Number.isFinite(value)) return translate('金额待确认')
    const currency = plan.budget.currency
    try {
      return new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'code', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value / 100)
    } catch { return `${value / 100} ${currency}` }
  }
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : translate('待填写有效数字')
  if (typeof value === 'string' && (instantFields.has(key) || dateFields.has(key))) {
    const instant = instantFields.has(key)
    const date = new Date(instant ? value : `${value}T12:00:00Z`)
    if (!Number.isFinite(date.getTime())) return value || translate('时间待确认')
    const options: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: instant ? plan.timezone : 'UTC', ...(instant ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}) }
    try { return `${new Intl.DateTimeFormat(locale, options).format(date)}${instant ? ` · ${plan.timezone}` : ''}` } catch { return value }
  }
  if (typeof value === 'string' && path.startsWith('/todos/')) {
    if (key === 'kind' && ['information', 'confirmation', 'conflict'].includes(value)) return translate(todoKindLabel(value as PlanDraft['todos'][number]['kind']))
    const labels: Record<string, Record<string, string>> = {
      status: { pending: '待处理', resolved: '已处理', cancelled: '已取消' },
      subject: { general: '一般事项', dates: '日期', participants: '人数', destination: '目的地', meeting_point: '集合地点', activities: '每日安排', budget: '预算', transport: '交通方式', meal: '餐饮', lodging: '住宿', sources: '参考来源' },
    }
    return translate(labels[key]?.[value] ?? value)
  }
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.length ? value.map((item, index) => formatChangeValue(item, `${path}/${index}`, plan, locale, translate)).join('\n') : translate('无')
  if (typeof value === 'object') {
    return Object.entries(value).map(([name, item]) => `${translate(fieldNames[name] ?? name)}：${formatChangeValue(item, `${path}/${name}`, plan, locale, translate)}`).join('\n')
  }
  return String(value)
}

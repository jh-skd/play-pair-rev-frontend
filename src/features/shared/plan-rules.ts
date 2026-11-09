import type { PlanDraft } from '../../domain'
import { pendingTodos } from './plan-todos'

// Mirrors backend plan.Draft.Problems() and sharedplan.validateExistingConstraints so a save
// that would fail with a bare 422 is explained before it is sent. The server stays authoritative.

const DAY_MS = 86_400_000
const MAX_BUDGET_MINOR = 100_000_000_000

function validTimeZone(value: string) {
  if (!value) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

/** Parses YYYY-MM-DD as a calendar day number; returns null for invalid dates. */
export function dayNumber(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const time = Date.UTC(year, month - 1, day)
  const date = new Date(time)
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return time / DAY_MS
}

function dayString(day: number) {
  return new Date(day * DAY_MS).toISOString().slice(0, 10)
}

/** Offset in ms of timeZone at the given instant (local wall clock minus UTC). */
function zoneOffset(instant: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(instant))
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value)
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - Math.floor(instant / 1000) * 1000
}

/** Local calendar date (YYYY-MM-DD) and clock (HH:MM) of an instant in timeZone. */
export function localParts(value: string, timeZone: string) {
  const instant = Date.parse(value)
  if (Number.isNaN(instant)) return { date: '', time: '' }
  const zone = validTimeZone(timeZone) ? timeZone : 'UTC'
  const local = new Date(instant + zoneOffset(instant, zone)).toISOString()
  return { date: local.slice(0, 10), time: local.slice(11, 16) }
}

/** Converts a local date and HH:MM in timeZone to an RFC 3339 UTC instant. */
export function zonedInstant(date: string, time: string, timeZone: string) {
  const day = dayNumber(date)
  const clock = /^(\d{2}):(\d{2})$/.exec(time)
  if (day === null || !clock || Number(clock[1]) > 23 || Number(clock[2]) > 59) return ''
  const zone = validTimeZone(timeZone) ? timeZone : 'UTC'
  const wall = day * DAY_MS + (Number(clock[1]) * 60 + Number(clock[2])) * 60_000
  let instant = wall - zoneOffset(wall, zone)
  instant = wall - zoneOffset(instant, zone)
  return new Date(instant).toISOString().replace('.000Z', 'Z')
}

function blank(value: string) {
  return value.trim() === ''
}

function sameText(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

/** Chinese-source problems; render them through translate(). */
export function planProblems(plan: PlanDraft): string[] {
  const problems: string[] = []
  const add = (text: string) => { if (!problems.includes(text)) problems.push(text) }
  if (blank(plan.title)) add('请填写计划标题。')
  const zoneOK = validTimeZone(plan.timezone)
  if (!zoneOK) add('计划时区无效。')
  const zone = zoneOK ? plan.timezone : 'UTC'
  const start = dayNumber(plan.start_date)
  const end = dayNumber(plan.end_date)
  const datesOK = start !== null && end !== null && end >= start && end - start <= 31
  if (!datesOK) add('请填写有效的开始和结束日期，行程最长 32 天。')
  if (!Number.isInteger(plan.participants) || plan.participants < 1 || plan.participants > 1000) add('人数需要在 1–1000 之间。')
  if (plan.destinations.length === 0 || plan.destinations.some(blank)) add('请至少填写一个目的地，且不能留空行。')
  if (plan.requirements.length === 0 || plan.requirements.some(blank)) add('请至少保留一条需要，且不能留空行。')
  const earliest = plan.constraints.earliest_date ? dayNumber(plan.constraints.earliest_date) : null
  const latest = plan.constraints.latest_date ? dayNumber(plan.constraints.latest_date) : null
  if (plan.constraints.earliest_date && (earliest === null || (datesOK && start < earliest))) add('开始日期早于约定的最早日期。')
  if (plan.constraints.latest_date && (latest === null || (datesOK && end > latest))) add('结束日期晚于约定的最晚日期。')
  if (earliest !== null && latest !== null && latest < earliest) add('约定的最早和最晚日期互相冲突。')
  const cap = plan.constraints.max_budget_minor
  if (cap !== null && (cap < 0 || plan.budget.total_minor > cap)) add('预算超过了约定的上限。')
  for (const required of plan.constraints.required_destinations) {
    if (blank(required) || !plan.destinations.some((item) => sameText(item, required))) add('目的地里缺少必须包含的地点。')
  }

  const rangeStart = datesOK ? Date.parse(zonedInstant(plan.start_date, '00:00', zone)) : NaN
  const rangeEnd = datesOK ? Date.parse(zonedInstant(dayString(end + 1), '00:00', zone)) : NaN
  const activities = plan.activities
    .map((activity) => ({ ...activity, startMs: Date.parse(activity.start), endMs: Date.parse(activity.end) }))
    .sort((a, b) => (a.startMs || 0) - (b.startMs || 0))
  const days = new Set<string>()
  if (activities.length === 0) add('至少需要一项活动。')
  activities.forEach((activity, index) => {
    const timed = !Number.isNaN(activity.startMs) && !Number.isNaN(activity.endMs)
    if (!timed || activity.endMs <= activity.startMs || activity.endMs - activity.startMs > DAY_MS
      || blank(activity.location) || blank(activity.description) || blank(activity.transport)) {
      add('每项活动都需要有效的起止时间（不超过 24 小时）、地点、说明和交通方式。')
    }
    if (timed && datesOK && (activity.startMs < rangeStart || activity.endMs > rangeEnd)) add('有活动不在行程日期内。')
    if (index > 0 && activity.startMs < activities[index - 1].endMs) add('有活动时间互相重叠。')
    if (timed) days.add(localParts(activity.start, zone).date)
  })
  if (datesOK) {
    for (let day = start; day <= end; day += 1) {
      if (!days.has(dayString(day))) add('每一天都需要至少一项活动。')
    }
  }

  if (!/^[A-Z]{3}$/.test(plan.budget.currency)) add('币种需要是三位大写字母代码，例如 CNY。')
  if (plan.budget.items.length === 0) add('至少需要一项预算明细。')
  let total = 0
  for (const item of plan.budget.items) {
    if (blank(item.label) || !Number.isInteger(item.amount_minor) || item.amount_minor < 0 || item.amount_minor > MAX_BUDGET_MINOR) add('每项预算都需要名称和有效金额。')
    else total += item.amount_minor
  }
  if (total !== plan.budget.total_minor || total > MAX_BUDGET_MINOR) add('预算合计需要等于各项明细之和。')

  if (plan.lodging_needed === null) add('请说明是否需要住宿。')
  else if (plan.lodging_needed) {
    if (plan.lodging.length === 0) add('需要住宿时，请至少填写一处住宿。')
    const nights = new Set<number>()
    for (const stay of plan.lodging) {
      const checkIn = dayNumber(stay.check_in)
      const checkOut = dayNumber(stay.check_out)
      if (blank(stay.place) || checkIn === null || checkOut === null || checkOut <= checkIn || !datesOK || checkIn < start || checkOut > end) {
        add('住宿需要地点，入住和退房日期需在行程内且退房晚于入住。')
        continue
      }
      for (let night = checkIn; night < checkOut; night += 1) {
        if (nights.has(night)) add('住宿日期有重叠。')
        nights.add(night)
      }
    }
    if (datesOK) {
      for (let night = start; night < end; night += 1) {
        if (!nights.has(night)) add('有晚上还没有安排住宿。')
      }
    }
  } else if (plan.lodging.length > 0) add('选择了不需要住宿，但仍有住宿记录。')

  const ids = new Set<string>()
  if (plan.todos.length > 200) add('待办最多保留 200 项。')
  for (const todo of plan.todos) {
    if (blank(todo.id) || blank(todo.title) || [...todo.title].length > 200 || ids.has(todo.id)
      || !['information', 'confirmation', 'conflict'].includes(todo.kind)
      || !['general', 'dates', 'participants', 'destination', 'meeting_point', 'activities', 'budget', 'transport', 'meal', 'lodging', 'sources'].includes(todo.subject)
      || !['pending', 'resolved', 'cancelled'].includes(todo.status)) add('待办信息无效，请刷新后再试。')
    ids.add(todo.id)
  }
  const sourceUrls = new Set<string>()
  for (const source of plan.sources) {
    let ok: boolean
    try {
      const url = new URL(source.url)
      ok = (url.protocol === 'https:' || url.protocol === 'http:') && url.host !== ''
    } catch { ok = false }
    if (!ok || Number.isNaN(Date.parse(source.retrieved_at))) add('参考来源的链接或检索时间无效。')
    sourceUrls.add(source.url)
  }
  for (const fact of plan.facts) {
    if (blank(fact.claim)) add('信息依据需要内容。')
    if (fact.pending ? blank(fact.note) : fact.source_urls.length === 0) add('待核实的信息需要说明，已核实的信息需要来源。')
    if (fact.source_urls.some((url) => !sourceUrls.has(url))) add('信息依据引用了不存在的来源。')
  }
  return problems
}

/** Constraints a shared save may tighten but never weaken (backend validateExistingConstraints). */
export function constraintRegressions(current: PlanDraft, next: PlanDraft): string[] {
  const problems: string[] = []
  const before = current.constraints
  const after = next.constraints
  if (before.earliest_date && (!after.earliest_date || after.earliest_date < before.earliest_date)) problems.push('最早日期只能保持或推后。')
  if (before.latest_date && (!after.latest_date || after.latest_date > before.latest_date)) problems.push('最晚日期只能保持或提前。')
  if (before.max_budget_minor !== null) {
    if (after.max_budget_minor === null || after.max_budget_minor > before.max_budget_minor) problems.push('预算上限只能保持或降低。')
    if (next.budget.currency !== current.budget.currency) problems.push('已有预算上限时不能更换币种。')
  }
  if (before.required_destinations.some((item) => !after.required_destinations.some((value) => sameText(value, item)))) problems.push('不能删除必须包含的地点。')
  if (current.requirements.some((item) => !next.requirements.some((value) => sameText(value, item)))) problems.push('不能删除已记录的需要。')
  return problems
}

/** Validates a shared-plan save locally. Returns Chinese-source messages. */
export function sharedSaveProblems(current: PlanDraft, next: PlanDraft, confirmed: string[]) {
  const problems = planProblems(next)
  if (problems.length === 0) problems.push(...constraintRegressions(current, next))
  const ids = new Set(next.todos.filter((item) => item.kind === 'confirmation' && item.status !== 'cancelled').map((item) => item.id))
  if (confirmed.length > 200 || confirmed.some((id) => !ids.has(id)) || new Set(confirmed).size !== confirmed.length) problems.push('待办确认记录无效，请刷新后再试。')
  else if (pendingTodos(next.todos, new Set(confirmed)).some((item) => item.blocks_publish)) problems.push('还有发布前待办未处理。')
  return problems
}

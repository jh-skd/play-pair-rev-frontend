import type { PlanActivity, PlanDraft } from '../../domain'
import { getStoredLocale } from '../../i18n'
import { dateKeyInTimezone, formatDateRange, formatMoney } from '../../lib/format'

export type PlanChangeSummary = {
  changes: string[]
  /** Several connected rows moved together; the UI can explain the knock-on shift. */
  related: boolean
  hasChanges: boolean
}

function text(zh: string, en: string) {
  return getStoredLocale() === 'en' ? en : zh
}

/** Fixed 24-hour clock so a preview reads the same in both interface languages. */
function clock(value: string, timeZone: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value.slice(11, 16)
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date)
  } catch {
    return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date)
  }
}

export function activitySpan(activity: PlanActivity, timeZone: string) {
  return `${clock(activity.start, timeZone)}–${clock(activity.end, timeZone)}`
}

function same(a: string | undefined, b: string | undefined) {
  return (a ?? '').trim() === (b ?? '').trim()
}

function name(activity: PlanActivity) {
  return activity.location.trim() || text('一项安排', 'an activity')
}

function groupByDay(plan: PlanDraft) {
  const days = new Map<string, PlanActivity[]>()
  for (const activity of plan.activities) {
    const key = dateKeyInTimezone(activity.start, plan.timezone)
    const list = days.get(key)
    if (list) list.push(activity)
    else days.set(key, [activity])
  }
  return days
}

function dayNumber(date: string, start: string) {
  const offset = Date.parse(`${date}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)
  return Number.isFinite(offset) && offset >= 0 ? Math.floor(offset / 86_400_000) + 1 : 0
}

type Pair = { before?: PlanActivity; after?: PlanActivity }

function pairDay(before: PlanActivity[], after: PlanActivity[]): Pair[] {
  const remaining = before.map((activity) => ({ activity, used: false }))
  const pairs: Pair[] = after.map((activity) => {
    const match = remaining.find((candidate) => !candidate.used && same(candidate.activity.location, activity.location))
    if (!match) return { after: activity }
    match.used = true
    return { before: match.activity, after: activity }
  })
  const unused = remaining.filter((candidate) => !candidate.used).map((candidate) => candidate.activity)
  for (let index = 0; index < pairs.length && unused.length; index++) {
    if (!pairs[index].before) pairs[index] = { before: unused.shift(), after: pairs[index].after }
  }
  for (const activity of unused) pairs.push({ before: activity })
  return pairs
}

/**
 * Describes only the fields that actually changed. The dialog keeps the full
 * plan behind a disclosure, so previews stay short even for a long itinerary.
 */
export function summarizePlanChanges(base: PlanDraft, next: PlanDraft): PlanChangeSummary {
  const changes: string[] = []
  const timezone = next.timezone || base.timezone

  if (!same(base.title, next.title)) {
    changes.push(text(`标题改为「${next.title || '未命名'}」。`, `Title changed to “${next.title || 'Untitled'}”.`))
  }
  if (!same(base.start_date, next.start_date) || !same(base.end_date, next.end_date)) {
    changes.push(text(
      `日期从 ${formatDateRange(base.start_date, base.end_date)} 改为 ${formatDateRange(next.start_date, next.end_date)}。`,
      `Dates changed from ${formatDateRange(base.start_date, base.end_date)} to ${formatDateRange(next.start_date, next.end_date)}.`,
    ))
  }
  if (base.participants !== next.participants) {
    changes.push(text(`人数从 ${base.participants} 人改为 ${next.participants} 人。`, `Participants changed from ${base.participants} to ${next.participants}.`))
  }
  if (base.destinations.join('\u0000') !== next.destinations.join('\u0000')) {
    const before = base.destinations.join(text('、', ', ')) || text('无', 'none')
    const after = next.destinations.join(text('、', ', ')) || text('无', 'none')
    changes.push(text(`目的地从 ${before} 改为 ${after}。`, `Destinations changed from ${before} to ${after}.`))
  }
  if (base.budget.total_minor !== next.budget.total_minor || base.budget.currency !== next.budget.currency) {
    changes.push(text(
      `总预算从 ${formatMoney(base.budget.total_minor, base.budget.currency)} 改为 ${formatMoney(next.budget.total_minor, next.budget.currency)}。`,
      `Total budget changed from ${formatMoney(base.budget.total_minor, base.budget.currency)} to ${formatMoney(next.budget.total_minor, next.budget.currency)}.`,
    ))
  }

  const beforeDays = groupByDay(base)
  const afterDays = groupByDay(next)
  const dates = [...new Set([...beforeDays.keys(), ...afterDays.keys()])].sort()
  const start = base.start_date || next.start_date || dates[0] || ''
  let related = false

  for (const date of dates) {
    const before = beforeDays.get(date) ?? []
    const after = afterDays.get(date) ?? []
    const day = dayNumber(date, start) || dates.indexOf(date) + 1
    const dayChanges: string[] = []
    let moved = false

    for (const pair of pairDay(before, after)) {
      if (!pair.before && pair.after) {
        dayChanges.push(text(
          `第 ${day} 天：新增「${name(pair.after)}」 ${activitySpan(pair.after, timezone)}。`,
          `Day ${day}: added “${name(pair.after)}” at ${activitySpan(pair.after, timezone)}.`,
        ))
        continue
      }
      if (pair.before && !pair.after) {
        dayChanges.push(text(
          `第 ${day} 天：移除「${name(pair.before)}」 ${activitySpan(pair.before, timezone)}。`,
          `Day ${day}: removed “${name(pair.before)}” at ${activitySpan(pair.before, timezone)}.`,
        ))
        continue
      }
      const beforeActivity = pair.before!
      const afterActivity = pair.after!
      const placeChanged = !same(beforeActivity.location, afterActivity.location)
      if (placeChanged) {
        dayChanges.push(text(
          `第 ${day} 天：地点从「${name(beforeActivity)}」改为「${name(afterActivity)}」。`,
          `Day ${day}: place changed from “${name(beforeActivity)}” to “${name(afterActivity)}”.`,
        ))
      }
      const startChanged = clock(beforeActivity.start, timezone) !== clock(afterActivity.start, timezone)
      const endChanged = clock(beforeActivity.end, timezone) !== clock(afterActivity.end, timezone)
      if (startChanged || endChanged) {
        const label = name(afterActivity)
        const beforeSpan = activitySpan(beforeActivity, timezone)
        const afterSpan = activitySpan(afterActivity, timezone)
        dayChanges.push(!endChanged
          ? text(`第 ${day} 天：${label}从 ${clock(beforeActivity.start, timezone)} 改到 ${clock(afterActivity.start, timezone)}。`, `Day ${day}: ${label} moved from ${clock(beforeActivity.start, timezone)} to ${clock(afterActivity.start, timezone)}.`)
          : text(`第 ${day} 天：${label}从 ${beforeSpan} 改到 ${afterSpan}。`, `Day ${day}: ${label} moved from ${beforeSpan} to ${afterSpan}.`))
        if (!placeChanged) moved = true
      }
      if (!placeChanged && !same(beforeActivity.description, afterActivity.description)) {
        dayChanges.push(text(`第 ${day} 天：「${name(afterActivity)}」的说明已调整。`, `Day ${day}: “${name(afterActivity)}” description updated.`))
      }
      if (!placeChanged && !same(beforeActivity.transport, afterActivity.transport)) {
        dayChanges.push(text(
          `第 ${day} 天：「${name(afterActivity)}」的交通改为 ${afterActivity.transport || '未填写'}。`,
          `Day ${day}: “${name(afterActivity)}” transport changed to ${afterActivity.transport || 'none'}.`,
        ))
      }
    }

    if (moved && dayChanges.length > 1) related = true
    changes.push(...dayChanges)
  }

  return { changes, related, hasChanges: changes.length > 0 }
}

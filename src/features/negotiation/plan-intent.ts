import type { PlanActivity, PlanDraft } from '../../domain'
import { dateKeyInTimezone } from '../../lib/format'
import { activitySpan } from './plan-changes'

export type PendingIntent = {
  kind: 'replace' | 'adjust'
  /** The member's original wording, kept so a clarification continues the same request. */
  original: string
  target: string
  options: string[]
}

const PREFIXED_REPLACE = /(?:把|将)\s*([^，。；;,\n]{1,40}?)\s*(?:换成|替换成|替换为|换为|换到|改成|改为|调整成|变成)/
const BARE_REPLACE = /([^，。；;,\n]{1,30}?)\s*(?:换成|替换成|替换为|换为|改成|改为|调整成)/
const PREFIXED_ADJUST = /(?:把|将)\s*([^，。；;,\n]{1,40}?)\s*(?:挪到|移到|挪去|调到|提前到|提前|推迟到|推迟|延后到|延后|安排到|放到|留到|改到|取消|去掉|删掉|顺延)/
const DECISION_PATTERN = /你帮我决定|你决定|你来定|帮我定|随便|都可以|都行|看着办|剩下的细节|细节你决定/

/** Removes the qualifiers a member may omit, such as the district in 白色恋人公园（西区）. */
function comparable(value: string) {
  return value
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s+/g, '')
    .replace(/[「」『』"'“”‘’·•.。!！?？:：\-—–]/g, '')
    .toLowerCase()
}

function placeParts(location: string) {
  const full = location.trim()
  const parts = full.split(/[、,，;；/／・]/).map((part) => part.trim()).filter(Boolean)
  return [...new Set([full, ...parts])]
}

export function replacementTarget(value: string) {
  const prefixed = PREFIXED_REPLACE.exec(value)
  if (prefixed) return prefixed[1].trim()
  const bare = BARE_REPLACE.exec(value)
  return (bare?.[1] ?? '').trim()
}

export type InstructionTarget = { text: string; kind: 'replace' | 'adjust' }

/** Finds the named activity in any edit request, not only a replacement. */
export function instructionTarget(value: string): InstructionTarget | null {
  const replacement = replacementTarget(value)
  if (replacement) return { text: replacement, kind: 'replace' }
  const adjust = PREFIXED_ADJUST.exec(value)
  if (adjust) return { text: adjust[1].trim(), kind: 'adjust' }
  return null
}

export function mentionsTarget(value: string) {
  return instructionTarget(value) !== null
}

export function isDecisionFollowUp(value: string) {
  return DECISION_PATTERN.test(value)
}

/**
 * Matches a member's wording against the plan. Each activity is matched by its
 * full location and by its components, so 白色恋人公园 resolves to
 * 白色恋人公园（西区） while 大通公园（西区） does not.
 */
export function matchActivities(plan: PlanDraft, query: string): number[] {
  const needle = comparable(query)
  if (needle.length < 2) return []
  const hits: number[] = []
  plan.activities.forEach((activity, index) => {
    const matched = placeParts(activity.location).some((part) => {
      const haystack = comparable(part)
      if (haystack.length < 2) return false
      return haystack === needle || haystack.includes(needle) || (needle.includes(haystack) && haystack.length >= 3)
    })
    if (matched) hits.push(index)
  })
  return hits
}

export function dayNumber(plan: PlanDraft, activity: PlanActivity) {
  const date = dateKeyInTimezone(activity.start, plan.timezone)
  const offset = Date.parse(`${date}T00:00:00Z`) - Date.parse(`${plan.start_date}T00:00:00Z`)
  return Number.isFinite(offset) && offset >= 0 ? Math.floor(offset / 86_400_000) + 1 : 0
}

function when(plan: PlanDraft, activity: PlanActivity) {
  const day = dayNumber(plan, activity)
  const span = activitySpan(activity, plan.timezone)
  return day > 0 ? `第 ${day} 天 ${span}` : span
}

function replacementDirective(plan: PlanDraft, activity: PlanActivity, decide: boolean) {
  return `请只修改这一处安排：${when(plan, activity)} 的「${activity.location}」。保留原来的日期和时段，只把这个地点替换成附近另一个合适的景点，并同步调整与该景点直接相关的说明和交通；其余安排保持原样，不要增删或改动其他活动。${decide ? '其余细节由你决定。' : ''}`
}

/** Makes the resolved activity explicit so the model edits one row instead of guessing. */
export function replacementInstruction(plan: PlanDraft, original: string, activity: PlanActivity, decide: boolean) {
  return [original.trim(), '', replacementDirective(plan, activity, decide)].join('\n')
}

export function adjustInstruction(plan: PlanDraft, original: string, activity: PlanActivity) {
  return `${original.trim()}\n\n请只调整这一处安排：${when(plan, activity)} 的「${activity.location}」。其他安排保持原样，不要增删或改动其他活动。`
}

/**
 * A clarification continues the original request. Even when the answer is
 * still ambiguous the request proceeds once instead of asking again.
 */
export function continuationInstruction(
  plan: PlanDraft,
  pending: PendingIntent,
  supplement: string,
  activity: PlanActivity | undefined,
  decide: boolean,
) {
  const lines = [pending.original.trim()]
  if (activity) {
    lines.push(`你确认指的是${when(plan, activity)} 的「${activity.location}」。`)
    lines.push(pending.kind === 'replace'
      ? replacementDirective(plan, activity, decide)
      : `请只调整这一处安排，其他安排保持原样。${decide ? '其余细节由你决定。' : ''}`)
  } else {
    if (supplement) lines.push(`用户补充：${supplement}`)
    lines.push(pending.kind === 'replace'
      ? `如果仍有多处可能，请选择最符合的一项，只替换那一处为附近另一个合适的景点；保留原来的日期和时段，其余安排保持原样。${decide ? '其余细节由你决定。' : ''}`
      : `如果仍有多处可能，请选择最符合的一项，只调整那一处安排；其他安排保持原样。${decide ? '其余细节由你决定。' : ''}`)
  }
  return lines.filter(Boolean).join('\n')
}

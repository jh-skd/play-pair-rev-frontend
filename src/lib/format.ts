import { getStoredLocale, translate as t } from '../i18n'

export function formatDate(value?: string) {
  if (!value) return t('日期待讨论')
  const date = new Date(`${value.slice(0, 10)}T12:00:00`)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', { month: 'long', day: 'numeric' }).format(date)
}

export function formatDateRange(start?: string, end?: string) {
  if (!start) return t('时间待讨论')
  return `${formatDate(start)}${end && end !== start ? ` – ${formatDate(end)}` : ''}`
}

export function formatMoney(value?: number, currency = 'CNY') {
  if (typeof value !== 'number') return t('待估算')
  return new Intl.NumberFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(value / 100)
}

export function formatClock(value: string, timeZone?: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value.slice(11, 16) || t('时间待确认')
  try {
    const timeOptions = { timeZone, hour: '2-digit', minute: '2-digit' } as const
    return new Intl.DateTimeFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', getStoredLocale() === 'en' ? timeOptions : { ...timeOptions, hourCycle: 'h23' }).format(date)
  } catch {
    const timeOptions = { hour: '2-digit', minute: '2-digit' } as const
    return new Intl.DateTimeFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', getStoredLocale() === 'en' ? timeOptions : { ...timeOptions, hourCycle: 'h23' }).format(date)
  }
}

export function formatDateInTimezone(value: string, timeZone?: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return formatDate(value)
  try {
    return new Intl.DateTimeFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', { timeZone, month: 'long', day: 'numeric' }).format(date)
  } catch {
    return formatDate(value)
  }
}

export function formatActivityDateRange(start: string, end: string, timeZone?: string) {
  const startDate = formatDateInTimezone(start, timeZone)
  const endDate = formatDateInTimezone(end, timeZone)
  return startDate === endDate ? startDate : `${startDate} – ${endDate}`
}

/** Calendar day key in the plan timezone, used to group activities without UTC drift. */
export function dateKeyInTimezone(value: string, timeZone?: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value.slice(0, 10)
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? ''
    return `${part('year')}-${part('month')}-${part('day')}`
  } catch {
    return value.slice(0, 10)
  }
}

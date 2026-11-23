import { describe, expect, it } from 'vitest'
import { calendarDays, dateKey, rangeDays, selectDate } from './guidance-dates'

describe('guidance calendar', () => {
  it('uses local calendar dates and Monday-first weeks', () => {
    expect(dateKey(new Date(2026, 10, 12))).toBe('2026-11-12')
    const days = calendarDays(new Date(2026, 10, 1))
    expect(days.slice(0, 6)).toEqual(Array(6).fill(null))
    expect(days[6]).toBe('2026-11-01')
    expect(days.at(-1)).toBe('2026-11-30')
  })
  it('supports same-day, cross-month, leap-day and daylight-saving ranges', () => {
    expect(rangeDays('2026-11-12', '2026-11-12')).toBe(1)
    expect(rangeDays('2026-12-30', '2027-01-02')).toBe(4)
    expect(rangeDays('2028-02-28', '2028-03-01')).toBe(3)
    expect(rangeDays('2026-03-07', '2026-03-09')).toBe(3)
  })
  it('restarts when selecting before the start or after completing a range', () => {
    expect(selectDate('', '', '2026-11-20')).toEqual(['2026-11-20', ''])
    expect(selectDate('2026-11-20', '', '2026-11-20')).toEqual(['2026-11-20', '2026-11-20'])
    expect(selectDate('2026-11-20', '', '2026-11-15')).toEqual(['2026-11-15', ''])
    expect(selectDate('2026-11-20', '2026-11-25', '2026-11-23')).toEqual(['2026-11-23', ''])
  })
})

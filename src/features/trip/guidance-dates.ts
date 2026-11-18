/** Calendar dates stay in the user's local day; UTC is used only for day arithmetic. */
export function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function calendarDays(month: Date): (string | null)[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const cells: (string | null)[] = Array.from({ length: (first.getDay() + 6) % 7 }, () => null)
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  for (let day = 1; day <= count; day++) cells.push(dateKey(new Date(month.getFullYear(), month.getMonth(), day)))
  return cells
}

export function selectDate(start: string, end: string, next: string): [string, string] {
  if (!start || end || next < start) return [next, '']
  return [start, next]
}

export function rangeDays(start: string, end: string): number {
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1
}

import type { PlanActivity, GlobalPlace } from '../../domain'
import { formatClock } from '../../lib/format'
import type { MapPrecision } from './trip-map-index'

export type JourneyRow = {
  index: number; date: string; activity: PlanActivity
  points: { label: string; precision: MapPrecision; place: Pick<GlobalPlace, 'coordinate'> | null }[]
}
export type JourneyStop = {
  index: number; name: string; day: string; time: string; description: string; transport: string
  xy: [number, number] | null; precision: MapPrecision
}
export type JourneyScene = { kind: 'overview' | 'end' } | { kind: 'day'; day: string } | { kind: 'stop'; stop: JourneyStop }
export type JourneyDay = { date: string; scene: number; stops: { stop: JourneyStop; scene: number }[] }
export type JourneyStory = { stops: JourneyStop[]; days: JourneyDay[]; scenes: JourneyScene[]; legs: [number, number][] }

// A city centroid or a borrowed area centre is not the venue. Keep that visit in
// the film, but never join an invented pin to the previous or following visit.
function venue(point?: JourneyRow['points'][number]): JourneyStop['xy'] {
  const c = point?.place?.coordinate
  if (!c || (point.precision !== 'exact' && point.precision !== 'entrance')) return null
  const { longitude: x, latitude: y } = c
  return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 180 && Math.abs(y) <= 85 ? [x, y] : null
}

export function buildJourney(rows: JourneyRow[], timezone?: string): JourneyStory {
  const story: JourneyStory = { stops: [], days: [], scenes: [{ kind: 'overview' }], legs: [] }
  const ordered = [...rows].sort((a, b) => a.date.localeCompare(b.date) || Date.parse(a.activity.start) - Date.parse(b.activity.start) || a.index - b.index)
  for (const { activity, date, points } of ordered) {
    let day = story.days.at(-1)
    if (!day || day.date !== date) {
      day = { date, scene: story.scenes.length, stops: [] }
      story.days.push(day)
      story.scenes.push({ kind: 'day', day: date })
    }
    for (const point of points.length ? points : [undefined]) {
      const stop: JourneyStop = {
        index: story.stops.length, day: date, name: point?.label.trim() || activity.location.trim() || 'Untitled activity',
        time: [activity.start, activity.end].filter(Boolean).map(v => formatClock(v, timezone)).join(' – '),
        description: activity.description, transport: activity.transport, precision: point?.precision ?? 'unresolved', xy: venue(point),
      }
      const previous = day.stops.at(-1)?.stop
      if (previous?.xy && stop.xy && (previous.xy[0] !== stop.xy[0] || previous.xy[1] !== stop.xy[1])) story.legs.push([previous.index, stop.index])
      day.stops.push({ stop, scene: story.scenes.length })
      story.stops.push(stop)
      story.scenes.push({ kind: 'stop', stop })
    }
  }
  if (story.stops.length) story.scenes.push({ kind: 'end' })
  return story
}

export function journeyView(story: JourneyStory, scene: JourneyScene) {
  const day = scene.kind === 'day' ? scene.day : scene.kind === 'stop' ? scene.stop.day : null
  const pins = story.stops.filter(s => s.xy && (day === null || s.day === day)).map(({ index, name, xy }) => ({ index, name, xy }))
  const indexes = new Set(pins.map(pin => pin.index))
  return { pins, legs: story.legs.filter(([a, b]) => indexes.has(a) && indexes.has(b)), selected: scene.kind === 'stop' && scene.stop.xy ? scene.stop.index : null }
}

export function dateLabel(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day || 'Date to confirm'
  const parsed = new Date(`${day}T12:00:00Z`)
  return Number.isFinite(+parsed) ? new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(parsed) : day
}

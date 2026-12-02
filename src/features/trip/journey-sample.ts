import type { JourneyRow } from './journey-story'
import type { Pin } from './ConciergeMap'

export const sampleTitle = 'A weekend in Guangzhou'
export const sampleTimezone = 'Asia/Shanghai'
const visits: { name: string; xy: [number, number]; date: string; start: string; end: string; transport: string; description: string }[] = [
  { name: 'Canton Tower', xy: [113.31917, 23.10847], date: '2027-01-09', start: '09:00', end: '10:30', transport: 'Metro', description: 'Meet on the south bank of the Pearl River and start the weekend beneath the tower.' },
  { name: 'Guangdong Museum', xy: [113.32175, 23.1179], date: '2027-01-09', start: '13:30', end: '15:00', transport: 'Metro', description: 'Cross to the north bank for an afternoon exploring the museum together.' },
  { name: 'Chen Clan Ancestral Hall', xy: [113.2412, 23.1279], date: '2027-01-10', start: '09:30', end: '11:00', transport: 'Metro', description: 'Begin the second day in the old city, with time to look at the carvings in the courtyards.' },
  { name: 'Shamian Island', xy: [113.2353, 23.1108], date: '2027-01-10', start: '15:00', end: '16:30', transport: 'Walk', description: 'Finish the trip with a riverside walk on Shamian Island.' },
]
export const samplePins: Pin[] = visits.map(({ name, date, xy }, index) => ({ index, name, date, xy }))
export const sampleRows: JourneyRow[] = visits.map(({ name, xy, date, start, end, transport, description }, index) => ({
  index, date, activity: { location: name, start: `${date}T${start}:00+08:00`, end: `${date}T${end}:00+08:00`, description, transport },
  points: [{ label: name, precision: 'exact', place: { coordinate: { longitude: xy[0], latitude: xy[1] } } }],
}))

import { describe, expect, it } from 'vitest'
import { buildJourney, journeyView, type JourneyRow } from './journey-story'
import { sampleRows, sampleTimezone } from './journey-sample'

const point = (label: string, precision: JourneyRow['points'][number]['precision'], x=114, y=23) => ({ label, precision, place: { coordinate: { longitude: x, latitude: y } } })
const rows = (points: JourneyRow['points'][]) => points.map((p, i) => ({ ...sampleRows[0], index: i, points: p }))

describe('map journey', () => {
  it('orders every dated visit chronologically, with a chapter per local day and a closing overview', () => {
    const story = buildJourney([...sampleRows].reverse(), sampleTimezone)
    expect(story.scenes.map(s => s.kind)).toEqual(['overview','day','stop','stop','day','stop','stop','end'])
    expect(story.stops.map(s => s.name)).toEqual(sampleRows.map(r => r.activity.location))
    expect(story.days.map(d => d.scene)).toEqual([1,4])
    expect(story.legs).toEqual([[0,1],[2,3]])
    expect(journeyView(story, story.scenes[0]).pins).toHaveLength(4)
    expect(journeyView(story, story.scenes[5])).toMatchObject({selected:2,legs:[[2,3]]})
    expect(journeyView(story, story.scenes[7])).toEqual(journeyView(story, story.scenes[0]))
  })
  it('keeps compound visits and every unresolved activity, without connecting across them', () => {
    const story = buildJourney(rows([[point('Start','exact'),point('Gate','entrance',113)],[],[point('Lunch','area'),point('Centre','city')],[point('End','exact',113.4)]]))
    expect(story.stops.map(s => s.name)).toEqual(['Start','Gate',sampleRows[0].activity.location,'Lunch','Centre','End'])
    expect(story.legs).toEqual([[0,1]])
    expect(journeyView(story, story.scenes[4]).selected).toBeNull()
    expect(journeyView(story, story.scenes[0]).pins.map(p=>p.index)).toEqual([0,1,5])
  })
  it('accepts a single visit, rejects invalid or generic coordinates, and does not join equal coordinates', () => {
    expect(buildJourney([]).scenes).toEqual([{kind:'overview'}])
    expect(buildJourney(rows([[]])).scenes.map(s=>s.kind)).toEqual(['overview','day','stop','end'])
    const story = buildJourney(rows([[point('A','exact')],[point('A','exact')],[point('B','generic')],[point('C','exact',NaN)],[point('Invalid','exact',181)]]))
    expect(story.legs).toEqual([]);expect(journeyView(story,story.scenes[0]).pins).toHaveLength(2)
  })
  it('uses the itinerary time zone rather than the viewer time zone for a visit after midnight', () => {
    const r = {...sampleRows[0], date:'2027-01-11', activity:{...sampleRows[0].activity,start:'2027-01-10T16:30:00Z', end:'2027-01-10T17:00:00Z'}}
    const story=buildJourney([r],'Asia/Shanghai')
    expect(story.days[0].date).toBe('2027-01-11');expect(story.stops[0].time).toMatch(/12:30|00:30/)
  })
})

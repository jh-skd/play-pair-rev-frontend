import { describe, it, expect } from 'vitest'
import { journeyLegs, resolveMode } from './journey-routes'
import { buildJourney } from './journey-story'
import { sampleRows } from './journey-sample'

describe('the authored travel mode owns its incoming leg',()=>{
 it.each([['步行','walk'],['On foot','walk'],['cycling','bike'],['Ride a bike','bike'],['自驾','drive'],['Taxi','drive'],['APM + walk','metro'],['bus and metro','transit'],['坐公交','bus'],['Train',null],['Walk or taxi',null],['taxi and walk',null],['高铁换乘地铁',null],['飞机',null],['',null]])('%s → %s',(a,b)=>expect(resolveMode(a!)).toBe(b))
 it('requests only chronological, located, same-day pairs and keeps the planned mode',()=>{
   const legs=journeyLegs(buildJourney(sampleRows));expect(legs.map(l=>[l.from,l.to,l.mode])).toEqual([[0,1,'metro'],[2,3,'walk']]);expect(legs[0].a).toEqual([113.31917,23.10847])
 })
})

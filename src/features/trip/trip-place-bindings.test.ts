import { describe, expect, it } from 'vitest'
import type { TripPlace } from '../../domain'
import type { MapSubject } from './trip-map-index'
import { bindTripPlaces, exactAmapHit, geocodingInput } from './trip-place-bindings'

const stop: MapSubject = { key: 'new', fingerprint: 'finger', label: 'Enning Road', country: 'CN', city: 'Xiguan', destinations: ['Guangzhou','Xiguan (Liwan old town)'], activityIndex: 2, pointIndex: 1, kind: 'place' }
const legacy: TripPlace = { subject_key:'old', label:'恩宁路', name:'恩宁路', country_code:'CN', kind:'place', precision:'exact', coordinate:{longitude:113.233,latitude:23.117}, place_id:'old-id', source:'wikipedia', confirmed:false, resolved_at:'2026-12-01', address:'' }
describe('trip-local map identity', () => {
  it('keeps the display label after a language change or reorder and retains real precision', () => {
    const out = bindTripPlaces([stop], {old:legacy})
    expect(out.new).toMatchObject({ label:'Enning Road', coordinate:legacy.coordinate, precision:'exact', confirmed:false })
    expect(bindTripPlaces([stop], {old:{...legacy,kind:'transit'}}).new.coordinate).toEqual(legacy.coordinate)
    expect(Object.keys(out)).toEqual(['new']); expect(legacy.subject_key).toBe('old')
    expect(geocodingInput(stop)).toMatchObject({label:'恩宁路', city:'广州', destinations:['广州']})
  })
  it('rejects wrong-city, wrong-kind, conflicting or contradictory cached candidates', () => {
    for (const p of [{...legacy, country_code:'JP'}, {...legacy, coordinate:{longitude:121.483, latitude:31.239}}, {...legacy, kind:'generic' as const}, {...legacy, name:'同名饭店'}, {...legacy, coordinate:null}]) expect(bindTripPlaces([stop], {old:p})).toEqual({})
    expect(bindTripPlaces([stop], {old:legacy, other:{...legacy, coordinate:{longitude:113.29, latitude:23.16}}})).toEqual({})
  })
  it('uses a direct provider hit only for a unique in-city venue; never marks it confirmed', () => {
    const hit = { id:'a', name:'恩宁路', address:'广州市荔湾区', coordinate:legacy.coordinate!, source:'amap' as const }
    expect(exactAmapHit(stop,[hit])).toMatchObject({place_id:'a', confirmed:false, label:'Enning Road'})
    expect(exactAmapHit(stop,[hit, {...hit,id:'b'}])).toBeNull()
    expect(exactAmapHit(stop,[hit, hit])?.place_id).toBe('a')
    expect(exactAmapHit(stop,[{...hit,name:'恩宁路公交站'}])).toBeNull()
    expect(exactAmapHit(stop,[{...hit,address:'上海市'}])).toBeNull()
    expect(exactAmapHit(stop,[hit,{...hit,id:'b',coordinate:{longitude:113.26,latitude:23.12}}])).toBeNull()
    expect(exactAmapHit({...stop,label:'Near the hotel'},[hit])).toBeNull()
  })
  it('never moves a manually selected current point or applies aliases in another city', () => {
    const chosen={...legacy,subject_key:'new',confirmed:true,place_id:'chosen'}
    expect(bindTripPlaces([stop],{old:legacy,new:chosen}).new).toBe(chosen)
    for (const change of [{city:'Beijing'},{destinations:['Guangzhou','Beijing']},{country:'GB'}, {kind:'generic' as const}]) {
      const other={...stop,...change}; expect(bindTripPlaces([other],{old:legacy})).toEqual({});expect(geocodingInput(other).label).toBe(stop.label)
    }
  })
  it('a failed current lookup cannot hide a valid historical point; areas do not become exact', () => {
    expect(bindTripPlaces([stop],{new:{...legacy,coordinate:null,precision:'unresolved'},old:legacy}).new.coordinate).toEqual(legacy.coordinate)
    expect(bindTripPlaces([{...stop,label:'Around Shamian Island'}], {old:{...legacy,label:'沙面岛周边',name:'沙面岛',precision:'area'}}).new.precision).toBe('area')
  })
})

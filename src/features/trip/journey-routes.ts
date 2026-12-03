import { mapConnection } from './map-intent'
import { useEffect, useMemo, useState } from 'react'
import type { JourneyStory } from './journey-story'

export type RouteMode = 'walk' | 'bike' | 'drive' | 'metro' | 'bus' | 'transit'
export type GeometryPart = { mode: RouteMode; label: string; metres: number; path: [number, number][] }
export type Geometry = { status: 'ready'; source: string; saved: boolean; parts: GeometryPart[] } | { status: 'unavailable'; reason: string }
export type RouteLeg = { from: number; to: number; key: string; mode: RouteMode | null; a: [number, number]; b: [number, number] }
export const routeNames: Record<RouteMode, string> = { walk: 'Walk', bike: 'Cycle', drive: 'Drive', metro: 'Metro', bus: 'Bus', transit: 'Public transport' }
export function resolveMode(value: string): RouteMode | null {
  const s=value.trim().toLowerCase()
  if (!s || /\b(?:or|either|maybe|not|no)\b|或者|或是|或|不要|不坐|不乘/.test(s)) return null
  const rail=/\b(?:metro|subway|underground|apm|mtr)\b|地铁|轨道交通|捷运/.test(s)
  const bus=/\b(?:bus|coach)\b|公交|巴士|公车/.test(s)
  const bike=/\b(?:bike|bicycle|cycle|cycling|biking)\b|骑行|骑车|自行车/.test(s)
  const drive=/\b(?:drive|driving|car|taxi|cab|rideshare|uber)\b|开车|自驾|打车|出租车|网约车/.test(s)
  const walk=/\b(?:walk|walking|foot|stroll|hike|hiking)\b|步行|徒步|走路/.test(s)
  if (/\b(?:flight|plane|ferry|airplane|high.speed|railway)\b|飞机|航班|高铁|动车|轮渡|渡船/.test(s)) return null
  if ((rail||bus)&&(bike||drive) || bike&&drive || (bike||drive)&&walk) return null
  if (rail&&bus) return 'transit'
  if (rail) return 'metro'; if (bus) return 'bus'; if (bike) return 'bike'; if (drive) return 'drive'
  if (/\b(?:public transport|public transit)\b|公共交通/.test(s)) return 'transit'
  return walk?'walk':null
}
export function journeyLegs(story: JourneyStory): RouteLeg[] {
  return story.legs.map(([from,to])=>{
    const a=story.stops[from].xy!, b=story.stops[to].xy!, mode=resolveMode(story.stops[to].transport)
    return {from,to,a,b,mode,key:`${mode}:${a.join(',')};${b.join(',')}`}
  })
}
export function useJourneyRoutes(story: JourneyStory, focus: number | null = null, enabled = true) {
  const legs=useMemo(()=>journeyLegs(story),[story])
  const [values,setValues]=useState<Record<string,Geometry>>({})
  // Register the active incoming leg first; a distant, slow leg must not hold the next shot hostage.
  const ordered=[...legs].sort((a,b)=>Number(b.to===focus)-Number(a.to===focus))
  const job=enabled ? ordered.find(l=>!values[l.key]) : undefined
  const request=JSON.stringify((job?[job]:[]).map(({key,mode,a,b})=>({key,mode,a,b})))
  const [retry,again]=useState(0)
  useEffect(()=>{
    const controller=new AbortController()
    async function resolve(){
      const rows: Pick<RouteLeg,'key'|'mode'|'a'|'b'>[]=JSON.parse(request)
      for(const {key,mode,a,b} of new Map(rows.map(row=>[row.key,row])).values()){
        if(controller.signal.aborted)return
        let value:Geometry={status:'unavailable',reason:mode?'provider':'unknown-mode'}
        if(mode && mapConnection)try{
          const response=await fetch(mapConnection.route,{method:'POST',credentials:'omit',referrerPolicy:'origin',signal:controller.signal,headers:{'Content-Type':'application/json','X-PlayPair-Route':'preview'},body:JSON.stringify({mode,from:a,to:b})})
          if(response.ok){const body=await response.json();if(body?.status==='unavailable' || (body?.status==='ready' && Array.isArray(body.parts)&&body.parts.length&&body.parts.every((p:GeometryPart)=>Array.isArray(p.path)&&p.path.length>=2)))value=body}
        }catch{/* Only genuine provider geometry is drawn. */}
        if(controller.signal.aborted)return
        setValues(old=>({...old,[key]:value}))
      }
    }
    void resolve();return()=>controller.abort()
  },[request,retry])
  return {legs,values,retry:()=>{setValues({});again(n=>n+1)}}
}
export const metresLabel=(n:number)=>n<1000?`${Math.round(n)} m`:`${(n/1000).toFixed(1)} km`

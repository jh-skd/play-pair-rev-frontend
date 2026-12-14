import { useEffect, useRef, useState } from 'react'
import { mapConnection } from './map-intent'
import { MapPin, Maximize2, Minimize2 } from 'lucide-react'
import { type MapIntent, type MapRequest } from './map-intent'
import './concierge-map.css'
const mapOrigin = mapConnection?.origin ?? ''
export type Pin = { index:number; name:string; date:string; xy:[number,number] | null; precision?:string }
type View = { day:string; index:number|null; serial:number; action:'none'|'fit'|'focus'; notice:string }
function change(v:View, c:MapIntent, pins:Pin[]):View {
  const days=[...new Set(pins.map(p=>p.date))].sort();const base={...v,serial:v.serial+1,action:'none' as const}
  if(c.kind==='open')return {...base,notice:'Map open. Drag to explore or select a stop.'}
  if(c.kind==='fit')return {...base,day:'',index:null,action:'fit',notice:pins.some(p=>p.xy)?'Showing all located stops.':'There are no located stops to fit yet.'}
  if(c.kind==='day'){const day=days[c.number-1];if(!day)return {...base,notice:`Day ${c.number} is not in this itinerary yet.`};return {...base,day,index:null,action:'fit',notice:pins.some(p=>p.date===day&&p.xy)?`Showing Day ${c.number} on the map.`:`Day ${c.number} has no located stops yet.`}}
  if(c.kind!=='place')return base
  const name=c.name.toLocaleLowerCase(), match=pins.filter(p=>p.name.toLocaleLowerCase().includes(name));const ids=[...new Set(match.map(p=>p.index))];if(ids.length!==1)return {...base,notice:ids.length?'Several stops match. Pick one from the list.':'No matching stop in this itinerary. Try a name from the list.'};const p=match[0];return {...base,day:p.date,index:p.index,action:'focus',notice:p.xy?`Selected: ${p.name}`:`${p.name} has no confirmed location yet. Use Places to locate it.`}
}
export function ConciergeMap({pins,center,request,onPick}:{pins:Pin[];center?:[number,number];request?:MapRequest|null;onPick?:(index:number)=>void}){
 const frame=useRef<HTMLIFrameElement>(null),[phase,setPhase]=useState<'loading'|'ready'|'tiles'|'error'>('loading'),[attempt,retry]=useState(0),[expanded,expand]=useState(false)
 const ready=phase==='ready'||phase==='tiles'
 const [v,set]=useState<View>({day:'',index:null,serial:0,action:'none',notice:''});const [seen,setSeen]=useState(-1)
 if(request&&request.id!==seen){setSeen(request.id);set(change(v,request.intent,pins))}
 const days=[...new Set(pins.map(p=>p.date))].sort(),visible=pins.filter(p=>!v.day||v.day===p.date),rows=visible.filter((p,i,a)=>a.findIndex(x=>x.index===p.index)===i)
 const data=JSON.stringify({channel:'pp-map-v1',kind:'view',pins:visible.filter(p=>p.xy),center,selected:v.index,serial:v.serial,action:v.action});
 useEffect(()=>{if(ready)frame.current?.contentWindow?.postMessage(JSON.parse(data),mapOrigin)},[ready,data])
 useEffect(()=>{function receive(e:MessageEvent){if(e.origin!==mapOrigin||e.source!==frame.current?.contentWindow||e.data?.channel!=='pp-map-v1')return;const d=e.data;if(d.kind==='ready')setPhase(p=>p==='tiles'?'tiles':'ready');if(d.kind==='tiles')setPhase('tiles');if(d.kind==='error')setPhase('error');if(d.kind==='inspect'&&Number.isFinite(d.lng)&&Number.isFinite(d.lat))set(s=>({...s,index:null,action:'none',notice:`Map point: ${d.lat.toFixed(4)}, ${d.lng.toFixed(4)} (AMap). Not added to the itinerary.`}));if(d.kind==='pick'){const p=visible.find(p=>p.index===d.index);if(p){set(s=>({...s,index:p.index,action:'none',notice:`Selected: ${p.name}`}));onPick?.(p.index)}}}window.addEventListener('message',receive);return ()=>window.removeEventListener('message',receive)},[visible,onPick]);
 useEffect(()=>{if(phase==='tiles'||phase==='error')return;const t=setTimeout(()=>setPhase('error'),20000);return ()=>clearTimeout(t)},[attempt,phase]);
 useEffect(()=>{if(!expanded)return;const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')expand(false)};window.addEventListener('keydown',esc);return()=>window.removeEventListener('keydown',esc)},[expanded]);
 function focus(p:Pin){onPick?.(p.index);set(s=>({...s,index:p.index,action:'focus',serial:s.serial+1,notice:p.xy?`Selected: ${p.name}`:'Location not confirmed. Open Places to choose a position.'}))}
 return <section className={'concierge-map'+(expanded?' cm-expanded':'')} aria-label="Trip street map" data-map-phase={phase}><header><div><small>TRIP TOOLS / STREET MAP</small><strong>Explore your trip</strong></div><button type="button" aria-label={expanded?'Minimise map':'Expand map'} onClick={()=>expand(!expanded)}>{expanded?<Minimize2 size={17}/>:<Maximize2 size={17}/>}</button></header><div className="cm-bar"><button type="button" aria-pressed={!v.day} onClick={()=>set({...v,day:'',index:null,action:'none',notice:''})}>All days</button>{days.map((day,i)=><button type="button" key={day} aria-pressed={v.day===day} onClick={()=>set({...v,day,index:null,action:'none',notice:''})}>Day {i+1}</button>)}<button type="button" disabled={!visible.some(p=>p.xy)} onClick={()=>set({...v,action:'fit',serial:v.serial+1,notice:'Fitted the visible stops.'})}>Fit stops</button></div>
 <iframe sandbox="allow-scripts allow-same-origin" referrerPolicy="origin" key={attempt} ref={frame} title="AMap street map" src={mapOrigin+'/trip.html'} onLoad={()=>frame.current?.contentWindow?.postMessage({channel:'pp-map-v1',kind:'hello'},mapOrigin)} />{phase==='error'&&<p role="alert">Street map unavailable. Your itinerary is still here. {mapConnection?.settings && <><a href={mapConnection.settings} target="_blank" rel="noreferrer">Map settings</a> · </>}<button onClick={()=>{setPhase('loading');retry(attempt+1)}}>Retry</button></p>}
 <div className="cm-list">{rows.map(p=><button type="button" key={p.index} aria-pressed={v.index===p.index} onClick={()=>focus(p)}><span>{p.index+1}</span>{p.name}<small>{!p.xy?'Not located':p.precision&&['city','area','entrance'].includes(p.precision)?p.precision+' reference':''}</small></button>)}</div><p className="cm-note" role="status"><MapPin size={14}/>{v.notice||(rows.length?'Select a stop to focus it, or click the street map to inspect a point.':'Browse freely. Stops will appear when your itinerary has places.')}</p></section>
}

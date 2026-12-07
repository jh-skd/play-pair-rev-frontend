import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Clock3, MapPin, Pause, Play, RotateCcw, X } from 'lucide-react'
import { metresLabel, routeNames, useJourneyRoutes } from './journey-routes'
import { JourneyStreetMap } from './JourneyStreetMap'
import { buildJourney, dateLabel, type JourneyRow, type JourneyScene } from './journey-story'
import './journey-film.css'

type Props = { title: string; rows: JourneyRow[]; timezone?: string; edition: 'sample' | 'published' | 'draft' }
const media = '(prefers-reduced-motion: reduce)'
const reducedSnapshot = () => window.matchMedia(media).matches
function subscribeMotion(notify: () => void) {
  const mq = window.matchMedia(media); mq.addEventListener('change', notify)
  return () => mq.removeEventListener('change', notify)
}
const dwell = (scene: JourneyScene) => scene.kind === 'stop' ? 4400 : 2300
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const number = (n: number) => String(n).padStart(2, '0')

export function JourneyFilm({ title, rows, timezone, edition, onClose }: Props & { onClose?: () => void }) {
  const story = useMemo(() => buildJourney(rows, timezone), [rows, timezone])
  const [cursor, setCursor] = useState({ pos: 0, running: false, serial: 0, travel: false })
  const pos = Math.min(cursor.pos, story.scenes.length - 1)
  const scene = story.scenes[pos]
  const [routePermission,setRoutePermission]=useState(edition==='sample')
  const {legs,values:routes,retry:retryRoutes}=useJourneyRoutes(story,scene.kind==='stop'?scene.stop.index:null,routePermission)
  const [segment,setSegment]=useState({serial:-1,part:-1})
  const last = story.scenes.length - 1
  const stop = scene.kind === 'stop' ? scene.stop : null
  const incoming=stop ? legs.find(l=>l.to===stop.index) : undefined
  const route=incoming ? routes[incoming.key] : undefined
  const firstStopOfDay=stop && story.days.find(d=>d.date===stop.day)?.stops[0]?.stop.index===stop.index
  const readyCount=legs.filter(l=>routes[l.key]?.status==='ready').length
  const pendingCount=legs.filter(l=>!routes[l.key]).length
  const dayKey = scene.kind === 'day' ? scene.day : stop?.day
  const dayIndex = story.days.findIndex(d => d.date === dayKey)
  const day = story.days[dayIndex]
  const located = story.stops.filter(s => s.xy).length
  const reduced = useSyncExternalStore(subscribeMotion, reducedSnapshot, () => true)
  const [mapLoading, setMapLoading] = useState(true)
  const waiting = (mapLoading && located > 0) || (!!incoming && !route)
  const duration = route?.status==='ready' ? (route.parts.length>1 ? 8300 : 6900) : dwell(scene)
  const elapsed = useRef({ serial: -1, spent: 0 })
  const rail = useRef<HTMLElement>(null)
  const seek = useCallback((next: number) => {
    setCursor(s => ({ pos: Math.max(0, Math.min(last, next)), running: false, travel: false, serial: s.serial + 1 }))
  }, [last])
  const pause = useCallback(() => setCursor(s => s.running ? { ...s, running: false } : s), [])
  const pick = useCallback((index: number) => {
    const at = story.scenes.findIndex(s => s.kind === 'stop' && s.stop.index === index)
    if (at >= 0) seek(at)
  }, [story, seek])
  // A pause freezes the remainder of this scene, not just the interval until a new timer starts.
  useEffect(() => {
    if (!cursor.running || pos >= last || waiting) return
    if (elapsed.current.serial !== cursor.serial) elapsed.current = { serial: cursor.serial, spent: 0 }
    const timerState = elapsed.current, start = performance.now()
    const timeout = window.setTimeout(() => setCursor(s => {
      if (!s.running || s.serial !== cursor.serial) return s
      return { pos: pos + 1, serial: s.serial + 1, travel: true, running: pos + 1 < last }
    }), Math.max(0, duration - timerState.spent))
    return () => { clearTimeout(timeout); timerState.spent += performance.now() - start }
  }, [cursor.running, cursor.serial, duration, pos, last, waiting]) // location resolution must not reset the clock
  useEffect(() => {
    const changed = () => { if (document.hidden) pause() }
    document.addEventListener('visibilitychange', changed)
    return () => document.removeEventListener('visibilitychange', changed)
  }, [pause])
  useEffect(() => {
    const nav = rail.current, selected = nav?.querySelector<HTMLElement>('[aria-current="step"]')
    if (!nav || !selected || nav.scrollHeight <= nav.clientHeight) return
    const box = nav.getBoundingClientRect(), row = selected.getBoundingClientRect()
    if (row.bottom > box.bottom) nav.scrollTop += row.bottom - box.bottom + 5
    else if (row.top < box.top) nav.scrollTop -= box.top - row.top + 5
  }, [pos])
  function toggle() {
    if (cursor.running) return pause()
    if (!routePermission) setRoutePermission(true)
    setCursor(s => pos === last ? { pos: 0, running: true, travel: false, serial: s.serial + 1 } : { ...s, running: true })
  }
  const complete = scene.kind === 'end'
  const playText = complete ? 'Replay journey' : cursor.running ? 'Pause' : pos === 0 ? 'Play journey' : 'Resume'
  const kicker = stop ? `Day ${dayIndex + 1} / Stop ${number(stop.index + 1)}` : day ? `Chapter ${number(dayIndex + 1)}` : complete ? 'Closing view' : 'Opening view'
  const heading = stop?.name ?? (day ? `Day ${dayIndex + 1} · ${dateLabel(day.date)}` : complete ? 'Journey complete' : 'The whole journey')
  const description = stop?.description || (stop ? '' : day ? day.stops.map(({ stop: s }) => s.name).join(' → ') : complete ? 'Replay the trip, or choose a stop to explore it again.' : 'Press play to follow the visits in order, or choose a stop from the itinerary.')
  return <section className="jf" lang="en" aria-label="Journey preview">
    <header className="jf-header"><div><p className="jf-brand"><span>PLAYPAIR</span> / JOURNEY PREVIEW</p><h1>{title || 'Trip itinerary'}</h1>
      <p className="jf-meta">{count(story.days.length, 'day')}<i>·</i>{count(story.stops.length, 'stop')}<i>·</i>{located} on map{timezone && <><i>·</i>{timezone}</>}</p></div>
      <div className="jf-header-end"><span className="jf-edition">{edition === 'published' ? <Check size={14} aria-hidden="true" /> : <MapPin size={14} aria-hidden="true" />}{edition === 'sample' ? 'Sample itinerary' : edition === 'published' ? 'Published itinerary' : 'Draft rehearsal'}</span>
      {onClose ? <button type="button" className="jf-square" aria-label="Close journey preview" onClick={onClose}><X size={20} /></button> : <a className="jf-back" href="/preview/map-concierge"><ArrowLeft size={14} /> Map controls</a>}</div></header>
    <div className="jf-layout"><div className="jf-stage">
      <JourneyStreetMap legs={legs} routes={routes} onSegment={setSegment} story={story} scene={scene} serial={cursor.serial} running={cursor.running} travel={cursor.travel} reduced={reduced} onLoading={setMapLoading} onPick={pick} onInterrupt={pause} onClose={onClose} />
      <div className="jf-legend"><span className="jf-line jf-line-walk" aria-hidden="true"/> Walk <span className="jf-line jf-line-ride" aria-hidden="true"/> Ride <span className="jf-route-credit">Routes: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">Fix the map</a> · {legs.length ? `${readyCount}/${legs.length} mapped route legs` : 'No adjacent pinned stops on the same day'}{routePermission && pendingCount ? ' · Loading…' : ''}</span></div>
      <div className="jf-caption" aria-live={cursor.running ? 'off' : 'polite'} aria-atomic="true"><p className="jf-kicker">{kicker}</p><h2>{heading}</h2>
        {stop && <p className="jf-stop-meta"><Clock3 size={14} />{stop.time || 'Time to confirm'}{stop.transport && <> · {stop.transport}</>}{stop.precision === 'entrance' && <> · Entrance pin</>}</p>}
        {route?.status==='ready' && <div className="jf-arrival"><p><b>{route.parts.map((p,i)=><span key={i} className={segment.serial===cursor.serial&&segment.part===i?'jf-active-mode':undefined}>{i>0?' → ':''}{routeNames[p.mode]}</span>)}</b> · {metresLabel(route.parts.reduce((a,p)=>a+p.metres,0))} <small> · {route.source}</small></p><p className="jf-route-detail">{segment.serial===cursor.serial && route.parts[segment.part] ? route.parts[segment.part].label : (route.parts.find(p=>p.mode==='metro')?.label ?? route.parts[0].label)}</p></div>}
        {routePermission && incoming && !route && <p className="jf-route-detail">Looking up the planned route…</p>}
        {route?.status==='unavailable' && <p className="jf-route-detail">{route.reason==='transit-not-sourced'?'No verified transit path is available for this pair.':route.reason==='unknown-mode'?'No single supported travel mode is specified.':'No verified route was returned.'} No line is drawn.{incoming?.mode && !['transit-not-sourced','unknown-mode'].includes(route.reason) && <button type="button" onClick={retryRoutes}>Retry route</button>}</p>}
        {stop && firstStopOfDay && <p className="jf-route-detail">First stop of the day · No incoming route.</p>}
        {description && <p className="jf-description">{description}</p>}
        {stop && !stop.xy && <p className="jf-missing"><MapPin size={14} />{stop.precision === 'area' || stop.precision === 'city' ? 'Only an approximate area is known; no venue pin is shown.' : 'No confirmed location. This stop stays on the timeline.'}</p>}
      </div>
      {!routePermission && legs.length>0 && <p className="jf-consent">Playing this trip can send stop coordinates to the OpenStreetMap routing service, not names or chats. <button type="button" onClick={()=>setRoutePermission(true)}>Load routes without playing</button></p>}
      <div className="jf-transport"><button type="button" className="jf-play" onClick={toggle} disabled={!last}>{complete ? <RotateCcw size={17} /> : cursor.running ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}{playText}</button>
        <div className="jf-meter"><label htmlFor="jf-progress">{waiting && cursor.running ? (mapLoading ? 'Waiting for map…' : 'Looking up route…') : `Scene ${pos + 1} of ${story.scenes.length}`}</label><progress id="jf-progress" value={pos + 1} max={story.scenes.length}/></div>
        <button type="button" className="jf-square" aria-label="Previous scene" disabled={!pos} onClick={() => seek(pos - 1)}><ChevronLeft size={19} /></button><button type="button" className="jf-square" aria-label="Next scene" disabled={pos >= last} onClick={() => seek(pos + 1)}><ChevronRight size={19} /></button>
      </div></div>
      <nav ref={rail} className="jf-rail" aria-label="Itinerary timeline"><h2>Itinerary</h2>
        <button className="jf-overview" type="button" aria-current={scene.kind === 'overview' || complete ? 'step' : undefined} onClick={() => seek(0)}><MapPin size={15} /> Whole trip <span>{count(story.days.length, 'day')}</span></button>
        {story.days.map((d, i) => <div key={d.date} className="jf-day"><button type="button" className="jf-day-btn" aria-current={scene.kind === 'day' && dayKey === d.date ? 'step' : undefined} onClick={() => seek(d.scene)}><b>Day {number(i + 1)}</b><span>{dateLabel(d.date)}</span></button>
          <ol>{d.stops.map(({ stop: s, scene: at }) => <li key={s.index}><button type="button" className="jf-row" aria-current={pos === at ? 'step' : undefined} onClick={() => seek(at)}><span className="jf-num">{number(s.index + 1)}</span><span><strong>{s.name}</strong><small>{s.time || 'Time to confirm'}{!s.xy ? ' · No pin' : ''}</small></span></button></li>)}</ol></div>)}
        {!last && <p>No scheduled visits yet.</p>}
      </nav></div>
  </section>
}

export function JourneyFilmDialog({ onClose, ...props }: Props & { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = ref.current, opener = document.activeElement
    element?.showModal()
    return () => { element?.close(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus() }
  }, [])
  return createPortal(<dialog ref={ref} className="jf-dialog" aria-label="Itinerary map film" onCancel={e => { e.preventDefault(); onClose() }}><JourneyFilm {...props} onClose={onClose}/></dialog>, document.body)
}

import { useEffect, useRef, useState } from 'react'
import { mapConnection } from './map-intent'
import { MapPinOff } from 'lucide-react'
import { journeyView, type JourneyScene, type JourneyStory } from './journey-story'

import type { RouteLeg, Geometry } from './journey-routes'

const origin = mapConnection?.origin ?? ''
const channel = 'pp-map-v1'

type Props = { legs: RouteLeg[]; routes: Record<string,Geometry>; onSegment: (segment: {serial:number; part:number}) => void; story: JourneyStory; scene: JourneyScene; serial: number; running: boolean; travel: boolean; reduced: boolean;
  onLoading: (loading: boolean) => void; onPick: (index: number) => void; onInterrupt: () => void; onClose?: () => void }

export function JourneyStreetMap({ legs, routes, onSegment, story, scene, serial, running, travel, reduced, onLoading, onPick, onInterrupt, onClose }: Props) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'tiles' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const view = journeyView(story, scene)
  const inView = new Set(view.pins.map(pin=>pin.index))
  const tracks = legs.flatMap(leg=>{
    const route = routes[leg.key]
    return inView.has(leg.from) && inView.has(leg.to) && route?.status==='ready' ? [{from:leg.from,to:leg.to,parts:route.parts}] : []
  })
  const message = JSON.stringify({ channel, kind: 'journey-scene', pins:view.pins, selected:view.selected, tracks, serial, stage: scene.kind, running, travel, reduced })
  const hasPins = story.stops.some(s => s.xy)
  const ready = status === 'ready' || status === 'tiles'
  const loading = hasPins && (status === 'loading' || status === 'ready')
  useEffect(() => { onLoading(loading) }, [loading, onLoading])
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== origin || event.data?.channel !== channel) return
      const data = event.data
      switch (data.kind) {
        case 'ready': setStatus(s => s === 'tiles' ? s : 'ready'); break
        case 'tiles': setStatus('tiles'); break
        case 'error': setStatus('error'); break
        case 'interrupt': onInterrupt(); break
        case 'escape': onClose?.(); break
        case 'segment': if(Number.isSafeInteger(data.part) && Number.isSafeInteger(data.serial)) onSegment({serial:data.serial,part:data.part}); break
        case 'pick': if (Number.isSafeInteger(data.index)) onPick(data.index); break
      }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [onPick, onInterrupt, onClose, onSegment])
  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage(JSON.parse(message), origin)
  }, [message, ready])
  useEffect(() => {
    if (!hasPins || status === 'tiles' || status === 'error') return
    const timer = window.setTimeout(() => setStatus('error'), 20000)
    return () => clearTimeout(timer)
  }, [hasPins, status, attempt])

  return <div className="jf-map" aria-label="Journey street map">
    {hasPins && <iframe sandbox="allow-scripts allow-same-origin" referrerPolicy="origin" ref={frame} key={attempt} title="Journey on AMap" tabIndex={view.pins.length && status !== 'error' ? 0 : -1} src={`${origin}/trip.html`} onLoad={() => frame.current?.contentWindow?.postMessage({ channel, kind: 'hello' }, origin)} />}
    {(!view.pins.length || status === 'error') && <div className="jf-map-notice" role="status"><MapPinOff size={25} aria-hidden="true" />
      <strong>{!view.pins.length ? 'No venue pins for this view' : 'Street map unavailable'}</strong>
      <span>{!view.pins.length ? 'The visits and their times are still in the itinerary.' : 'You can still play every stop on the timeline.'}</span>
      {hasPins && view.pins.length > 0 && status === 'error' && <span>{mapConnection?.settings && <><a href={mapConnection.settings} target="_blank" rel="noreferrer">Map settings</a> · </>}<button type="button" onClick={() => { setStatus('loading'); setAttempt(n => n + 1) }}>Retry street map</button></span>}
    </div>}
  </div>
}

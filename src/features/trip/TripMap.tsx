import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { MapPin, Maximize2, Minimize2, RefreshCw } from 'lucide-react'
import type { GlobalPlace, PlanDraft } from '../../domain'
import { getStoredLocale, translate as t } from '../../i18n'
import { formatClock, formatDateInTimezone } from '../../lib/format'
import type { MapPoint, MapStatus, MapStop } from './use-trip-map'
import './TripMap.css'

const ESRI_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'
const ESRI_ATTRIBUTION = 'Tiles © Esri — Esri, HERE, Garmin, © OpenStreetMap contributors'

export function TripMap({ draft, selected, onSelect, stops, status, pending, destination, retry }: {
  draft: PlanDraft
  selected: number | null
  onSelect: (index: number) => void
  stops: MapStop[]
  status: MapStatus
  pending: number
  destination: GlobalPlace | null
  retry: () => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markersRef = useRef<Map<string, L.Marker>>(new Map())
  const primaryMarkersRef = useRef<Map<number, L.Marker>>(new Map())
  const layerRef = useRef<L.LayerGroup | null>(null)
  const fittedRef = useRef(false)
  const [day, setDay] = useState('')
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    if (!container.current || mapRef.current) return
    const map = L.map(container.current, { center: [25, 120], zoom: 4, zoomControl: true, attributionControl: true, zoomAnimation: false })
    L.tileLayer(ESRI_TILES, { maxZoom: 19, attribution: ESRI_ATTRIBUTION }).addTo(map)
    mapRef.current = map
    const markerMap = markersRef.current
    const primaryMarkers = primaryMarkersRef.current
    let removed = false
    const observer = new ResizeObserver(() => { if (!removed) map.invalidateSize() })
    observer.observe(container.current)
    return () => {
      removed = true
      observer.disconnect()
      map.stop()
      map.closePopup()
      layerRef.current?.remove()
      layerRef.current = null
      markerMap.clear()
      primaryMarkers.clear()
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    layerRef.current?.remove()
    layerRef.current = null
    markersRef.current.clear()
    primaryMarkersRef.current.clear()
    if (status !== 'ready') return
    const layer = L.layerGroup().addTo(map)
    layerRef.current = layer
    const visible = stops.filter((stop) => !day || stop.date === day)
    const points: L.LatLngExpression[] = []
    for (const stop of visible) {
      for (const point of stop.points) {
        if (!point.place) continue
        const latlng: L.LatLngExpression = [point.place.coordinate.latitude, point.place.coordinate.longitude]
        points.push(latlng)
        const marker = L.marker(latlng, {
          icon: L.divIcon({ className: `trip-map-marker is-${point.precision}`, html: `<span>${stop.index + 1}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] }),
          title: point.place.name,
          riseOnHover: true,
        })
        marker.on('click', () => onSelect(stop.index))
        marker.on('add', () => {
          const element = marker.getElement()
          if (!element) return
          element.setAttribute('role', 'button')
          element.setAttribute('tabindex', '0')
          element.setAttribute('aria-label', `${t('查看地点')}：${point.place?.name ?? point.label}${precisionLabel(point.precision)}`)
          element.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            onSelect(stop.index)
            marker.openPopup()
          })
        })
        marker.bindPopup(popupContent(stop, point))
        marker.addTo(layer)
        markersRef.current.set(point.key, marker)
        if (!primaryMarkersRef.current.has(stop.index)) primaryMarkersRef.current.set(stop.index, marker)
      }
    }
    if (points.length > 1) {
      L.polyline(points, { color: '#5f8a62', weight: 3, opacity: .6, dashArray: '7 8' }).addTo(layer)
    }
    if (points.length && !fittedRef.current) {
      map.fitBounds(L.latLngBounds(points).pad(.25), { maxZoom: 14 })
      fittedRef.current = true
    } else if (!points.length && destination) {
      map.setView([destination.coordinate.latitude, destination.coordinate.longitude], 10)
    }
  }, [day, destination, onSelect, status, stops])

  useEffect(() => { fittedRef.current = false }, [day])

  useEffect(() => {
    if (selected === null) return
    const marker = primaryMarkersRef.current.get(selected)
    if (marker && mapRef.current) {
      mapRef.current.flyTo(marker.getLatLng(), 15)
      marker.openPopup()
    }
  }, [selected])

  useEffect(() => {
    const timer = window.setTimeout(() => mapRef.current?.invalidateSize(), 220)
    return () => window.clearTimeout(timer)
  }, [expanded])

  const days = [...new Set(stops.map((stop) => stop.date))].sort()
  const selectedStop = selected !== null ? stops.find((stop) => stop.index === selected) : null
  const viewpoint = selectedStop?.points.find((point) => point.place)?.place

  return <div className={`trip-map-panel ${expanded ? 'is-expanded' : ''}`}>
    <div className="trip-map-toolbar">
      <div className="trip-map-days" role="group" aria-label={t('按天查看地点')}>
        <button type="button" className={!day ? 'active' : ''} aria-pressed={!day} onClick={() => setDay('')}>{t('全部')}</button>
        {days.map((value) => <button type="button" key={value} className={day === value ? 'active' : ''} aria-pressed={day === value} onClick={() => setDay(value)}>{formatDateInTimezone(stops.find((stop) => stop.date === value)?.activity.start ?? value, draft.timezone)}</button>)}
      </div>
      <button type="button" className="trip-map-expand" aria-label={expanded ? t('收起大地图') : t('展开大地图')} onClick={() => setExpanded((value) => !value)}>{expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
    </div>
    <div className="trip-map-canvas-wrap">
      <div ref={container} className="trip-map-canvas" aria-label={t('真实地点地图')} />
      {(status === 'loading' || pending > 0) && <div className="trip-map-progress" role="status">
        {status === 'loading' ? t('正在读取已保存地点…') : t(`正在补查 ${pending} 个地点…`)}
      </div>}
      {status === 'failed' && <div className="trip-map-progress is-warning"><MapPin size={14} /><span>{t('地点服务暂时不可用，已保存地点仍可查看。')}</span><button type="button" onClick={retry}><RefreshCw size={12} />{t('重试')}</button></div>}
    </div>
    <div className="trip-map-foot">
      <span>{t('行程顺序示意 · 未接入真实路线规划')}</span>
      {viewpoint && <a href={`https://www.openstreetmap.org/?mlat=${viewpoint.coordinate.latitude}&mlon=${viewpoint.coordinate.longitude}#map=16/${viewpoint.coordinate.latitude}/${viewpoint.coordinate.longitude}`} target="_blank" rel="noreferrer">{t('在地图中打开')}</a>}
    </div>
  </div>
}

function precisionLabel(precision: MapPoint['precision']) {
  const wrap = (label: string) => getStoredLocale() === 'en' ? ` (${label})` : `（${label}）`
  switch (precision) {
    case 'city': return wrap(t('城市参考'))
    case 'entrance': return wrap(t('景区入口参考'))
    case 'area': return wrap(t('区域参考'))
    case 'unresolved': return wrap(t('位置待确认'))
    default: return ''
  }
}

function popupContent(stop: MapStop, point: MapPoint) {
  const root = document.createElement('div')
  const title = document.createElement('strong')
  title.textContent = `${point.place?.name ?? point.label}${precisionLabel(point.precision)}`
  const time = document.createElement('small')
  time.textContent = `${stop.date} · ${formatClock(stop.activity.start)} · ${point.label}`
  root.append(title, document.createElement('br'), time)
  return root
}

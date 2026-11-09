import { useEffect, useId, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { ArrowDown, ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUp, Clock3, Footprints, LocateFixed, MapPin, Minus, Plus, Search, X } from 'lucide-react'
import type { components } from '../../api/openapi'
import { ApiError, api } from '../../lib/api'
import { getStoredLocale, translate as t } from '../../i18n'
import { fitMapViewport, isSupportedCoordinate, mapMarkerLabel, MAP_HEIGHT, MAP_WIDTH, MAX_MAP_ZOOM, MIN_MAP_ZOOM, panMapViewport, panMapViewportByPixels, zoomMapViewport, type MapViewport, type PanDirection } from './map-viewport'
import { CITY_SEARCH_LIMIT, normalizePlaceSearch, placeSearchKeyword, PLACE_SEARCH_LIMIT } from './place-search'
import { availableMapPlaces, createWalkingQuery, walkingEndpoints, type WalkingQueryState } from './map-walking'
import './TripMap.css'

type Place = components['schemas']['Place']
type PendingImage = { id: number; url: string }
type MapDrag = { pointerId: number; startX: number; startY: number; deltaX: number; deltaY: number; width: number; height: number; viewport: MapViewport; moved: boolean }

function mapFailure(error: unknown, search = false): string {
  if (error instanceof ApiError) {
    if (error.status === 400 || error.status === 422) return t(search ? '请检查城市与关键词。地图搜索仅支持中国大陆城市；城市最多 40 个字符，关键词最多 80 个字符。' : '地图位置或缩放范围不受支持，请重新居中或移除地点后重试。')
    if (error.status === 429) return t('地图请求过于频繁，请稍后再试。')
    if (error.status === 503) return t('地图服务暂时不可用，请稍后重试。')
  }
  return t(search ? '无法搜索地点，请检查网络后重试。' : '地图暂时未能载入，请重试。')
}

export function TripMap({ token, suggestions, verifiedPlaces = [], focusRequest = 0, onUnauthorized }: {
  token: string
  suggestions: string[]
  verifiedPlaces?: Place[]
  focusRequest?: number
  onUnauthorized: () => void
}) {
  const id = useId()
  const [city, setCity] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Place[]>([])
  const [searched, setSearched] = useState(false)
  const [searchBusy, setSearchBusy] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [places, setPlaces] = useState<Place[]>([])
  const [viewport, setViewport] = useState<MapViewport | null>(null)
  const [imageUrl, setImageUrl] = useState('')
  const [pendingImage, setPendingImage] = useState<PendingImage | null>(null)
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number } | null>(null)
  const [mapBusy, setMapBusy] = useState(false)
  const [mapStale, setMapStale] = useState(false)
  const [mapError, setMapError] = useState('')
  const [notice, setNotice] = useState('')
  const searchRequest = useRef(0)
  const mapRequest = useRef(0)
  const searchAbort = useRef<AbortController | null>(null)
  const mapAbort = useRef<AbortController | null>(null)
  const shownUrl = useRef('')
  const pendingUrl = useRef<PendingImage | null>(null)
  const queryInput = useRef<HTMLInputElement>(null)
  const mapDrag = useRef<MapDrag | null>(null)
  const mapImage = useRef<HTMLImageElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const availablePlaces = availableMapPlaces([...places, ...verifiedPlaces])
  const confirmedPlaces = availableMapPlaces(verifiedPlaces)

  useEffect(() => {
    if (focusRequest > 0) {
      heading.current?.focus({ preventScroll: true })
      heading.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [focusRequest])

  useEffect(() => () => {
    searchRequest.current += 1
    mapRequest.current += 1
    searchAbort.current?.abort()
    mapAbort.current?.abort()
    if (shownUrl.current) URL.revokeObjectURL(shownUrl.current)
    if (pendingUrl.current) URL.revokeObjectURL(pendingUrl.current.url)
  }, [])

  function stopMap() {
    mapRequest.current += 1
    mapAbort.current?.abort()
    mapAbort.current = null
    if (pendingUrl.current) URL.revokeObjectURL(pendingUrl.current.url)
    pendingUrl.current = null
    setPendingImage(null)
    setMapBusy(false)
  }

  async function renderMap(nextViewport: MapViewport, selectedPlaces: Place[]) {
    stopMap()
    const requestId = ++mapRequest.current
    const controller = new AbortController()
    mapAbort.current = controller
    setViewport(nextViewport)
    setMapBusy(true)
    setMapStale(Boolean(shownUrl.current))
    setMapError('')
    setNotice('')
    try {
      const blob = await api.renderStaticMap(token, {
        ...nextViewport, width: MAP_WIDTH, height: MAP_HEIGHT,
        markers: selectedPlaces.map((place, index) => ({ coordinate: place.coordinate, label: mapMarkerLabel(index) })),
      }, controller.signal)
      if (mapRequest.current !== requestId || controller.signal.aborted) return
      const pending = { id: requestId, url: URL.createObjectURL(blob) }
      pendingUrl.current = pending
      setPendingImage(pending)
    } catch (error) {
      if (mapRequest.current !== requestId || controller.signal.aborted) return
      setMapBusy(false)
      if (error instanceof ApiError && error.status === 401) { onUnauthorized(); return }
      setMapError(mapFailure(error))
    }
  }

  function finishImage(pending: PendingImage, failed = false) {
    if (pending.id !== mapRequest.current || pendingUrl.current?.url !== pending.url) return
    pendingUrl.current = null
    setPendingImage(null)
    setMapBusy(false)
    if (failed) {
      URL.revokeObjectURL(pending.url)
      setMapError(t('地图图片无法显示，请重试。'))
      return
    }
    if (shownUrl.current) URL.revokeObjectURL(shownUrl.current)
    shownUrl.current = pending.url
    setImageUrl(pending.url)
    setMapStale(false)
    setNotice(t('地图已更新。'))
  }

  function invalidateSearch() {
    searchRequest.current += 1
    searchAbort.current?.abort()
    searchAbort.current = null
    setResults([])
    setSearched(false)
    setSearchError('')
    setSearchBusy(false)
  }

  async function search(event: FormEvent) {
    event.preventDefault()
    if (searchBusy) return
    const terms = normalizePlaceSearch(city, query)
    if (!terms) { setSearchError(t('请检查城市与关键词。地图搜索仅支持中国大陆城市；城市最多 40 个字符，关键词最多 80 个字符。')); return }
    searchAbort.current?.abort()
    const controller = new AbortController()
    const requestId = ++searchRequest.current
    searchAbort.current = controller
    setSearchBusy(true)
    setSearchError('')
    setResults([])
    setSearched(false)
    try {
      const result = await api.searchPlaces(token, terms.query, terms.city, controller.signal)
      if (searchRequest.current !== requestId || controller.signal.aborted) return
      setResults(result.places)
      setSearched(true)
    } catch (error) {
      if (searchRequest.current !== requestId || controller.signal.aborted) return
      if (error instanceof ApiError && error.status === 401) { onUnauthorized(); return }
      setSearchError(mapFailure(error, true))
    } finally {
      if (searchRequest.current === requestId) setSearchBusy(false)
    }
  }

  function choosePlace(place: Place) {
    if (mapBusy || places.length >= 10 || places.some((selected) => selected.id === place.id) || !isSupportedCoordinate(place.coordinate)) return
    const next = [...places, place]
    const fitted = fitMapViewport(next.map(({ coordinate }) => coordinate))
    if (!fitted) return
    setPlaces(next)
    void renderMap(fitted, next)
  }

  function removePlace(placeId: string) {
    const next = places.filter((place) => place.id !== placeId)
    setPlaces(next)
    const fitted = fitMapViewport(next.map(({ coordinate }) => coordinate))
    if (fitted) { void renderMap(fitted, next); return }
    stopMap()
    if (shownUrl.current) URL.revokeObjectURL(shownUrl.current)
    shownUrl.current = ''
    setImageUrl('')
    setMapStale(false)
    setViewport(null)
    setMapError('')
    setNotice('')
  }

  function move(direction: PanDirection) {
    if (viewport && !mapBusy) void renderMap(panMapViewport(viewport, direction), places)
  }

  function startMapDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (!imageUrl || !viewport || mapBusy || event.button !== 0) return
    const rect = mapImage.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || rect.height <= 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    mapDrag.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, deltaX: 0, deltaY: 0, width: rect.width, height: rect.height, viewport, moved: false }
  }

  function updateMapDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = mapDrag.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const deltaX = event.clientX - drag.startX
    const deltaY = event.clientY - drag.startY
    if (!drag.moved && Math.hypot(deltaX, deltaY) < 4) return
    drag.moved = true
    drag.deltaX = deltaX
    drag.deltaY = deltaY
    setDragOffset({ x: deltaX, y: deltaY })
  }

  function finishMapDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = mapDrag.current
    if (!drag || drag.pointerId !== event.pointerId) return
    mapDrag.current = null
    setDragOffset(null)
    if (!drag.moved) return
    const next = panMapViewportByPixels(drag.viewport, drag.deltaX, drag.deltaY, drag.width, drag.height)
    void renderMap(next, places)
  }

  function cancelMapDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (mapDrag.current?.pointerId !== event.pointerId) return
    mapDrag.current = null
    setDragOffset(null)
  }

  return <section className="trip-real-map" aria-label={t('出行地图')}>
    <header className="trip-map-heading"><MapPin size={19} aria-hidden="true" /><div><h3 ref={heading} tabIndex={-1}>{t('真实地图')}</h3><p>{t('搜索城市与地点，并选择搜索结果查看实际位置。')}</p></div></header>
    {confirmedPlaces.length > 0 && <div className="trip-map-confirmed"><span>{t('已确认地点')}</span><div>{confirmedPlaces.map((place) => <button type="button" key={place.id} disabled={mapBusy || places.length >= 10 || places.some((item) => item.id === place.id)} onClick={() => choosePlace(place)}><MapPin size={13} aria-hidden="true" />{place.name}</button>)}</div></div>}
    <form className="trip-map-search" aria-label={t('查找地点')} onSubmit={(event) => void search(event)}>
      <label htmlFor={`${id}-city`}>{t('城市')}<input id={`${id}-city`} value={city} maxLength={CITY_SEARCH_LIMIT} required autoComplete="off" onChange={(event) => { invalidateSearch(); setCity(event.target.value) }} /></label>
      <label htmlFor={`${id}-query`}>{t('地点或关键词')}<input ref={queryInput} id={`${id}-query`} value={query} maxLength={PLACE_SEARCH_LIMIT} required autoComplete="off" onChange={(event) => { invalidateSearch(); setQuery(event.target.value) }} /></label>
      <button type="submit" className="trip-map-search-button" disabled={searchBusy || !city.trim() || !query.trim()}><Search size={16} aria-hidden="true" />{t('搜索地点')}</button>
      {searchBusy && <button type="button" onClick={() => { searchRequest.current += 1; searchAbort.current?.abort(); setSearchBusy(false); setNotice(t('地点搜索已取消。')) }}>{t('取消搜索')}</button>}
    </form>
    {suggestions.length > 0 && <details className="trip-map-suggestions"><summary>{t('使用行程中的地点作为搜索词')}</summary><p>{t('这些名称尚未定位，请指定城市后搜索并选择结果。')}</p><div>{[...new Set(suggestions)].slice(0, 20).map((name) => <button type="button" key={name} onClick={() => { invalidateSearch(); setQuery(placeSearchKeyword(name)); queryInput.current?.focus() }}>{name}</button>)}</div></details>}
    {searchBusy && <p role="status" className="trip-map-feedback">{t('正在搜索地点…')}</p>}
    {searchError && <p role="alert" className="trip-map-error">{t(searchError)}</p>}
    {searched && results.length === 0 && <p role="status" className="trip-map-feedback">{t('没有找到地点，请更换城市或关键词。')}</p>}
    {results.length > 0 && <ul className="trip-map-results" aria-label={t('地点搜索结果')}>{results.map((place) => {
      const selected = places.some((item) => item.id === place.id)
      const supported = isSupportedCoordinate(place.coordinate)
      return <li key={place.id}><div><strong>{place.name}</strong><span>{place.address}</span>{!supported && <small>{t('此地点不在地图服务支持范围内。')}</small>}</div><button type="button" aria-label={`${t('在地图上显示')}: ${place.name}`} disabled={mapBusy || selected || places.length >= 10 || !supported} onClick={() => choosePlace(place)}>{selected ? t('已选择') : t('在地图上显示')}</button></li>
    })}</ul>}
    {places.length === 10 && <p role="status" className="trip-map-feedback">{t('最多查看 10 个地点，请先移除一个再添加。')}</p>}
    <div className={`trip-map-viewport${imageUrl ? ` trip-map-draggable${dragOffset ? ' is-dragging' : ''}` : ''}`} aria-busy={mapBusy} onPointerDown={startMapDrag} onPointerMove={updateMapDrag} onPointerUp={finishMapDrag} onPointerCancel={cancelMapDrag} onLostPointerCapture={cancelMapDrag}>
      {imageUrl ? <img ref={mapImage} src={imageUrl} width={MAP_WIDTH} height={MAP_HEIGHT} alt={t('已选地点的地图')} draggable={false} style={{ transform: dragOffset ? `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)` : undefined }} /> : <div className="trip-map-placeholder"><MapPin size={28} aria-hidden="true" /><strong>{t(mapBusy ? '正在载入地图…' : places.length ? '地图尚未载入' : '先选择一个实际地点')}</strong><span>{t(places.length ? '可重新居中载入已选地点，或移除地点重新选择。' : '搜索结果经你选择后，才会显示真实地图。')}</span></div>}
      {pendingImage && <img className="trip-map-preload" src={pendingImage.url} width={MAP_WIDTH} height={MAP_HEIGHT} alt="" aria-hidden="true" onLoad={() => finishImage(pendingImage)} onError={() => finishImage(pendingImage, true)} />}
    </div>
    <div className="trip-map-status" role="status" aria-live="polite" aria-atomic="true">{mapBusy ? t('正在载入地图…') : t(notice)}{imageUrl && mapStale ? ` ${t('上一次成功载入的地图仍保留，可能与当前选择不同。')}` : ''}</div>
    {mapBusy && <button type="button" className="trip-map-cancel" onClick={() => { stopMap(); setNotice(t('地图载入已取消。')) }}>{t('取消地图载入')}</button>}
    {mapError && <div className="trip-map-error"><p role="alert">{t(mapError)}</p><button type="button" disabled={mapBusy || !viewport} onClick={() => { if (viewport) void renderMap(viewport, places) }}>{t('重试地图')}</button></div>}
    {viewport && <div className="trip-map-controls" aria-label={t('地图控制')}>
      <div className="trip-map-zoom"><button type="button" aria-label={t('放大地图')} disabled={mapBusy || viewport.zoom >= MAX_MAP_ZOOM} onClick={() => void renderMap(zoomMapViewport(viewport, 1), places)}><Plus size={18} aria-hidden="true" /></button><span>{t('缩放级别')} {viewport.zoom}</span><button type="button" aria-label={t('缩小地图')} disabled={mapBusy || viewport.zoom <= MIN_MAP_ZOOM} onClick={() => void renderMap(zoomMapViewport(viewport, -1), places)}><Minus size={18} aria-hidden="true" /></button></div>
      <div className="trip-map-pan">{([['north', '向北移动', ArrowUp], ['west', '向西移动', ArrowLeft], ['south', '向南移动', ArrowDown], ['east', '向东移动', ArrowRight]] as const).map(([direction, label, Icon]) => <button key={direction} type="button" aria-label={t(label)} disabled={mapBusy} onClick={() => move(direction)}><Icon size={18} aria-hidden="true" /></button>)}</div>
      <button type="button" className="trip-map-recenter" disabled={mapBusy} onClick={() => { const fitted = fitMapViewport(places.map(({ coordinate }) => coordinate)); if (fitted) void renderMap(fitted, places) }}><LocateFixed size={16} aria-hidden="true" />{t('重新居中')}</button>
    </div>}
    <p className="trip-map-note">{t('拖动地图平移，松手后更新；也可用方向按钮移动。地图由高德提供。')}</p>
    {places.length > 0 && <ol className="trip-map-selected" aria-label={t('已选地点')}>{places.map((place, index) => <li key={place.id}><b aria-hidden="true">{mapMarkerLabel(index)}</b><div><strong>{place.name}</strong><span>{place.address}</span></div><button type="button" aria-label={`${t('移除地点')}: ${place.name}`} disabled={mapBusy} onClick={() => removePlace(place.id)}><X size={16} aria-hidden="true" /></button></li>)}</ol>}
    <p className="trip-map-note">{t('已选地点仅供本次页面查看，不会修改行程或同步给成员。')}</p>
    <WalkingSection token={token} places={availablePlaces} onUnauthorized={onUnauthorized} />
  </section>
}

function walkingFailure(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 404) return t('这两个地点之间没有可用的步行结果，请换一组地点。')
    if (error.status === 400 || error.status === 422) return t('请选择两个不同的已定位地点。')
    if (error.status === 429) return t('步行查询暂时受限，请稍后再试。')
    if (error.code === 'request_timeout') return t('步行查询超时了，可以再试一次。')
    if (error.status === 503) return t('步行服务暂时不可用，请稍后重试。')
  }
  return t('暂时无法取得步行信息，请稍后重试。')
}

function WalkingSection({ token, places, onUnauthorized }: { token: string; places: Place[]; onUnauthorized: () => void }) {
  const id = useId()
  const [originId, setOriginId] = useState('')
  const [destinationId, setDestinationId] = useState('')
  const origin = places.find((place) => place.id === originId)
  const destination = places.find((place) => place.id === destinationId)
  const endpoints = walkingEndpoints(places, originId, destinationId)
  const selectionKey = JSON.stringify([token, origin?.id, origin?.coordinate, destination?.id, destination?.coordinate])

  return <section className="trip-walking" aria-labelledby={`${id}-heading`}>
    <header><Footprints size={18} aria-hidden="true" /><div><h4 id={`${id}-heading`}>{t('两站之间，走多久？')}</h4><p>{t('选好起终点，查询实际步行距离与预计用时。')}</p></div></header>
    {places.length < 2 ? <p className="trip-walking-hint">{t('先搜索并选择两个真实地点，或使用已确认地点。')}</p> : <>
      <div className="trip-walking-endpoints">
        <label htmlFor={`${id}-origin`}>{t('起点')}<select id={`${id}-origin`} value={origin?.id ?? ''} onChange={(event) => setOriginId(event.target.value)}><option value="">{t('选择起点')}</option>{places.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}</select></label>
        <button className="trip-walking-swap" type="button" aria-label={t('交换起点与终点')} disabled={!origin || !destination} onClick={() => { setOriginId(destinationId); setDestinationId(originId) }}><ArrowLeftRight size={17} aria-hidden="true" /></button>
        <label htmlFor={`${id}-destination`}>{t('终点')}<select id={`${id}-destination`} value={destination?.id ?? ''} onChange={(event) => setDestinationId(event.target.value)}><option value="">{t('选择终点')}</option>{places.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}</select></label>
      </div>
      {origin && destination && !endpoints && <p className="trip-walking-hint">{t('请选择两个不同的已定位地点。')}</p>}
    </>}
    <WalkingResult key={selectionKey} token={token} endpoints={endpoints} onUnauthorized={onUnauthorized} />
    <p className="trip-map-note">{t('步行用时由高德估算，仅供出行参考，不会修改计划。')}</p>
  </section>
}

function WalkingResult({ token, endpoints, onUnauthorized }: {
  token: string
  endpoints: components['schemas']['WalkingRouteRequest'] | null
  onUnauthorized: () => void
}) {
  const [state, setState] = useState<WalkingQueryState>({ kind: 'idle' })
  const [request] = useState(() => createWalkingQuery(async (body, signal) => {
    try { return await api.getWalkingRoute(token, body, signal) }
    catch (error) {
      if (!signal.aborted && error instanceof ApiError && error.status === 401) onUnauthorized()
      throw error
    }
  }, setState))
  useEffect(() => () => request.dispose(), [request])
  const busy = state.kind === 'loading'
  const number = new Intl.NumberFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', { maximumFractionDigits: 1 })

  return <div className="trip-walking-query" aria-busy={busy}>
    <div className="trip-walking-actions"><button type="button" className="trip-walking-submit" disabled={!endpoints || busy} onClick={() => { if (endpoints) void request.run(endpoints) }}><Footprints size={15} aria-hidden="true" />{t(busy ? '正在查询步行…' : '查询步行')}</button>{busy && <button type="button" onClick={() => request.cancel()}>{t('取消查询')}</button>}</div>
    <div role="status" aria-live="polite" aria-atomic="true">{busy && <p className="trip-walking-hint">{t('正在查询两个地点之间的步行信息…')}</p>}{state.kind === 'cancelled' && <p className="trip-walking-hint">{t('步行查询已取消。')}</p>}{state.kind === 'success' && <dl className="trip-walking-result"><div><dt><Footprints size={15} aria-hidden="true" />{t('步行距离')}</dt><dd>{number.format(state.route.distance_meters >= 1000 ? state.route.distance_meters / 1000 : state.route.distance_meters)}<small>{t(state.route.distance_meters >= 1000 ? '公里' : '米')}</small></dd></div><div><dt><Clock3 size={15} aria-hidden="true" />{t('预计用时')}</dt><dd>{number.format(Math.ceil(state.route.duration_seconds / 60))}<small>{t('分钟')}</small></dd></div></dl>}</div>
    {state.kind === 'error' && <p role="alert" className="trip-map-error">{walkingFailure(state.error)}</p>}
  </div>
}

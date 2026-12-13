import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeftRight, ArrowRight, Bike, Bus, CarTaxiFront, Clock3, Cloud, CloudRain, CloudSun, Footprints, MapPin, NotebookPen, Play, RefreshCw, Snowflake, Sun, TrainFront, Trash2, Wallet, X } from 'lucide-react'
import type { GlobalPlace, PlanDraft } from '../../domain'
import { getStoredLocale, translate as t } from '../../i18n'
import { api, ApiError } from '../../lib/api'
import { formatDate, formatMoney } from '../../lib/format'
import { ConciergeMap, type Pin } from './ConciergeMap'
import { journeyMapEnabled, type MapRequest } from './map-intent'
import { JourneyFilmDialog } from './JourneyFilm'
import { TripMap } from './TripMap'
import { useTripMapLocations } from './use-trip-map'
import { createWalkingQuery, type WalkingQueryState } from './map-walking'
import { TripInspiration } from './TripInspiration'
import { cityForLocation, countryForPlan } from './map-locations'
import { loadTripExpenses, saveTripExpenses, type TripExpense } from './trip-expenses'
import { loadTripNote, saveTripNote } from './trip-notes'
import './TripTools.css'

type Panel = 'map' | 'places' | 'itinerary' | 'inspiration' | 'notes'
type Stop = { name: string; time: string; endTime: string; date: string; transport: string; description: string; x: number; y: number }
type LocatedPoint = { id: string; label: string; coordinate: { longitude: number; latitude: number } }

function stopsFromDraft(draft: PlanDraft | null): Stop[] {
  return (draft?.activities ?? []).map((activity, index, activities) => ({
    name: activity.location,
    time: clock(activity.start, draft?.timezone),
    endTime: clock(activity.end, draft?.timezone),
    date: day(activity.start, draft?.timezone),
    transport: activity.transport,
    description: activity.description,
    x: 19 + index % 3 * 28 + (Math.floor(index / 3) % 2) * 7,
    y: 19 + Math.floor(index / 3) * Math.min(22, 65 / Math.max(1, Math.ceil(activities.length / 3))),
  }))
}

function clock(value: string, timeZone?: string) {
  try {
    return new Intl.DateTimeFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value))
  } catch {
    return value.match(/T(\d{2}:\d{2})/)?.[1] ?? t('待确定')
  }
}

function day(value: string, timeZone?: string) {
  try {
    return new Intl.DateTimeFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value))
  } catch {
    return value.slice(0, 10) || t('日期待定')
  }
}

function transportIcon(value: string) {
  if (/地铁|轨道|火车|高铁/.test(value)) return <TrainFront size={18} />
  if (/公交|巴士/.test(value)) return <Bus size={18} />
  if (/打车|出租|汽车/.test(value)) return <CarTaxiFront size={18} />
  if (/骑行|自行车/.test(value)) return <Bike size={18} />
  if (/步行|走路/.test(value)) return <Footprints size={18} />
  return <MapPin size={18} />
}

function weatherIcon(text: string) {
  if (/雨/.test(text)) return <CloudRain size={15} aria-hidden="true" />
  if (/雪/.test(text)) return <Snowflake size={15} aria-hidden="true" />
  if (/云|阴/.test(text)) return <Cloud size={15} aria-hidden="true" />
  return <Sun size={15} aria-hidden="true" />
}

function transportColor(value: string) {
  if (/地铁|轨道|火车|高铁/.test(value)) return '#7886b5'
  if (/公交|巴士/.test(value)) return '#c49863'
  if (/打车|出租|汽车/.test(value)) return '#a47385'
  if (/骑行|自行车/.test(value)) return '#70a3a3'
  return '#81a16c'
}

export function TripTools({ tripId, token, draft, published, problems, mapRequest, onOpenPlan, onSuggestPlace, onUseReference }: {
  mapRequest?: MapRequest | null
  tripId: string
  token?: string
  draft: PlanDraft | null
  published: boolean
  problems: string[]
  onOpenPlan: () => void
  onSuggestPlace: () => void
  onUseReference: (reference: { title: string; url: string }) => void
}) {
  const [choice, choose] = useState<{ panel:Panel; id:number }>({panel:'map',id:0})
  const sequence = mapRequest?.id ?? 0
  const panel = choice.id===sequence ? choice.panel : 'map'
  const setPanel = useCallback((panel: Panel) => choose({ panel, id: sequence }), [sequence])
  const [placeRequest, focusPlace]=useState<{sequence:number;request:MapRequest}|null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [preview, setPreview] = useState(false)
  const [note, setNote] = useState(() => loadTripNote(tripId))
  const [noteSaved, setNoteSaved] = useState(true)
  const [expenses, setExpenses] = useState<TripExpense[]>(() => loadTripExpenses(tripId))
  const [expenseLabel, setExpenseLabel] = useState('')
  const [expenseAmount, setExpenseAmount] = useState('')
  const [weather, setWeather] = useState<Awaited<ReturnType<typeof api.getWeather>> | null>(null)
  const [weatherBusy, setWeatherBusy] = useState(false)
  const [weatherError, setWeatherError] = useState('')
  const [weatherAttempt, setWeatherAttempt] = useState(0)
  const [historyWeather, setHistoryWeather] = useState<Awaited<ReturnType<typeof api.getWeatherHistory>> | null>(null)
  const [historyBusy, setHistoryBusy] = useState(false)
  const destination = draft?.destinations?.[0] ?? ''
  const tripStart = draft?.start_date ?? ''
  const tripEnd = draft?.end_date ?? ''
  const tripWeather = weather && tripStart && tripEnd ? weather.days.filter((day) => day.date >= tripStart && day.date <= tripEnd) : []
  const stops = stopsFromDraft(draft)
  const mapLocations = useTripMapLocations(token, draft, tripId)
  const pins:Pin[] = mapLocations.stops.map(stop=>{
    const point=stop.points.find(p=>p.place), pos=point?.place?.coordinate
    return {index:stop.index,name:stop.activity.location,date:stop.date,xy:pos?[pos.longitude,pos.latitude]:null,precision:point?.precision}
  })
  const centre=mapLocations.destination?.coordinate
  const pointsByStop = new Map(mapLocations.stops.map((stop) => [stop.index, stop.points]))
  const locatedPoints = useMemo(() => {
    const seen = new Set<string>()
    const found: LocatedPoint[] = []
    for (const stop of mapLocations.stops) {
      for (const point of stop.points) {
        if (!point.place) continue
        const id = point.place.id || `${point.place.coordinate.latitude},${point.place.coordinate.longitude}`
        if (seen.has(id)) continue
        seen.add(id)
        found.push({ id, label: point.label || point.place.name, coordinate: point.place.coordinate })
      }
    }
    return found
  }, [mapLocations.stops])
  const dates = [...new Set(stops.map((stop) => stop.date))]
  const [manualTarget, setManualTarget] = useState<{ index: number; pointKey: string; label: string; city: string } | null>(null)
  const [manualQuery, setManualQuery] = useState('')
  const [manualResults, setManualResults] = useState<GlobalPlace[]>([])
  const [manualBusy, setManualBusy] = useState(false)
  const [manualLat, setManualLat] = useState('')
  const [manualLng, setManualLng] = useState('')
  const [manualError, setManualError] = useState('')
  const currency = draft?.budget?.currency ?? 'CNY'
  const expenseTotal = expenses.reduce((sum, item) => sum + item.amount, 0)

  function openManualPoint(index: number, pointKey: string, label: string) {
    const destinations = draft?.destinations ?? []
    setManualTarget({ index, pointKey, label, city: cityForLocation(label, destinations, destinations[0] ?? '') })
    setManualQuery(label)
    setManualResults([])
    setManualLat('')
    setManualLng('')
    setManualError('')
  }

  async function searchManualPoint() {
    const query = manualQuery.trim()
    if (!query || !token || !manualTarget) return
    setManualBusy(true)
    setManualError('')
    try {
      const result = await api.searchGlobalPlaces(token, query, manualTarget.city, countryForPlan(draft?.timezone ?? ''), 6)
      setManualResults(result.places)
      if (!result.places.length) setManualError(t('没有找到匹配地点，可以重试或直接输入坐标。'))
    } catch {
      setManualError(t('地点搜索暂时不可用，可以稍后重试或直接输入坐标。'))
    } finally {
      setManualBusy(false)
    }
  }

  async function saveManualPoint(place: GlobalPlace) {
    if (!manualTarget || manualBusy) return
    setManualBusy(true)
    setManualError('')
    try {
      await mapLocations.setManualPoint(manualTarget.index, manualTarget.pointKey, place)
      setManualTarget(null)
      setManualResults([])
    } catch {
      setManualError(t('地点未保存，请稍后重试。'))
    } finally {
      setManualBusy(false)
    }
  }

  function saveManualCoordinate() {
    if (!manualTarget) return
    const latitude = Number(manualLat)
    const longitude = Number(manualLng)
    if (!manualLat.trim() || !manualLng.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      setManualError(t('请输入有效的纬度和经度。'))
      return
    }
    saveManualPoint({
      id: `manual:${manualTarget.pointKey}`, name: manualTarget.label, address: t('手动选点'),
      coordinate: { latitude, longitude }, country_code: countryForPlan(draft?.timezone ?? ''), source: 'manual',
    })
  }

  function addExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const amount = Number(expenseAmount)
    if (!expenseLabel.trim() || !Number.isFinite(amount) || amount <= 0) return
    const next = [...expenses, { id: crypto.randomUUID(), label: expenseLabel.trim(), amount }]
    setExpenses(next)
    saveTripExpenses(tripId, next)
    setExpenseLabel('')
    setExpenseAmount('')
  }

  function removeExpense(id: string) {
    const next = expenses.filter((item) => item.id !== id)
    setExpenses(next)
    saveTripExpenses(tripId, next)
  }

  useEffect(() => {
    const handler = (event: Event) => {
      const index = (event as CustomEvent<number>).detail
      if (typeof index !== 'number') return
      setPanel('map')
      setSelected(index)
    }
    window.addEventListener('playpair:select-place', handler)
    return () => window.removeEventListener('playpair:select-place', handler)
  }, [setPanel])

  useEffect(() => {
    if (panel !== 'notes' || !token || !destination) return
    let active = true
    async function load() {
      if (!active) return
      setWeatherBusy(true)
      setWeatherError('')
      try {
        const value = await api.getWeather(token!, destination, 10)
        if (active) setWeather(value)
      } catch {
        if (active) {
          setWeather(null)
          setWeatherError(t('天气服务暂不可用或尚未配置。'))
        }
      } finally {
        if (active) setWeatherBusy(false)
      }
    }
    void Promise.resolve().then(load)
    return () => { active = false }
  }, [panel, token, destination, weatherAttempt])

  useEffect(() => {
    if (panel !== 'notes' || !token || !destination || !tripStart || !tripEnd || !weather || tripWeather.length > 0) return
    let active = true
    async function loadHistory() {
      if (!active) return
      setHistoryBusy(true)
      try {
        const value = await api.getWeatherHistory(token!, destination, tripStart, tripEnd)
        if (active) setHistoryWeather(value)
      } catch {
        if (active) setHistoryWeather(null)
      } finally {
        if (active) setHistoryBusy(false)
      }
    }
    void Promise.resolve().then(loadHistory)
    return () => { active = false }
  }, [panel, token, destination, tripStart, tripEnd, weather, tripWeather.length])

  useEffect(() => {
    if (noteSaved) return
    const timer = window.setTimeout(() => {
      saveTripNote(tripId, note)
      setNoteSaved(true)
    }, 400)
    return () => window.clearTimeout(timer)
  }, [note, noteSaved, tripId])

  return <aside className="trip-tools" aria-label={t("出行规划工具")}>
    <nav className="trip-tools-nav" aria-label={t("规划工具分页")}>
      {([['map', '地图'], ['places', '地点总览'], ['itinerary', '行程预览'], ['inspiration', '灵感'], ['notes', '便签']] as const).map(([id, label]) =>
        <button key={id} type="button" className={panel === id ? 'active' : ''} aria-current={panel === id ? 'page' : undefined} onClick={() => setPanel(id)}>{t(label)}</button>)}
    </nav>
    {/* Keep the trip-scoped AMap browsing context alive across workbench tabs. */}
    {(journeyMapEnabled || panel === 'map') && <div className="trip-tools-content trip-tools-map-pane" hidden={panel !== 'map'}>
        {journeyMapEnabled ? <ConciergeMap pins={pins} center={centre?[centre.longitude,centre.latitude]:undefined} request={placeRequest?.sequence===sequence?placeRequest.request:mapRequest} onPick={setSelected} /> : token && draft ? <TripMap draft={draft} selected={selected} onSelect={setSelected} stops={mapLocations.stops} status={mapLocations.status} pending={mapLocations.pending} destination={mapLocations.destination} retry={mapLocations.retry} /> : <div className="trip-sketch-map" aria-label={t("行程地点分布示意")}>
          <span className="trip-sketch-grid" />
          {stops.map((stop, index) => <button type="button" key={`${index}-${stop.name}`} className={`trip-sketch-pin ${selected === index ? 'selected' : ''}`} style={{ left: `${stop.x}%`, top: `${stop.y}%` }} onClick={() => setSelected(index)} aria-label={getStoredLocale() === 'en' ? `View place: ${stop.name}` : `查看地点：${stop.name}`}>{index + 1}</button>)}
          {stops.length === 0 && <div className="trip-map-empty"><MapPin size={27} /><strong>{t("从聊天开始规划")}</strong><span>{t("有了地点安排，这里会显示旅程顺序。")}</span></div>}
          <span className="trip-map-credit">{t("示意排布 · 非真实地理位置")}</span>
        </div>}
        {journeyMapEnabled && draft && stops.length > 0 && <button type="button" className="trip-tools-action" onClick={() => setPreview(true)}><MapPin size={16} />{t('在地图上全览行程')}<ArrowRight size={15} /></button>}
        {token && draft && locatedPoints.length > 0 && <WalkingSection token={token} points={locatedPoints} />}
        {selected !== null && stops[selected] && <div className="trip-selected-place"><strong>{stops[selected].name}</strong><span>{stops[selected].date} · {stops[selected].time}–{stops[selected].endTime}</span><p>{stops[selected].description}</p><button type="button" className="trip-selected-link" onClick={journeyMapEnabled ? () => setPreview(true) : onOpenPlan}>{t('查看完整行程')}</button></div>}
        {!published && <button className="trip-tools-action" type="button" onClick={onSuggestPlace}>{t("向 AI 提议一个地点 ")}<ArrowRight size={15} /></button>}
    </div>}
    {panel !== 'map' && <div className="trip-tools-content" key={panel}>
      {panel === 'places' && <>
        <div className="trip-place-group"><h3>{published ? t('已发布安排') : t('草稿安排')} <span>{stops.length}</span></h3>{stops.length ? stops.map((stop, index) => {
          const points = pointsByStop.get(index) ?? []
          const allGeneric = points.length > 0 && points.every((point) => point.precision === 'generic')
          const unresolvedPoints = points.filter((point) => point.precision !== 'generic' && !point.place)
          const locatedPoints = points.filter((point) => point.place)
          const settled = mapLocations.status !== 'loading' && mapLocations.pending === 0
          const unresolved = settled && !allGeneric && unresolvedPoints.length > 0
          const unpinned = points.filter(point => !point.place || !['exact', 'entrance'].includes(point.precision))
          const transit = points.length > 1 && points.every((point) => point.kind === 'transit')
          const compound = points.length > 1 && !transit
          const marker = (point: (typeof points)[number]) => !point.place
            ? (point.precision === 'generic' ? '' : ' ?')
            : point.precision === 'city' ? ` ✓(${t('城市参考')})`
              : point.precision === 'entrance' ? ` ✓(${t('入口参考')})`
                : point.precision === 'area' ? ` ✓(${t('区域参考')})` : ' ✓'
          return <div className={`trip-place-item${unresolved ? ' is-unresolved' : ''}${allGeneric ? ' is-generic' : ''}`} key={`${index}-${stop.name}`}>
            <span>{String(index + 1).padStart(2, '0')}</span>
            <div>
              {journeyMapEnabled ? <button type="button" className="map-command-btn" onClick={()=>{setSelected(index);setPanel('map');focusPlace({sequence,request:{id:Date.now(),intent:{kind:'place',name:stop.name}}})}}>{stop.name} ↗</button> : <strong>{stop.name}</strong>}
              <small>{stop.date} · {stop.time}</small>
              {transit && <small className="trip-place-endpoints">{points.map((point) => `${point.label}${marker(point)}`).join(' → ')}</small>}
              {compound && <small className="trip-place-endpoints">{points.map((point) => `${point.label}${marker(point)}`).join(getStoredLocale() === 'en' ? ', ' : '、')}</small>}
              {!transit && !compound && allGeneric && <small className="trip-place-state is-neutral">{t('无需地图定位')}</small>}
              {!transit && !compound && !allGeneric && locatedPoints[0]?.precision === 'city' && <small className="trip-place-state">{t('城市参考')}</small>}
              {!transit && !compound && !allGeneric && locatedPoints[0]?.precision === 'entrance' && <small className="trip-place-state">{t('景区入口参考')}</small>}
              {!transit && !compound && !allGeneric && locatedPoints[0]?.precision === 'area' && <small className="trip-place-state">{t('区域参考')}</small>}
              {!transit && !compound && !allGeneric && locatedPoints[0]?.confirmed && <small className="trip-place-state">{t('已手动确认')}</small>}
              {unresolved && <small className="trip-place-state">{compound ? t('部分位置待确认') : t('位置待确认')}</small>}
            </div>
            {settled && unpinned.length > 0 && <div className="trip-place-actions">
              {unresolved && <button disabled={manualBusy} type="button" className="trip-place-retry" aria-label={`${t('重试定位')} · ${stop.name}`} onClick={() => void mapLocations.retryStop(index)}><RefreshCw size={12} />{t('重试定位')}</button>}
              {unpinned.map(point => <button type="button" disabled={manualBusy} key={point.key} className="trip-place-retry" aria-label={`${t('手动选点')} · ${point.label}`} onClick={() => openManualPoint(index, point.key, point.label)}><MapPin size={12} />{t('手动选点')}{unpinned.length > 1 && ` · ${point.label}`}</button>)}
            </div>}
            {manualTarget?.index === index && <div className="trip-place-manual">
              <label>{t('搜索地点')}<input maxLength={120} value={manualQuery} onChange={(event) => { setManualQuery(event.target.value); setManualError('') }} /></label>
              <button type="button" className="button-secondary" disabled={manualBusy || !manualQuery.trim()} onClick={() => void searchManualPoint()}>{manualBusy ? t('搜索中…') : t('搜索')}</button>
              {manualResults.map((place) => <button type="button" className="trip-place-result" key={place.id} disabled={manualBusy} onClick={() => void saveManualPoint(place)}><strong>{place.name}</strong><small>{place.address} · {place.source}</small></button>)}
              <div className="trip-place-coordinates">
                <label>{t('纬度')}<input inputMode="decimal" value={manualLat} onChange={(event) => { setManualLat(event.target.value); setManualError('') }} placeholder="43.0552" /></label>
                <label>{t('经度')}<input inputMode="decimal" value={manualLng} onChange={(event) => { setManualLng(event.target.value); setManualError('') }} placeholder="141.3197" /></label>
              </div>
              <div className="negotiation-actions">
                <button type="button" className="button-primary" disabled={manualBusy} onClick={saveManualCoordinate}>{t('使用坐标')}</button>
                <button type="button" className="quiet-link" disabled={manualBusy} onClick={() => setManualTarget(null)}>{t('取消')}</button>
              </div>
              {manualError && <p className="form-error" role="alert">{manualError}</p>}
            </div>}
          </div>
        }) : <p>{t('还没有确定的地点安排。')}</p>}</div>
        <div className="trip-place-group pending"><h3>{t('待确认事项')} <span>{draft?.unresolved.length ?? 0}</span></h3>{draft?.unresolved.length ? draft.unresolved.map((item, index) => <p key={`${index}-${item}`}>{item}</p>) : <p>{t('暂无待确认事项。')}</p>}</div>
        {problems.length > 0 && <button className="trip-tools-action" type="button" onClick={onOpenPlan}>{getStoredLocale() === 'en' ? `Review ${problems.length} items to resolve ` : `查看需要处理的 ${problems.length} 项 `}<ArrowRight size={15} /></button>}
      </>}
      {panel === 'itinerary' && <>
        {journeyMapEnabled ? <button type="button" className="trip-preview-trigger" disabled={!stops.length} onClick={() => setPreview(true)}><span><Play size={17} fill="currentColor" /></span><strong>{getStoredLocale() === 'en' ? 'Play map journey' : '播放地图行程'}<small>{getStoredLocale() === 'en' ? (published ? 'Published itinerary · On the street map' : 'Draft rehearsal · On the street map') : (published ? '已发布行程 · 真实地图预览' : '草稿试播 · 真实地图预览')}</small></strong><ArrowRight size={16}/></button> : <button type="button" className="trip-preview-trigger" disabled={stops.length < 2} onClick={() => setPreview(true)}><span><Play size={17} fill="currentColor" /></span><strong>{t('播放行程预览')}<small>{stops.length < 2 ? t('安排至少两个地点后可预览') : getStoredLocale() === 'en' ? `${stops.length} places · Step through each stop` : `${stops.length} 个地点 · 逐站播放`}</small></strong><ArrowRight size={16} /></button>}
        {dates.map((date) => <div className="trip-itinerary-day" key={date}><h3>{date}</h3>{stops.filter((stop) => stop.date === date).map((stop, index) => <div className="trip-itinerary-stop" key={`${index}-${stop.name}`}><span>{stop.time}</span><strong>{stop.name}</strong></div>)}</div>)}
        {stops.length === 0 && <p className="trip-tools-empty">{t("计划中的地点会在这里按天呈现。")}</p>}
      </>}
      {panel === 'inspiration' && <TripInspiration tripId={tripId} draft={draft} onUseReference={onUseReference} />}
      {panel === 'notes' && <div className="trip-board">
        <section className="trip-board-card trip-board-memo">
          <header className="trip-board-head"><span><NotebookPen size={16} />{t('便签备忘')}</span><small>{noteSaved ? t('已保存到本机') : t('保存中…')}</small></header>
          <p className="trip-board-hint">{t('仅保存在当前浏览器，不会同步给其他成员。')}</p>
          <textarea className="trip-notes-input" aria-label={t('行程便签')} rows={6} maxLength={4000} value={note} onChange={(event) => { setNote(event.target.value); setNoteSaved(false) }} placeholder={t('记下想带的东西、集合地点或临时安排…')} />
          <p className="trip-notes-count">{note.length}/4000</p>
        </section>
        <section className="trip-board-card">
          <header className="trip-board-head"><span><CloudSun size={16} />{t('天气')}</span>{weather && <small>{weather.location}</small>}</header>
          {weatherBusy && <p className="trip-board-hint">{t('正在获取目的地天气…')}</p>}
          {!weatherBusy && weatherError && <div className="trip-weather-error"><p className="trip-board-hint">{weatherError}</p><button type="button" onClick={() => setWeatherAttempt((value) => value + 1)}>{t('重试天气')}</button></div>}
          {!weatherBusy && weather && (!tripStart || !tripEnd) && <p className="trip-board-hint">{t('确定行程日期后显示对应的出行天气。')}</p>}
          {!weatherBusy && weather && tripStart && tripEnd && tripWeather.length > 0 && <>
            <ul className="trip-weather-list">{tripWeather.map((day) => <li key={day.date}><span title={day.date}>{formatDate(day.date)}</span>{weatherIcon(day.text_day)}<b>{day.temp_min}° / {day.temp_max}°C</b><small>{t(day.text_day)}{day.precip_mm > 0 ? ` · ${Number(day.precip_mm.toFixed(1))} mm` : ''} · {day.probability_known ? `${day.precipitation_probability}%` : t('降水概率暂不可用')}</small></li>)}</ul>
            <p className="trip-weather-source">{t('地点查询')} <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> · {t('天气预报')} <a href="https://www.met.no/" target="_blank" rel="noreferrer">MET Norway</a> · {t('降水概率')} <a href="https://wttr.in/" target="_blank" rel="noreferrer">wttr.in</a>（{t('前三天')}）</p>
          </>}
          {!weatherBusy && weather && tripStart && tripEnd && tripWeather.length === 0 && <>
            {historyBusy && <p className="trip-board-hint">{t('正在获取历史同期气候参考…')}</p>}
            {!historyBusy && historyWeather && historyWeather.days.length > 0 && <>
              <p className="trip-weather-reference">{t('历史气候参考')}</p>
              <ul className="trip-weather-list">{historyWeather.days.map((day) => <li key={day.date}><span title={day.date}>{formatDate(day.date)}</span>{weatherIcon(day.text_day)}<b>{day.temp_min}° / {day.temp_max}°C</b><small>{t(day.text_day)}{day.precip_mm > 0 ? ` · ${Number(day.precip_mm.toFixed(1))} mm` : ''}</small></li>)}</ul>
              <p className="trip-weather-source">{t('历史数据')} <a href="https://open-meteo.com/en/docs/historical-weather-api" target="_blank" rel="noreferrer">Open-Meteo Archive</a></p>
            </>}
          </>}
          {!weatherBusy && !weather && !weatherError && <p className="trip-board-hint">{destination ? t('正在获取目的地天气…') : t('确定目的地后显示天气。')}</p>}
        </section>
        <section className="trip-board-card">
          <header className="trip-board-head"><span><Wallet size={16} />{t('开支记录')}</span><strong>{formatMoney(Math.round(expenseTotal * 100), currency)}</strong></header>
          {expenses.length > 0 ? <ul className="trip-expense-list">{expenses.map((item) => <li key={item.id}><span>{item.label}</span><b>{formatMoney(Math.round(item.amount * 100), currency)}</b><button type="button" aria-label={`${t('删除')} ${item.label}`} onClick={() => removeExpense(item.id)}><Trash2 size={13} /></button></li>)}</ul> : <p className="trip-board-hint">{t('还没有开支记录。')}</p>}
          <form className="trip-expense-form" onSubmit={addExpense}>
            <input aria-label={t('开支名称')} maxLength={60} value={expenseLabel} onChange={(event) => setExpenseLabel(event.target.value)} placeholder={t('例如：午餐')} />
            <input aria-label={t('开支金额')} type="number" inputMode="decimal" min="0" step="0.01" value={expenseAmount} onChange={(event) => setExpenseAmount(event.target.value)} placeholder={t('金额')} />
            <button type="submit" disabled={!expenseLabel.trim() || !(Number(expenseAmount) > 0)}>{t('添加')}</button>
          </form>
        </section>
      </div>}
    </div>}
    {draft && <button className="trip-tools-action trip-tools-plan-link" type="button" onClick={onOpenPlan}>{published ? t('查看已发布计划') : t('查看完整计划与建议')} <ArrowRight size={15} /></button>}
    {preview && draft && (journeyMapEnabled
      ? <JourneyFilmDialog title={draft.title} rows={mapLocations.stops} timezone={draft.timezone} edition={published ? 'published' : 'draft'} onClose={() => setPreview(false)} />
      : stops.length >= 2 && <JourneyPreview title={draft.title} stops={stops} onClose={() => setPreview(false)} />)}
  </aside>
}

function WalkingSection({ token, points }: { token: string; points: LocatedPoint[] }) {
  const [originId, setOriginId] = useState(points[0]?.id ?? '')
  const [destinationId, setDestinationId] = useState(points[1]?.id ?? points[0]?.id ?? '')
  const [state, setState] = useState<WalkingQueryState>({ kind: 'idle' })
  const [request] = useState(() => createWalkingQuery(
    (body, signal) => api.getWalkingRoute(token, body, signal),
    setState,
  ))
  useEffect(() => () => request.dispose(), [request])

  const origin = points.find((point) => point.id === originId)
  const destination = points.find((point) => point.id === destinationId)
  const endpoints = origin && destination && origin.id !== destination.id &&
    (origin.coordinate.longitude !== destination.coordinate.longitude || origin.coordinate.latitude !== destination.coordinate.latitude)
    ? { origin: origin.coordinate, destination: destination.coordinate }
    : null
  const busy = state.kind === 'loading'
  const error = state.kind === 'error' ? state.error : null

  function messageFor(error: unknown) {
    if (error instanceof ApiError && error.status === 503) return t('步行路线服务尚未配置。')
    if (error instanceof ApiError && error.status === 400) return t('这两个地点暂不支持步行查询，请换一组地点。')
    return t('步行查询暂时失败，请稍后重试。')
  }

  return <section className="trip-walking" aria-labelledby="trip-walking-heading">
    <header><Footprints size={17} aria-hidden="true" /><div><h4 id="trip-walking-heading">{t('步行距离')}</h4><p>{t('从已定位的地点里选两个，查询步行距离与预计用时。')}</p></div></header>
    {points.length < 2
      ? <p className="trip-walking-hint">{t('先定位至少两个地点，再查询步行路线。')}</p>
      : <div className="trip-walking-endpoints">
        <label>{t('起点')}<select value={originId} onChange={(event) => { setOriginId(event.target.value); setState({ kind: 'idle' }) }}>{points.map((point) => <option key={point.id} value={point.id}>{point.label}</option>)}</select></label>
        <button type="button" className="trip-walking-swap" aria-label={t('交换起点与终点')} onClick={() => { setOriginId(destinationId); setDestinationId(originId); setState({ kind: 'idle' }) }}><ArrowLeftRight size={17} aria-hidden="true" /></button>
        <label>{t('终点')}<select value={destinationId} onChange={(event) => { setDestinationId(event.target.value); setState({ kind: 'idle' }) }}>{points.map((point) => <option key={point.id} value={point.id}>{point.label}</option>)}</select></label>
      </div>}
    {points.length >= 2 && <div className="trip-walking-actions">
      <button type="button" className="trip-walking-submit" disabled={!endpoints || busy} onClick={() => { if (endpoints) void request.run(endpoints) }}><Footprints size={15} aria-hidden="true" />{t(busy ? '正在查询步行…' : '查询步行')}</button>
      {busy && <button type="button" onClick={() => request.cancel()}>{t('取消查询')}</button>}
    </div>}
    {points.length >= 2 && <div role="status" aria-live="polite" aria-atomic="true">
      {busy && <p className="trip-walking-hint">{t('正在查询两个地点之间的步行信息…')}</p>}
      {state.kind === 'cancelled' && <p className="trip-walking-hint">{t('步行查询已取消。')}</p>}
      {error !== null && <p className="form-error" role="alert">{messageFor(error)}</p>}
      {state.kind === 'success' && <dl className="trip-walking-result">
        <div><dt><Footprints size={15} aria-hidden="true" />{t('步行距离')}</dt><dd>{state.route.distance_meters >= 1000 ? (state.route.distance_meters / 1000).toFixed(1) : state.route.distance_meters}<small>{t(state.route.distance_meters >= 1000 ? '公里' : '米')}</small></dd></div>
        <div><dt><Clock3 size={15} aria-hidden="true" />{t('预计用时')}</dt><dd>{Math.ceil(state.route.duration_seconds / 60)}<small>{t('分钟')}</small></dd></div>
      </dl>}
    </div>}
  </section>
}

function JourneyPreview({ title, stops, onClose }: { title: string; stops: Stop[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [visible, setVisible] = useState(0)
  const [step, setStep] = useState(0)
  const [moving, setMoving] = useState(false)
  const [progress, setProgress] = useState(0)
  const [complete, setComplete] = useState(false)
  const current = stops[step]
  const destination = stops[step + 1]
  const mode = destination?.transport ?? ''
  const hour = Number((moving && destination ? destination.time : current.time).slice(0, 2))
  const sky = hour < 10 ? 'morning' : hour < 17 ? 'day' : hour < 19 ? 'sunset' : 'night'

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => { element?.close() }
  }, [])

  useEffect(() => {
    if (visible >= stops.length) return
    const timer = window.setTimeout(() => setVisible((count) => count + 1), visible === 0 ? 850 : 720)
    return () => window.clearTimeout(timer)
  }, [stops.length, visible])

  useEffect(() => {
    if (!moving) return
    let frame = 0
    const start = performance.now()
    const tick = (now: number) => {
      const next = Math.min(1, (now - start) / 1100)
      setProgress(next < .5 ? 2 * next * next : 1 - Math.pow(-2 * next + 2, 2) / 2)
      if (next < 1) frame = requestAnimationFrame(tick)
      else {
        setMoving(false)
        setStep((index) => index + 1)
        if (step + 1 === stops.length - 1) setComplete(true)
      }
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [moving, step, stops.length])

  function next() {
    if (!destination || moving) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setStep((index) => index + 1)
      if (step + 1 === stops.length - 1) setComplete(true)
    } else { setProgress(0); setMoving(true) }
  }

  const focus = complete || visible < stops.length ? null : moving && destination
    ? { x: current.x + (destination.x - current.x) * progress, y: current.y + (destination.y - current.y) * progress } : current

  return createPortal(<dialog ref={dialog} className="trip-journey-dialog" aria-label={t("行程动画预览")} onCancel={(event) => { event.preventDefault(); onClose() }}>
    <div className={`trip-journey-sky ${sky}`}><span>PLAY PAIR · JOURNEY PREVIEW</span><h2>{title}</h2><p>{complete ? t('全程总览') : visible < stops.length ? t('正在依序标记地点') : moving ? (getStoredLocale() === 'en' ? `Heading to ${destination?.name}` : `前往 ${destination?.name}`) : `${current.name} · ${current.time}`}</p><button type="button" aria-label={t("关闭行程预览")} onClick={onClose}><X size={19} /></button></div>
    <div className="trip-journey-map" aria-label={t("行程顺序示意地图")}><div className={`trip-journey-world ${moving ? 'moving' : ''}`} style={{ transform: focus ? `translate(${50 - focus.x * 1.42}%,${50 - focus.y * 1.42}%) scale(1.42)` : undefined }}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{stops.slice(0, -1).map((stop, index) => { const nextStop = stops[index + 1]; const shown = visible === stops.length && (complete || index < step || moving && index === step); return shown && <line key={index} x1={stop.x} y1={stop.y} x2={moving && index === step ? stop.x + (nextStop.x - stop.x) * progress : nextStop.x} y2={moving && index === step ? stop.y + (nextStop.y - stop.y) * progress : nextStop.y} stroke={transportColor(nextStop.transport)} strokeWidth=".65" /> })}</svg>
      {stops.slice(0, visible).map((stop, index) => <div className="trip-journey-pin" key={`${index}-${stop.name}`} style={{ left: `${stop.x}%`, top: `${stop.y}%` }}><b>{index + 1}</b><span><strong>{stop.name}</strong><small>{stop.time}–{stop.endTime}</small></span></div>)}
      {moving && destination && <div className="trip-journey-moving" style={{ left: `${current.x + (destination.x - current.x) * progress}%`, top: `${current.y + (destination.y - current.y) * progress}%`, color: transportColor(mode) }}>{transportIcon(mode)}<span><strong>{mode || t('交通待确定')}</strong><small>{t('用时待确认')}</small></span></div>}
      {complete && stops.slice(1).map((stop, index) => <span className="trip-journey-leg" key={index} style={{ left: `${(stops[index].x + stop.x) / 2}%`, top: `${(stops[index].y + stop.y) / 2}%`, color: transportColor(stop.transport) }}>{stop.transport || t('交通待确定')}</span>)}
    </div><span className="trip-map-credit">{t("行程示意 · 非真实地理位置")}</span></div>
    <footer className="trip-journey-footer"><span>{complete ? t('旅程预览完成') : visible < stops.length ? (getStoredLocale() === 'en' ? `${visible} / ${stops.length} places` : `${visible} / ${stops.length} 个地点`) : moving ? `${mode || t('交通待确定')} · ${t('用时待确认')}` : getStoredLocale() === 'en' ? `Stop ${step + 1} of ${stops.length}` : `第 ${step + 1} 站 / 共 ${stops.length} 站`}</span><button type="button" disabled={visible < stops.length || moving} onClick={complete || step === stops.length - 1 ? onClose : next}>{complete || step === stops.length - 1 ? t('返回行程总览') : getStoredLocale() === 'en' ? `Next: ${destination?.name ?? ''}` : `下一步：前往 ${destination?.name ?? ''}`}</button></footer>
  </dialog>, document.body)
}

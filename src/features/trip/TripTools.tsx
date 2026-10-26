import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, Bike, Bus, CarTaxiFront, Footprints, MapPin, Play, TrainFront, X } from 'lucide-react'
import type { PlanDraft } from '../../domain'
import { getStoredLocale, translate as t } from '../../i18n'
import './TripTools.css'

type Panel = 'map' | 'places' | 'itinerary'
type Stop = { name: string; time: string; endTime: string; date: string; transport: string; description: string; x: number; y: number }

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

function transportColor(value: string) {
  if (/地铁|轨道|火车|高铁/.test(value)) return '#7886b5'
  if (/公交|巴士/.test(value)) return '#c49863'
  if (/打车|出租|汽车/.test(value)) return '#a47385'
  if (/骑行|自行车/.test(value)) return '#70a3a3'
  return '#81a16c'
}

export function TripTools({ draft, published, problems, summary, onOpenPlan, onSuggestPlace }: {
  draft: PlanDraft | null
  published: boolean
  problems: string[]
  summary: { destination: string; date: string; budget: string }
  onOpenPlan: () => void
  onSuggestPlace: () => void
}) {
  const [panel, setPanel] = useState<Panel>('map')
  const [selected, setSelected] = useState<number | null>(null)
  const [preview, setPreview] = useState(false)
  const stops = stopsFromDraft(draft)
  const dates = [...new Set(stops.map((stop) => stop.date))]

  return <aside className="trip-tools" aria-label={t("出行规划工具")}>
    <nav className="trip-tools-nav" aria-label={t("规划工具分页")}>
      {([['map', '地图'], ['places', '地点总览'], ['itinerary', '行程预览']] as const).map(([id, label]) =>
        <button key={id} type="button" className={panel === id ? 'active' : ''} aria-current={panel === id ? 'page' : undefined} onClick={() => setPanel(id)}>{t(label)}</button>)}
    </nav>
    <div className="trip-tools-content" key={panel}>
      <dl className="trip-tools-summary" aria-label={t("当前计划摘要")}><div><dt>{t("目的地")}</dt><dd>{summary.destination}</dd></div><div><dt>{t("日期")}</dt><dd>{summary.date}</dd></div><div><dt>{t("预算")}</dt><dd>{summary.budget}</dd></div></dl>
      {panel === 'map' && <>
        <div className="trip-tools-heading"><span>{t("01 / 旅程地图")}</span><h2>{t("沿途想去的地方")}</h2><p>{t("根据当前计划查看地点顺序；位置为行程示意。")}</p></div>
        <div className="trip-sketch-map" aria-label={t("行程地点分布示意")}>
          <span className="trip-sketch-grid" />
          {stops.map((stop, index) => <button type="button" key={`${index}-${stop.name}`} className={`trip-sketch-pin ${selected === index ? 'selected' : ''}`} style={{ left: `${stop.x}%`, top: `${stop.y}%` }} onClick={() => setSelected(index)} aria-label={getStoredLocale() === 'en' ? `View place: ${stop.name}` : `查看地点：${stop.name}`}>{index + 1}</button>)}
          {stops.length === 0 && <div className="trip-map-empty"><MapPin size={27} /><strong>{t("从聊天开始规划")}</strong><span>{t("有了地点安排，这里会显示旅程顺序。")}</span></div>}
          <span className="trip-map-credit">{t("示意排布 · 非真实地理位置")}</span>
        </div>
        {selected !== null && stops[selected] && <div className="trip-selected-place"><strong>{stops[selected].name}</strong><span>{stops[selected].date} · {stops[selected].time}–{stops[selected].endTime}</span><p>{stops[selected].description}</p></div>}
        {!published && <button className="trip-tools-action" type="button" onClick={onSuggestPlace}>{t("向 AI 提议一个地点 ")}<ArrowRight size={15} /></button>}
      </>}
      {panel === 'places' && <>
        <div className="trip-tools-heading"><span>{t('02 / 地点总览')}</span><h2>{t('把地点慢慢排进旅程')}</h2><p>{published ? t('已发布计划中的地点与安排。') : t('查看当前草稿中的地点与待确认事项。')}</p></div>
        <div className="trip-place-group"><h3>{published ? t('已发布安排') : t('草稿安排')} <span>{stops.length}</span></h3>{stops.length ? stops.map((stop, index) => <div className="trip-place-item" key={`${index}-${stop.name}`}><span>{String(index + 1).padStart(2, '0')}</span><div><strong>{stop.name}</strong><small>{stop.date} · {stop.time}</small></div></div>) : <p>{t('还没有确定的地点安排。')}</p>}</div>
        <div className="trip-place-group pending"><h3>{t('待确认事项')} <span>{draft?.unresolved.length ?? 0}</span></h3>{draft?.unresolved.length ? draft.unresolved.map((item, index) => <p key={`${index}-${item}`}>{item}</p>) : <p>{t('暂无待确认事项。')}</p>}</div>
        {problems.length > 0 && <button className="trip-tools-action" type="button" onClick={onOpenPlan}>{getStoredLocale() === 'en' ? `Review ${problems.length} items to resolve ` : `查看需要处理的 ${problems.length} 项 `}<ArrowRight size={15} /></button>}
      </>}
      {panel === 'itinerary' && <>
        <div className="trip-tools-heading"><span>{t('03 / 行程预览')}</span><h2>{draft?.title ?? t('下一站，等你决定')}</h2><p>{t('按当前计划顺序查看地点与交通建议。')}</p></div>
        <button type="button" className="trip-preview-trigger" disabled={stops.length < 2} onClick={() => setPreview(true)}><span><Play size={17} fill="currentColor" /></span><strong>{t('播放行程预览')}<small>{stops.length < 2 ? t('安排至少两个地点后可预览') : getStoredLocale() === 'en' ? `${stops.length} places · Step through each stop` : `${stops.length} 个地点 · 逐站播放`}</small></strong><ArrowRight size={16} /></button>
        {dates.map((date) => <div className="trip-itinerary-day" key={date}><h3>{date}</h3>{stops.filter((stop) => stop.date === date).map((stop, index) => <div className="trip-itinerary-stop" key={`${index}-${stop.name}`}><span>{stop.time}</span><strong>{stop.name}</strong></div>)}</div>)}
        {stops.length === 0 && <p className="trip-tools-empty">{t("计划中的地点会在这里按天呈现。")}</p>}
      </>}
    </div>
    {draft && <button className="trip-tools-action trip-tools-plan-link" type="button" onClick={onOpenPlan}>{published ? t('查看已发布计划') : t('查看完整计划与假设')} <ArrowRight size={15} /></button>}
    {preview && stops.length >= 2 && draft && <JourneyPreview title={draft.title} stops={stops} onClose={() => setPreview(false)} />}
  </aside>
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

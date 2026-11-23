import { useEffect, useState } from 'react'
import { ArrowRight, BedDouble, CalendarDays, Check, CheckCircle2, CircleHelp, Clock, Compass, FileText, MapPin, Sparkles, TriangleAlert, Users, Wallet } from 'lucide-react'
import type { PlanActivity, PlanDraft, TripCover } from '../../domain'
import { getStoredLocale, translate as t } from '../../i18n'
import { api } from '../../lib/api'
import { dateKeyInTimezone, formatActivityDateRange, formatClock, formatDate, formatDateInTimezone, formatDateRange, formatMoney } from '../../lib/format'
import { countryForPlan, coverDestination, pickCityContext } from './map-locations'
import { activityCategory } from './activity-category'
import { ActivityIllustration } from './activity-illustration'
import { MediaImage } from './MediaImage'
import { TripCoverEditor } from './TripCoverEditor'
import { imageSubjectKey } from './trip-image-binding'
import { loadTripCover } from './trip-cover'

export function MetaRow({ label, value }: { label: string; value: string }) {
  return <div className="meta-row"><span>{label}</span><strong>{value}</strong></div>
}

type Day = { key: string; activities: PlanActivity[] }

const problemMessages: Record<string, string> = {
  'title is required': '缺少计划标题',
  'valid timezone is required': '缺少有效时区',
  'date range must be valid and at most 61 days': '日期范围无效或超过 61 天',
  'participants must be between 1 and 1000': '同行人数需要为 1–1000',
  'destinations are required': '缺少目的地',
  'activities are required': '缺少行程活动',
  'activities require bounded times, location, description and transport': '活动时间、地点、说明或交通不完整',
  'activity falls outside date range': '有活动超出计划日期范围',
  'activities overlap': '活动时间发生重叠',
  'budget item is invalid': '预算明细无效',
  'budget total must equal item sum': '预算合计与明细不一致',
  'budget currency must be a three-letter code': '预算币种需要三位字母代码',
  'lodging dates or place are invalid': '住宿日期或地点无效',
  'lodging nights overlap': '住宿日期重叠',
  'lodging contradicts lodging decision': '住宿信息与住宿决定冲突',
  'assumptions need unique IDs and text': '假设需要唯一标识和说明',
  'invalid source provenance': '资料来源信息无效',
  'fact claim is required': '核实事项缺少说明',
  'sourced facts require references': '有来源的信息缺少引用',
}

function ActivityImage({ activity, token, tripId, city, destinations, country }: {
  activity: PlanActivity
  token?: string
  tripId?: string
  city: string
  destinations: string[]
  country: string
}) {
  const category = activityCategory(activity)
  if (category !== 'landmark' && category !== 'museum') {
    return <div className="journey-place-media"><ActivityIllustration category={category} transport={activity.transport} /></div>
  }
  return <MediaImage
    token={token}
    tripId={tripId}
    subjectKey={imageSubjectKey('place', activity.location, city, country)}
    query={activity.location}
    kind="place"
    alt={activity.location}
    className="journey-place-media"
    city={city}
    destinations={destinations}
    country={country}
    category={category}
    transport={activity.transport}
  />
}

function problemText(problem: string) {
  if (problemMessages[problem]) return problemMessages[problem]
  if (problem.startsWith('unknown source:')) return '资料引用未找到对应来源'
  return '计划结构还有一项需要修正'
}

function groupByDay(activities: PlanActivity[], timeZone?: string): Day[] {
  const groups = new Map<string, PlanActivity[]>()
  for (const activity of activities) {
    const key = dateKeyInTimezone(activity.start, timeZone)
    groups.set(key, [...(groups.get(key) ?? []), activity])
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, items]) => ({ key, activities: items.sort((left, right) => left.start.localeCompare(right.start)) }))
}

function weekday(value: string, timeZone?: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  try {
    return new Intl.DateTimeFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', { timeZone, weekday: 'long' }).format(date)
  } catch {
    return ''
  }
}

export function PlanDetail({
  draft,
  current = false,
  preview = false,
  problems,
  confirmed,
  readOnly,
  busy,
  canPublish,
  onConfirm,
  onPublish,
  token,
  tripId,
  changedActivityIndices = [],
}: {
  draft: PlanDraft
  /** Shared current plan (M2) rather than the immutable V1 snapshot. */
  current?: boolean
  /** Read-only suggestion/history previews preserve the recorded confirmation state. */
  preview?: boolean
  problems: string[]
  confirmed: Set<string>
  readOnly: boolean
  busy: boolean
  canPublish: boolean
  onConfirm: (ids: string[]) => void
  onPublish: () => void
  /** Session token used for attributed image search; omitted in read-only previews. */
  token?: string
  /** Enables a browser-local manual cover for this trip. */
  tripId?: string
  /** Activities changed by the latest shared save, highlighted until the next edit. */
  changedActivityIndices?: number[]
}) {
  const [coverVersion, setCoverVersion] = useState(0)
  const [remoteCover, setRemoteCover] = useState<TripCover | null>(null)
  const localCover = tripId ? loadTripCover(tripId) : null
  useEffect(() => {
    if (!token || !tripId) return
    let active = true
    api.getTripCover(token, tripId)
      .then((value) => { if (active) setRemoteCover(value) })
      .catch(() => { if (active) setRemoteCover(null) })
    return () => { active = false }
  }, [token, tripId, coverVersion])
  const displayedCover = remoteCover
    ? { dataUrl: api.assetUrl(remoteCover.image_url), sourceName: remoteCover.source_name, sourceUrl: remoteCover.source_url, sourceType: remoteCover.source_type, author: remoteCover.author }
    : localCover
  const activities = draft.activities ?? []
  const cityContext = pickCityContext(draft.destinations, activities)
  const country = countryForPlan(draft.timezone)
  const days = groupByDay(activities, draft.timezone)
  const additionalUnresolved = draft.unresolved.filter((item) => !problems.includes(item))
  const pendingFacts = (draft.facts ?? []).filter((fact) => fact.pending)
  const verifiedFacts = (draft.facts ?? []).filter((fact) => !fact.pending)
  const moreDetailsCount = Number(Boolean(draft.constraints)) + draft.requirements.length + verifiedFacts.length + (draft.sources?.length ?? 0)
  const status = preview ? t('此版本预览') : current ? t('当前共享计划') : readOnly ? t('已发布') : t('当前草稿')
  const budgetText = typeof draft.budget?.total_minor === 'number' ? formatMoney(draft.budget.total_minor, draft.budget.currency) : t('待估算')

  function toggleAssumption(id: string) {
    const next = new Set(confirmed)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    onConfirm([...next])
  }

  function assumptionRows() {
    return <div className="assumptions-list">{draft.assumptions?.map((item) => (
      <label className={`assumption-row ${confirmed.has(item.id) || (readOnly && !preview) ? 'checked' : ''}`} key={item.id}>
        <input type="checkbox" aria-label={item.text} checked={(readOnly && !preview) || confirmed.has(item.id)} disabled={readOnly || busy} onChange={() => toggleAssumption(item.id)} />
        <span className="custom-check"><Check size={13} /></span><span>{item.text}<small className="assumption-state" aria-hidden="true">{confirmed.has(item.id) || (readOnly && !preview) ? t('已确认') : t('AI 建议，待确认')}</small></span>
      </label>
    ))}</div>
  }

  return (
    <div className="plan-detail journey-plan">
      <header className="journey-hero">
        {displayedCover ? <>
          <img className="journey-hero-media" src={displayedCover.dataUrl} alt={draft.title} />
          {displayedCover.sourceUrl
            ? <a className="journey-cover-source" href={displayedCover.sourceUrl} target="_blank" rel="noreferrer">{t('行程封面')} · {displayedCover.sourceName}{displayedCover.author ? ` · ${displayedCover.author}` : ''}</a>
            : <span className="journey-cover-source">{t('行程封面')} · {displayedCover.sourceName}{displayedCover.author ? ` · ${displayedCover.author}` : ''}</span>}
        </> : <MediaImage token={token} tripId={tripId} subjectKey="cover" query={coverDestination(draft.destinations, draft.title) || draft.title} kind="destination" alt={draft.destinations[0] ?? draft.title} className="journey-hero-media" destinations={draft.destinations} country={country} />}
        {tripId && <div className="journey-cover-actions"><TripCoverEditor tripId={tripId} token={token} remote={remoteCover} onSaved={() => setCoverVersion((value) => value + 1)} /></div>}
        <div className="journey-hero-copy">
          <span className="journey-status"><Compass size={14} />{status}</span>
          <h2>{draft.title || t('行程计划')}</h2>
          <div className="journey-chips">
            {draft.destinations.length > 0 && <span><MapPin size={15} />{draft.destinations.join(getStoredLocale() === 'en' ? ', ' : '、')}</span>}
            <span><CalendarDays size={15} />{formatDateRange(draft.start_date, draft.end_date)}</span>
            {typeof draft.participants === 'number' && <span><Users size={15} />{t(`${draft.participants} 人`)}</span>}
            {draft.timezone && <span><Clock size={15} />{draft.timezone}</span>}
          </div>
        </div>
        <div className="journey-stats">
          <div><strong>{days.length}</strong><span>{t('天')}</span></div>
          <div><strong>{activities.length}</strong><span>{t('个地点')}</span></div>
          <div><strong>{budgetText}</strong><span>{t('预算')}</span></div>
        </div>
      </header>

      {((draft.assumptions?.length ?? 0) > 0 || draft.unresolved.length > 0) && <p className="journey-ai-note">{t('以下内容暂按 AI 建议安排，你可以在生成计划后随时修改。')}</p>}

      {problems.length > 0 && (
        <section className="journey-alert problems-section">
          <div className="journey-alert-icon"><TriangleAlert size={18} /></div>
          <div><h3>{t('计划结构需要修正')}</h3><p>{t('这些是结构问题；偏好和未确定信息不会阻止查看。')}</p><ul className="problem-list">{problems.map((problem, index) => <li key={`${index}-${problem}`}>{problemText(problem)}</li>)}</ul></div>
        </section>
      )}

      <section className="journey-days" aria-labelledby="journey-days-heading">
        <div className="journey-section-head">
          <div><span className="eyebrow">{t('每日行程')}</span><h3 id="journey-days-heading">{t('行程安排')}</h3></div>
          <span className="journey-section-meta">{t(`${days.length} 天`)} · {t(`${activities.length} 个地点`)}</span>
        </div>
        {days.length === 0 ? (
          <div className="journey-empty"><MapPin size={24} /><p>{t('每一天的安排会在这里出现。')}</p></div>
        ) : days.map((day, dayIndex) => (
          <article className="journey-day" key={day.key}>
            <header className="journey-day-head">
              <div className="journey-day-title">
                <span className="journey-day-number">{t(`第 ${dayIndex + 1} 天`)}</span>
                <h4>{formatDateInTimezone(day.activities[0].start, draft.timezone)}<small>{weekday(day.activities[0].start, draft.timezone)}</small></h4>
              </div>
              <span className="journey-day-count">{t(`${day.activities.length} 个地点`)}</span>
            </header>
            <div className="journey-places">
              {day.activities.map((activity, index) => (
                <article
                  className={`journey-place${changedActivityIndices.includes(activities.indexOf(activity)) ? ' activity-changed' : ''}`}
                  key={`${activity.start}-${index}`}
                  data-activity-index={activities.indexOf(activity)}
                  data-changed={changedActivityIndices.includes(activities.indexOf(activity)) || undefined}
                  role="button"
                  tabIndex={0}
                  aria-label={`${t('在地图中查看')} ${activity.location}`}
                  onClick={() => window.dispatchEvent(new CustomEvent('playpair:select-place', { detail: activities.indexOf(activity) }))}
                  onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); window.dispatchEvent(new CustomEvent('playpair:select-place', { detail: activities.indexOf(activity) })) } }}
                >
                  <div className={`journey-place-photo tint-${(dayIndex + index) % 4}`}>
                    <ActivityImage activity={activity} token={token} tripId={tripId} city={cityContext} destinations={draft.destinations} country={country} />
                  </div>
                  <div className="journey-place-body">
                    <div className="journey-place-head">
                      <div>
                        <span className="journey-place-time"><Clock size={13} />{formatClock(activity.start, draft.timezone)} – {formatClock(activity.end, draft.timezone)}</span>
                        <h5>{activity.location}</h5>
                      </div>
                      <span className="journey-transport">{activity.transport}</span>
                    </div>
                    <p>{activity.description}</p>
                    <small>{formatActivityDateRange(activity.start, activity.end, draft.timezone)}</small>
                  </div>
                </article>
              ))}
            </div>
          </article>
        ))}
      </section>

      {draft.lodging_needed === true && (
        <section className="journey-lodging">
          <div className="journey-lodging-title"><BedDouble size={18} /><strong>{t('住宿安排')}</strong></div>
          {draft.lodging.length ? draft.lodging.map((stay) => <div className="journey-lodging-row" key={`${stay.place}-${stay.check_in}`}><span>{stay.place}</span><small>{formatDate(stay.check_in)} – {formatDate(stay.check_out)}</small></div>) : <p className="muted-copy">{t('地点待确定')}</p>}
        </section>
      )}

      {(draft.assumptions?.length ?? 0) > 0 && (!readOnly || preview) && (
        <section className="journey-assumptions">
          <div className="journey-assumption-head"><CircleHelp size={18} /><div><h3>{t(preview ? '此版本中的假设' : 'AI 的暂定假设')}</h3><p>{preview ? t('假设确认状态按此版本记录显示。') : t('这些假设会随 V1 一起发布，之后仍可修改。')}</p></div></div>
          {assumptionRows()}
        </section>
      )}

      {pendingFacts.length > 0 && <section className="plan-section pending-facts-section"><div className="plan-section-title"><span className="section-symbol amber"><TriangleAlert size={16} /></span><div><h3>{t('需要核实')}</h3><p>{t('出发前复核价格、营业时间等信息')}</p></div></div><div className="fact-list">{pendingFacts.map((fact, index) => <div className="fact-row" key={`${index}-${fact.claim}`}><span><TriangleAlert size={15} /></span><div><strong>{fact.claim}</strong>{fact.note && <p>{fact.note}</p>}{fact.source_urls?.map((url) => <a href={url} target="_blank" rel="noreferrer" key={url}>{url}</a>)}</div><small>{t('待核实')}</small></div>)}</div></section>}

      <details className="more-plan-details journey-checklist">
        <summary>{t('出发前检查')}<span>{moreDetailsCount + additionalUnresolved.length}</span></summary>
        <div className="more-plan-content">
          <section className="plan-section">
            <div className="plan-section-title"><span className="section-symbol green"><Wallet size={16} /></span><div><h3>{t('预算')}</h3><p>{draft.budget?.currency || t('币种待确认')}</p></div></div>
            <strong className="budget-total">{formatMoney(draft.budget?.total_minor, draft.budget?.currency)}</strong>
            {draft.budget?.items?.map((item, index) => <div className="budget-item" key={`${item.label}-${index}`}><span>{item.label}</span><span>{formatMoney(item.amount_minor, draft.budget?.currency)}</span></div>)}
          </section>

          <section className="plan-section">
            <div className="plan-section-title"><span className="section-symbol lavender"><CircleHelp size={16} /></span><div><h3>{t('尚未确定')}</h3><p>{t('出发前需要确认的信息')}</p></div></div>
            {additionalUnresolved.length > 0 ? <ul className="plain-list">{additionalUnresolved.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul> : <p className="muted-copy">{t('目前没有额外未解决事项。')}</p>}
          </section>

          {(draft.assumptions?.length ?? 0) > 0 && readOnly && !preview && <section className="plan-section assumptions-section"><div className="plan-section-title"><span className="section-symbol amber"><CircleHelp size={16} /></span><div><h3>{t('需要你确认的假设')}</h3><p>{t('已随 V1 发布')}</p></div></div>{assumptionRows()}</section>}

          {draft.constraints && <section className="plan-section"><div className="plan-section-title"><span className="section-symbol blue"><Check size={16} /></span><div><h3>{t('硬性边界')}</h3><p>{t('不可被偏好或推荐结果覆盖的条件')}</p></div></div><div className="constraint-list"><MetaRow label={t('最早日期')} value={draft.constraints.earliest_date || t('未设置')} /><MetaRow label={t('最晚日期')} value={draft.constraints.latest_date || t('未设置')} /><MetaRow label={t('预算上限')} value={draft.constraints.max_budget_minor === null ? t('未设置') : formatMoney(draft.constraints.max_budget_minor, draft.budget.currency)} /><MetaRow label={t('必须包含')} value={draft.constraints.required_destinations.join(getStoredLocale() === 'en' ? ', ' : '、') || t('未设置')} /></div></section>}

          {draft.requirements.length > 0 && <section className="plan-section"><div className="plan-section-title"><span className="section-symbol green"><Check size={16} /></span><div><h3>{t('已记录的需要')}</h3><p>{t('本次讨论中的要求')}</p></div></div><ul className="plain-list">{draft.requirements.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></section>}

          {verifiedFacts.length > 0 && <section className="plan-section"><div className="plan-section-title"><span className="section-symbol blue"><Sparkles size={16} /></span><div><h3>{t('信息依据')}</h3><p>{t('搜索结果可能随时间变化')}</p></div></div><div className="fact-list">{verifiedFacts.map((fact, index) => <div className="fact-row" key={`${index}-${fact.claim}`}><span><CheckCircle2 size={15} /></span><div><strong>{fact.claim}</strong>{fact.note && <p>{fact.note}</p>}{fact.source_urls?.map((url) => <a href={url} target="_blank" rel="noreferrer" key={url}>{url}</a>)}</div><small>{t('有来源')}</small></div>)}</div></section>}

          {(draft.sources?.length ?? 0) > 0 && <section className="plan-section"><div className="plan-section-title"><span className="section-symbol blue"><FileText size={16} /></span><div><h3>{t('参考来源')}</h3><p>{draft.sources.length} {t(' 条资料')}</p></div></div><div>{draft.sources.map((source, index) => <article className="source-row" key={`${index}-${source.url}`}><a href={source.url} target="_blank" rel="noreferrer">{source.title || source.url}</a><p>{source.excerpt}</p><small>{t('检索于 ')}{source.retrieved_at}</small></article>)}</div></section>}
        </div>
      </details>

      <div className="publish-row">
        <div className="publish-copy">{preview ? <><FileText size={16} aria-hidden="true" /><span>{t('建议或历史预览，不会修改当前计划。')}</span></> : readOnly ? <><CheckCircle2 size={16} /><span>{current ? t('这是大家共同编辑的当前计划。') : t('这是已发布的只读 V1。')}</span></> : problems.length ? <><TriangleAlert size={16} /><span>{t('修正结构问题后即可发布；偏好可以之后修改。')}</span></> : <><CheckCircle2 size={16} /><span>{t('计划可以发布为 V1。')}</span></>}</div>
        {!readOnly && <button className="button-primary" disabled={!canPublish || busy} onClick={onPublish}>{busy ? t('保存中…') : t('发布 V1')} <ArrowRight size={16} /></button>}
      </div>
    </div>
  )
}

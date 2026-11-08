import { ArrowRight, Check, CheckCircle2, CircleHelp, Compass, FileText, Sparkles, TriangleAlert } from 'lucide-react'
import type { PlanDraft } from '../../domain'
import { getStoredLocale, translate as t } from '../../i18n'
import { formatActivityDateRange, formatClock, formatDate, formatMoney } from '../../lib/format'

export function MetaRow({ label, value }: { label: string; value: string }) {
  return <div className="meta-row"><span>{label}</span><strong>{value}</strong></div>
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
  reviewed = false,
  onReview,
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
  reviewed?: boolean
  onReview?: (checked: boolean) => void
  changedActivityIndices?: number[]
}) {
  const assumptionIds = draft.assumptions?.map((item) => item.id) ?? []
  const additionalUnresolved = draft.unresolved.filter((item) => !problems.includes(item))
  const pendingFacts = (draft.facts ?? []).filter((fact) => fact.pending)
  const verifiedFacts = (draft.facts ?? []).filter((fact) => !fact.pending)
  const moreDetailsCount = Number(Boolean(draft.constraints)) + draft.requirements.length + verifiedFacts.length + (draft.sources?.length ?? 0)

  function toggleAssumption(id: string) {
    const next = new Set(confirmed)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    onConfirm([...next])
  }

  return (
    <div className="plan-detail">
      {problems.length > 0 && (
        <section className="plan-section problems-section">
          <div className="plan-section-title"><span className="section-symbol danger"><TriangleAlert size={16} /></span><div><h3>{t("还需要补充")}</h3><p>{t('这些事项处理后才能发布计划。')}</p></div></div>
          <ul className="problem-list">{problems.map((problem, index) => <li key={`${index}-${problem}`}>{problem}</li>)}</ul>
        </section>
      )}
      <section className="plan-section">
        <div className="plan-section-title"><span className="section-symbol blue"><Compass size={16} /></span><div><h3>{t("行程安排")}</h3><p>{draft.timezone || t('时区待确定')}{typeof draft.participants === 'number' ? ` · ${draft.participants} ${getStoredLocale() === 'en' ? draft.participants === 1 ? 'person' : 'people' : '人'}` : ''}</p></div></div>
        {(draft.activities?.length ?? 0) > 0 ? (
          <div className="activity-list">
            {draft.activities?.map((activity, index) => (
              <article className={`activity-row${changedActivityIndices.includes(index) ? ' activity-changed' : ''}`} data-activity-index={index} data-changed={changedActivityIndices.includes(index) || undefined} key={`${activity.start}-${index}`}>
                <div className="activity-time"><strong>{formatClock(activity.start, draft.timezone)}–{formatClock(activity.end, draft.timezone)}</strong><span>{formatActivityDateRange(activity.start, activity.end, draft.timezone)}</span></div>
                <span className="activity-stem" />
                <div className="activity-info"><h4>{activity.location}</h4><p>{activity.description}</p><small>{activity.transport}</small></div>
              </article>
            ))}
          </div>
        ) : <p className="muted-copy">{t("每日安排还没有补齐。")}</p>}
        {draft.lodging_needed === true && <div className="stay-summary"><strong>{t("住宿安排")}</strong>{draft.lodging.length ? draft.lodging.map((stay) => <span key={`${stay.place}-${stay.check_in}`}>{stay.place} · {formatDate(stay.check_in)} – {formatDate(stay.check_out)}</span>) : <span>{t("地点待确定")}</span>}</div>}
      </section>

      <div className="plan-two-col">
        <section className="plan-section">
          <div className="plan-section-title"><span className="section-symbol green"><FileText size={16} /></span><div><h3>{t("预算")}</h3><p>{draft.budget?.currency || t('币种待确认')}</p></div></div>
          <strong className="budget-total">{formatMoney(draft.budget?.total_minor, draft.budget?.currency)}</strong>
          {draft.budget?.items?.map((item, index) => <div className="budget-item" key={`${item.label}-${index}`}><span>{item.label}</span><span>{formatMoney(item.amount_minor, draft.budget?.currency)}</span></div>)}
        </section>
        <section className="plan-section">
          <div className="plan-section-title"><span className="section-symbol lavender"><CircleHelp size={16} /></span><div><h3>{t("尚未确定")}</h3><p>{t("出发前需要确认的信息")}</p></div></div>
          {additionalUnresolved.length > 0 ? <ul className="plain-list">{additionalUnresolved.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul> : <p className="muted-copy">{t("目前没有额外未解决事项。")}</p>}
        </section>
      </div>

      {(draft.assumptions?.length ?? 0) > 0 && (
        <section className="plan-section assumptions-section">
          <div className="plan-section-title"><span className="section-symbol amber"><CircleHelp size={16} /></span><div><h3>{t(preview ? '此版本中的假设' : '需要你确认的假设')}</h3><p>{preview ? t('假设确认状态按此版本记录显示。') : readOnly ? current ? t('已全部确认') : t('已随初步方案发布') : t('确认后才能发布计划')}</p></div></div>
          <div className="assumptions-list">{draft.assumptions?.map((item) => (
            <label className={`assumption-row ${confirmed.has(item.id) || (readOnly && !preview) ? 'checked' : ''}`} key={item.id}>
              <input type="checkbox" checked={(readOnly && !preview) || confirmed.has(item.id)} disabled={readOnly || busy} onChange={() => toggleAssumption(item.id)} />
              <span className="custom-check"><Check size={13} /></span><span>{item.text}</span>
            </label>
          ))}</div>
        </section>
      )}

      {pendingFacts.length > 0 && <section className="plan-section pending-facts-section"><div className="plan-section-title"><span className="section-symbol amber"><TriangleAlert size={16} /></span><div><h3>{t("需要核实")}</h3><p>{t("出发前复核价格、营业时间等信息")}</p></div></div><div className="fact-list">{pendingFacts.map((fact, index) => <div className="fact-row" key={`${index}-${fact.claim}`}><span><TriangleAlert size={15} /></span><div><strong>{fact.claim}</strong>{fact.note && <p>{fact.note}</p>}{fact.source_urls?.map((url) => <a href={url} target="_blank" rel="noreferrer" key={url}>{url}</a>)}</div><small>{t("待核实")}</small></div>)}</div></section>}

      {moreDetailsCount > 0 && (
        <details className="more-plan-details">
          <summary>{t("更多计划详情 ")}<span>{moreDetailsCount}</span></summary>
          <div className="more-plan-content">
            {draft.constraints && <section className="plan-section"><div className="plan-section-title"><span className="section-symbol blue"><Check size={16} /></span><div><h3>{t("硬性边界")}</h3><p>{t("不可被偏好或推荐结果覆盖的条件")}</p></div></div><div className="constraint-list"><MetaRow label={t("最早日期")} value={draft.constraints.earliest_date || t('未设置')} /><MetaRow label={t("最晚日期")} value={draft.constraints.latest_date || t('未设置')} /><MetaRow label={t("预算上限")} value={draft.constraints.max_budget_minor === null ? t('未设置') : formatMoney(draft.constraints.max_budget_minor, draft.budget.currency)} /><MetaRow label={t("必须包含")} value={draft.constraints.required_destinations.join(getStoredLocale() === 'en' ? ', ' : '、') || t('未设置')} /></div></section>}

            {draft.requirements.length > 0 && <section className="plan-section"><div className="plan-section-title"><span className="section-symbol green"><Check size={16} /></span><div><h3>{t("已记录的需要")}</h3><p>{t("本次讨论中的要求")}</p></div></div><ul className="plain-list">{draft.requirements.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></section>}

            {verifiedFacts.length > 0 && <section className="plan-section"><div className="plan-section-title"><span className="section-symbol blue"><Sparkles size={16} /></span><div><h3>{t("信息依据")}</h3><p>{t("搜索结果可能随时间变化")}</p></div></div><div className="fact-list">{verifiedFacts.map((fact, index) => <div className="fact-row" key={`${index}-${fact.claim}`}><span><CheckCircle2 size={15} /></span><div><strong>{fact.claim}</strong>{fact.note && <p>{fact.note}</p>}{fact.source_urls?.map((url) => <a href={url} target="_blank" rel="noreferrer" key={url}>{url}</a>)}</div><small>{t("有来源")}</small></div>)}</div></section>}

            {(draft.sources?.length ?? 0) > 0 && <section className="plan-section"><div className="plan-section-title"><span className="section-symbol blue"><FileText size={16} /></span><div><h3>{t("参考来源")}</h3><p>{draft.sources.length} {t(" 条资料")}</p></div></div><div>{draft.sources.map((source, index) => <article className="source-row" key={`${index}-${source.url}`}><a href={source.url} target="_blank" rel="noreferrer">{source.title || source.url}</a><p>{source.excerpt}</p><small>{t("检索于 ")}{source.retrieved_at}</small></article>)}</div></section>}
          </div>
        </details>
      )}

      {!readOnly && onReview && <label className="plan-review"><input type="checkbox" checked={reviewed} disabled={busy} onChange={(event) => onReview(event.target.checked)} /><span><strong>{t('所有信息确认无误')}</strong><small>{t('已核对日期、人数、地点、预算与待核实信息。方案更新后，请重新确认。')}</small></span></label>}
      <div className="publish-row">
        <div className="publish-copy">{preview ? <><FileText size={16} aria-hidden="true" /><span>{t('建议或历史预览，不会修改当前计划。')}</span></> : readOnly ? <><CheckCircle2 size={16} /><span>{current ? t('这是大家共同编辑的当前计划。') : t('这是发布时的初步方案。')}</span></> : problems.length ? <><TriangleAlert size={16} /><span>{t('完成上方事项后可发布。')}</span></> : !allConfirmed(assumptionIds, confirmed) ? <><CircleHelp size={16} /><span>{t('确认全部假设后可发布。')}</span></> : <><CheckCircle2 size={16} /><span>{t('核对全部信息后，即可发布初步方案。')}</span></>}</div>
        {!readOnly && <button className="button-primary" disabled={!canPublish || busy || (Boolean(onReview) && !reviewed)} onClick={onPublish}>{busy ? t('保存中…') : t('发布初步方案')} <ArrowRight size={16} /></button>}
      </div>
    </div>
  )
}

function allConfirmed(ids: string[], confirmed: Set<string>) {
  return ids.every((id) => confirmed.has(id))
}

import type { PlanDraft } from '../../domain'
import { getStoredLocale, translate as t } from '../../i18n'
import { changePathLabel, formatChangeValue, planChanges, type PlanChange } from './plan-changes'
import './SharedPlan.css'

export function PlanChangeList({ changes, before, after, beforeLabel = '当前安排', afterLabel = '修改后' }: { changes: PlanChange[]; before: PlanDraft; after: PlanDraft; beforeLabel?: string; afterLabel?: string }) {
  const locale = getStoredLocale() === 'en' ? 'en-US' : 'zh-CN'
  return <dl className="plan-change-list">{changes.map((change, index) => (
    <div className="plan-change" key={`${change.path}-${index}`}>
      <dt>{changePathLabel(change.path, t)}<span className="plan-change-kind">{t(change.before === undefined ? '新增' : change.after === undefined ? '移除' : '修改')}</span></dt>
      <dd>
        <div className="plan-change-before"><span>{t(beforeLabel)}</span><p>{formatChangeValue(change.before, change.path, before, locale, t)}</p></div>
        <div className="plan-change-after"><span>{t(afterLabel)}</span><p>{formatChangeValue(change.after, change.path, after, locale, t)}</p></div>
      </dd>
    </div>
  ))}</dl>
}

export function PlanChangePreview({ before, after }: { before: PlanDraft; after: PlanDraft }) {
  const changes = planChanges(before, after)
  return <section className="plan-change-preview" aria-label={t('计划变更预览')}>
    <div className="plan-change-heading"><h4>{t('这次改了什么')}</h4><span>{t('仅显示有变化的内容')}</span></div>
    {changes.length ? <PlanChangeList changes={changes} before={before} after={after} /> : <p className="shared-hint">{t('计划内容没有变化。')}</p>}
  </section>
}

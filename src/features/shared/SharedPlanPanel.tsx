import { useState } from 'react'
import { CheckCircle2, Pencil, RefreshCw, Sparkles, UserPlus } from 'lucide-react'
import type { PlanDraft, SharedPlan } from '../../domain'
import { getStoredLocale, translate as t } from '../../i18n'
import { formatDate, formatDateRange } from '../../lib/format'
import { PlanDetail } from '../trip/PlanDetail'
import { SharedPlanEditor, type SharedSaveResult } from './SharedPlanEditor'

export function SharedPlanPanel({
  shared,
  userId,
  ownerId,
  busy,
  loading,
  token,
  onSave,
  onRefresh,
  onInvite,
  onEditWithAI,
  status,
}: {
  shared: SharedPlan
  userId: string
  ownerId: string
  busy: boolean
  loading: boolean
  token?: string
  onSave: (revision: number, plan: PlanDraft, confirmed: string[]) => Promise<SharedSaveResult>
  onRefresh: () => void
  onInvite?: () => void
  onEditWithAI?: () => void
  status?: string
}) {
  const [editing, setEditing] = useState(false)
  const plan = shared.plan
  const when = formatDate(shared.updated_at)
  const updated = shared.editor_id === userId ? t(`你更新于 ${when}`) : shared.editor_id === ownerId ? t(`发起人更新于 ${when}`) : t(`其他成员更新于 ${when}`)

  return (
    <div className="plan-page shared-plan-page">
      <div className="plan-page-head shared-plan-head">
        <div>
          <span className="eyebrow">{t(`当前计划 · 修订 ${shared.revision}`)}</span>
          {editing && <h2>{plan.title || t('行程计划')}</h2>}
          <p>{[status, plan.destinations.join(getStoredLocale() === 'en' ? ', ' : '、'), formatDateRange(plan.start_date, plan.end_date), plan.timezone, updated].filter(Boolean).join(' · ')}</p>
        </div>
        {!editing && (
          <div className="shared-head-actions">
            {onInvite && <button type="button" className="button-secondary" disabled={loading} onClick={onInvite}><UserPlus size={15} />{t('邀请朋友')}</button>}
            <button type="button" className="button-secondary" disabled={loading} onClick={onRefresh}><RefreshCw size={15} />{t('刷新')}</button>
            {onEditWithAI && <button type="button" className="button-primary" disabled={loading} onClick={onEditWithAI}><Sparkles size={15} />{t('与 AI 一起修改')}</button>}
            <button type="button" className="button-secondary" disabled={loading} onClick={() => setEditing(true)}><Pencil size={15} />{t('编辑计划')}</button>
          </div>
        )}
      </div>
      {editing ? (
        <>
          <p className="shared-hint shared-edit-intro">{t('所有成员编辑的是同一份当前计划。保存后会成为新的修订，其他人刷新后可以看到。已有的日期、预算上限、必去地点和需要只能收紧，不能放宽。')}</p>
          <SharedPlanEditor latest={shared} busy={busy} onSave={onSave} onClose={() => setEditing(false)} />
        </>
      ) : (
        <>
          <p className="shared-banner"><CheckCircle2 size={16} />{t('这是大家共同编辑的当前计划；V1 保持不变。')}</p>
          <PlanDetail draft={plan} current problems={[]} confirmed={new Set(shared.confirmed_assumptions)} readOnly busy={false} canPublish={false} onConfirm={() => undefined} onPublish={() => undefined} token={token} tripId={shared.trip_id} />
        </>
      )}
    </div>
  )
}

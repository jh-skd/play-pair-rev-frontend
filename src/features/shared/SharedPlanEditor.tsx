import { useMemo, useRef, useState } from 'react'
import { Lock, Plus, Save, Trash2, TriangleAlert } from 'lucide-react'
import type { PlanDraft, SharedPlan } from '../../domain'
import { translate as t } from '../../i18n'
import { formatMoney } from '../../lib/format'
import { PlanDetail } from '../trip/PlanDetail'
import { PlanChangePreview } from './PlanChangePreview'
import { dayNumber, localParts, sharedSaveProblems, zonedInstant } from './plan-rules'
import './SharedPlan.css'

export type SharedSaveResult = { ok: boolean; message?: string }

type Row<T> = T & { key: number }
type ActivityForm = Row<{ date: string; start: string; end: string; location: string; description: string; transport: string }>
type CostForm = Row<{ label: string; amount: string }>
type StayForm = Row<{ place: string; check_in: string; check_out: string }>
type TextForm = Row<{ value: string }>

interface FormState {
  title: string
  start_date: string
  end_date: string
  participants: string
  destinations: TextForm[]
  addedRequirements: TextForm[]
  activities: ActivityForm[]
  currency: string
  items: CostForm[]
  lodgingNeeded: boolean | null
  stays: StayForm[]
}

let nextKey = 1_000_000
const newKey = () => nextKey++

function minorToInput(value: number) {
  return Number.isInteger(value) ? (value / 100).toFixed(value % 100 === 0 ? 0 : 2) : ''
}

function inputToMinor(value: string) {
  const text = value.trim()
  return /^\d+(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : Number.NaN
}

function sameText(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

function fromPlan(plan: PlanDraft, locked: string[]): FormState {
  return {
    title: plan.title,
    start_date: plan.start_date,
    end_date: plan.end_date,
    participants: String(plan.participants),
    destinations: plan.destinations.map((value, key) => ({ key, value })),
    addedRequirements: plan.requirements.filter((item) => !locked.some((value) => sameText(value, item))).map((value, key) => ({ key, value })),
    activities: plan.activities.map((activity, key) => {
      const start = localParts(activity.start, plan.timezone)
      const end = localParts(activity.end, plan.timezone)
      return { key, date: start.date, start: start.time, end: end.time, location: activity.location, description: activity.description, transport: activity.transport }
    }),
    currency: plan.budget.currency,
    items: plan.budget.items.map((item, key) => ({ key, label: item.label, amount: minorToInput(item.amount_minor) })),
    lodgingNeeded: plan.lodging_needed,
    stays: plan.lodging.map((stay, key) => ({ key, ...stay })),
  }
}

/** Builds a complete plan; fields the editor does not expose come from the current base. */
function toPlan(form: FormState, base: PlanDraft): PlanDraft {
  const timezone = base.timezone
  const items = form.items.map((item) => ({ label: item.label.trim(), amount_minor: inputToMinor(item.amount) }))
  const total = items.reduce((sum, item) => sum + (Number.isInteger(item.amount_minor) ? item.amount_minor : 0), 0)
  const added = form.addedRequirements.map((item) => item.value.trim())
    .filter((value) => !base.requirements.some((item) => sameText(item, value)))
  return {
    ...base,
    title: form.title.trim(),
    start_date: form.start_date,
    end_date: form.end_date,
    participants: /^\d+$/.test(form.participants.trim()) ? Number(form.participants) : Number.NaN,
    destinations: form.destinations.map((item) => item.value.trim()),
    requirements: [...base.requirements, ...added],
    activities: form.activities.map((activity) => {
      const day = dayNumber(activity.date)
      // An end time at or before the start continues into the next day.
      const endDate = day !== null && activity.end <= activity.start ? new Date((day + 1) * 86_400_000).toISOString().slice(0, 10) : activity.date
      return {
        start: zonedInstant(activity.date, activity.start, timezone),
        end: zonedInstant(endDate, activity.end, timezone),
        location: activity.location.trim(),
        description: activity.description.trim(),
        transport: activity.transport.trim(),
      }
    }),
    budget: { currency: form.currency.trim(), total_minor: total, items },
    lodging_needed: form.lodgingNeeded,
    lodging: form.lodgingNeeded ? form.stays.map((stay) => ({ place: stay.place.trim(), check_in: stay.check_in, check_out: stay.check_out })) : [],
  }
}

function comparable(form: FormState) {
  return JSON.stringify(form, (key, value: unknown) => key === 'key' ? undefined : value)
}

export function SharedPlanEditor({
  latest,
  busy,
  onSave,
  onClose,
  mode = 'save',
}: {
  /** Newest shared plan known to the app; may move ahead of the base while editing. */
  latest: SharedPlan
  busy: boolean
  onSave: (revision: number, plan: PlanDraft, confirmed: string[]) => Promise<SharedSaveResult>
  onClose: () => void
  /** Suggestions may retain business conflicts; applying them remains a separate server-validated action. */
  mode?: 'save' | 'proposal'
}) {
  const [base, setBase] = useState(latest)
  const [form, setForm] = useState(() => fromPlan(latest.plan, latest.plan.requirements))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const plan = useMemo(() => toPlan(form, base.plan), [form, base])
  const problems = useMemo(() => sharedSaveProblems(base.plan, plan, base.confirmed_assumptions), [base, plan])
  const dirty = comparable(form) !== comparable(fromPlan(base.plan, base.plan.requirements))
  const stale = latest.revision !== base.revision
  const constraints = base.plan.constraints
  const proposalMode = mode === 'proposal'
  const invalidNumbers = !Number.isSafeInteger(plan.participants)
    || plan.budget.items.some((item) => !Number.isSafeInteger(item.amount_minor))
    || !Number.isSafeInteger(plan.budget.total_minor)
  const blocked = proposalMode ? invalidNumbers : stale || problems.length > 0
  const editingDisabled = busy || saving

  const update = (patch: Partial<FormState>) => setForm((current) => ({ ...current, ...patch }))
  function updateRow<K extends 'destinations' | 'addedRequirements' | 'activities' | 'items' | 'stays'>(field: K, key: number, patch: Partial<FormState[K][number]>) {
    setForm((current) => ({ ...current, [field]: current[field].map((row) => row.key === key ? { ...row, ...patch } : row) }))
  }
  function removeRow(field: 'destinations' | 'addedRequirements' | 'activities' | 'items' | 'stays', key: number) {
    setForm((current) => ({ ...current, [field]: (current[field] as Row<object>[]).filter((row) => row.key !== key) }))
  }

  async function save() {
    if (savingRef.current || busy || !dirty || blocked) return
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      const result = await onSave(base.revision, plan, base.confirmed_assumptions)
      if (result.ok) onClose()
      else if (result.message) setError(result.message)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('保存未完成，你的修改仍在这里。'))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return (
    <form className="shared-editor" aria-label={t(proposalMode ? '建议计划修改' : '编辑当前计划')} aria-busy={editingDisabled} onSubmit={(event) => { event.preventDefault(); void save() }}>
      {stale && !proposalMode && (
        <div className="shared-conflict" role="alert">
          <TriangleAlert size={17} />
          <div>
            <strong>{t(`其他成员刚刚保存了修订 ${latest.revision}。`)}</strong>
            <p>{t('你的修改还在，没有被保存。请先看一下最新版本：可以放弃自己的修改，也可以基于最新版本继续保存，届时表单中的内容会替换最新版本的对应部分，对方新增的需要会保留。')}</p>
            <details><summary>{t('查看最新版本')}</summary><PlanDetail draft={latest.plan} current problems={[]} confirmed={new Set(latest.confirmed_assumptions)} readOnly busy={false} canPublish={false} onConfirm={() => undefined} onPublish={() => undefined} /></details>
            <div className="shared-conflict-actions">
              <button type="button" className="button-secondary" disabled={editingDisabled} onClick={onClose}>{t('放弃我的修改')}</button>
              <button type="button" className="button-primary" disabled={editingDisabled} onClick={() => { setBase(latest); setError('') }}>{t('基于最新版本继续编辑')}</button>
            </div>
          </div>
        </div>
      )}

      <fieldset className="shared-edit-fields" disabled={editingDisabled}>
      <section className="plan-section shared-edit-section">
        <h3>{t('基本信息')}</h3>
        <div className="shared-grid">
          <label className="shared-field wide"><span>{t('计划标题')}</span><input value={form.title} maxLength={200} onChange={(event) => update({ title: event.target.value })} /></label>
          <label className="shared-field"><span>{t('开始日期')}</span><input type="date" value={form.start_date} onChange={(event) => update({ start_date: event.target.value })} /></label>
          <label className="shared-field"><span>{t('结束日期')}</span><input type="date" value={form.end_date} onChange={(event) => update({ end_date: event.target.value })} /></label>
          <label className="shared-field"><span>{t('人数')}</span><input inputMode="numeric" value={form.participants} onChange={(event) => update({ participants: event.target.value })} /></label>
          <div className="shared-field"><span>{t('时区')}</span><p className="shared-static">{base.plan.timezone}</p></div>
        </div>
        <fieldset className="shared-list">
          <legend>{t('目的地')}</legend>
          {form.destinations.map((row, index) => (
            <div className="shared-row" key={row.key}>
              <input aria-label={`${t('目的地')} ${index + 1}`} value={row.value} onChange={(event) => updateRow('destinations', row.key, { value: event.target.value })} />
              <button type="button" className="icon-button subtle" aria-label={`${t('删除目的地')} ${index + 1}`} onClick={() => removeRow('destinations', row.key)}><Trash2 size={15} /></button>
            </div>
          ))}
          <button type="button" className="shared-add" onClick={() => update({ destinations: [...form.destinations, { key: newKey(), value: '' }] })}><Plus size={15} />{t('添加目的地')}</button>
        </fieldset>
      </section>

      <section className="plan-section shared-edit-section">
        <h3>{t('已记录的需要')}</h3>
        <p className="shared-hint">{t('已有的需要不能删除或改写，只能继续添加。')}</p>
        <ul className="shared-locked-list">{base.plan.requirements.map((item, index) => <li key={`${index}-${item}`}><Lock size={13} aria-hidden="true" />{item}</li>)}</ul>
        {form.addedRequirements.map((row, index) => (
          <div className="shared-row" key={row.key}>
            <input aria-label={`${t('新的需要')} ${index + 1}`} value={row.value} maxLength={500} onChange={(event) => updateRow('addedRequirements', row.key, { value: event.target.value })} />
            <button type="button" className="icon-button subtle" aria-label={`${t('删除新的需要')} ${index + 1}`} onClick={() => removeRow('addedRequirements', row.key)}><Trash2 size={15} /></button>
          </div>
        ))}
        <button type="button" className="shared-add" onClick={() => update({ addedRequirements: [...form.addedRequirements, { key: newKey(), value: '' }] })}><Plus size={15} />{t('添加需要')}</button>
      </section>

      <section className="plan-section shared-edit-section">
        <h3>{t('每日安排')}</h3>
        <p className="shared-hint">{t(`时间按 ${base.plan.timezone} 填写；结束时间早于开始时间时视为次日。`)}</p>
        {form.activities.map((row, index) => (
          <fieldset className="shared-card" key={row.key}>
            <legend>{`${t('活动')} ${index + 1}`}</legend>
            <div className="shared-grid">
              <label className="shared-field"><span>{t('日期')}</span><input type="date" value={row.date} onChange={(event) => updateRow('activities', row.key, { date: event.target.value })} /></label>
              <label className="shared-field"><span>{t('开始')}</span><input type="time" value={row.start} onChange={(event) => updateRow('activities', row.key, { start: event.target.value })} /></label>
              <label className="shared-field"><span>{t('结束')}</span><input type="time" value={row.end} onChange={(event) => updateRow('activities', row.key, { end: event.target.value })} /></label>
              <label className="shared-field"><span>{t('交通方式')}</span><input value={row.transport} maxLength={200} onChange={(event) => updateRow('activities', row.key, { transport: event.target.value })} /></label>
              <label className="shared-field wide"><span>{t('地点')}</span><input value={row.location} maxLength={300} onChange={(event) => updateRow('activities', row.key, { location: event.target.value })} /></label>
              <label className="shared-field wide"><span>{t('说明')}</span><textarea rows={2} value={row.description} maxLength={2000} onChange={(event) => updateRow('activities', row.key, { description: event.target.value })} /></label>
            </div>
            <button type="button" className="shared-remove" onClick={() => removeRow('activities', row.key)}><Trash2 size={14} />{t('删除这项活动')}</button>
          </fieldset>
        ))}
        <button type="button" className="shared-add" onClick={() => update({ activities: [...form.activities, { key: newKey(), date: form.end_date || form.start_date, start: '10:00', end: '12:00', location: '', description: '', transport: '' }] })}><Plus size={15} />{t('添加活动')}</button>
      </section>

      <section className="plan-section shared-edit-section">
        <h3>{t('预算')}</h3>
        <div className="shared-grid">
          <label className="shared-field"><span>{t('币种')}</span><input value={form.currency} maxLength={3} disabled={constraints.max_budget_minor !== null} onChange={(event) => update({ currency: event.target.value.toUpperCase() })} /></label>
          <div className="shared-field"><span>{t('预算上限')}</span><p className="shared-static">{constraints.max_budget_minor === null ? t('未设置') : formatMoney(constraints.max_budget_minor, base.plan.budget.currency)}</p></div>
          <div className="shared-field"><span>{t('合计')}</span><p className="shared-static">{formatMoney(plan.budget.total_minor, plan.budget.currency || base.plan.budget.currency)}</p></div>
        </div>
        {form.items.map((row, index) => (
          <div className="shared-row" key={row.key}>
            <input aria-label={`${t('预算项目')} ${index + 1}`} placeholder={t('项目')} value={row.label} maxLength={200} onChange={(event) => updateRow('items', row.key, { label: event.target.value })} />
            <input aria-label={`${t('预算金额')} ${index + 1}`} className="shared-amount" inputMode="decimal" placeholder="0" value={row.amount} onChange={(event) => updateRow('items', row.key, { amount: event.target.value })} />
            <button type="button" className="icon-button subtle" aria-label={`${t('删除预算项目')} ${index + 1}`} onClick={() => removeRow('items', row.key)}><Trash2 size={15} /></button>
          </div>
        ))}
        <button type="button" className="shared-add" onClick={() => update({ items: [...form.items, { key: newKey(), label: '', amount: '' }] })}><Plus size={15} />{t('添加预算项目')}</button>
      </section>

      <section className="plan-section shared-edit-section">
        <h3>{t('住宿')}</h3>
        <div className="shared-choice" role="radiogroup" aria-label={t('是否需要住宿')}>
          <label><input type="radio" name="lodging-needed" checked={form.lodgingNeeded === true} onChange={() => update({ lodgingNeeded: true })} />{t('需要住宿')}</label>
          <label><input type="radio" name="lodging-needed" checked={form.lodgingNeeded === false} onChange={() => update({ lodgingNeeded: false })} />{t('不需要住宿')}</label>
        </div>
        {form.lodgingNeeded && <>
          {form.stays.map((row, index) => (
            <fieldset className="shared-card" key={row.key}>
              <legend>{`${t('住宿')} ${index + 1}`}</legend>
              <div className="shared-grid">
                <label className="shared-field wide"><span>{t('住宿地点')}</span><input value={row.place} maxLength={300} onChange={(event) => updateRow('stays', row.key, { place: event.target.value })} /></label>
                <label className="shared-field"><span>{t('入住')}</span><input type="date" value={row.check_in} onChange={(event) => updateRow('stays', row.key, { check_in: event.target.value })} /></label>
                <label className="shared-field"><span>{t('退房')}</span><input type="date" value={row.check_out} onChange={(event) => updateRow('stays', row.key, { check_out: event.target.value })} /></label>
              </div>
              <button type="button" className="shared-remove" onClick={() => removeRow('stays', row.key)}><Trash2 size={14} />{t('删除这处住宿')}</button>
            </fieldset>
          ))}
          <button type="button" className="shared-add" onClick={() => update({ stays: [...form.stays, { key: newKey(), place: '', check_in: form.start_date, check_out: form.end_date }] })}><Plus size={15} />{t('添加住宿')}</button>
        </>}
      </section>

      </fieldset>

      {dirty && <PlanChangePreview before={base.plan} after={plan} />}

      <div className="shared-save-bar">
        {dirty && problems.length > 0 && (
          <div className="shared-problems" role="status">
            <strong>{t(proposalMode ? '这些事项会保留在建议中，应用前需要处理。' : '保存前还需要处理')}</strong>
            <ul>{problems.map((problem) => <li key={problem}>{t(problem)}</li>)}</ul>
          </div>
        )}
        {error && <p className="form-error" role="alert">{t(error)}</p>}
        {proposalMode && invalidNumbers && <p className="form-error" role="alert">{t('预算和人数需要填写有效数字。')}</p>}
        <div className="shared-save-actions">
          <span>{proposalMode ? t('先保存为仅自己可见的建议；确认公开与应用是后续独立操作。') : dirty ? t(`将保存为修订 ${base.revision + 1}`) : t('还没有修改')}</span>
          <button type="button" className="button-secondary" disabled={editingDisabled} onClick={onClose}>{t('取消编辑')}</button>
          <button type="submit" className="button-primary" disabled={editingDisabled || !dirty || blocked}><Save size={16} />{editingDisabled ? t('保存中…') : t(proposalMode ? '保存私有建议' : '保存修改')}</button>
        </div>
      </div>
    </form>
  )
}

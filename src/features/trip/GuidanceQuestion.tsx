import { useId, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react'
import { TravelThinking } from '../../components/TravelThinking'
import type { components } from '../../api/openapi'
import { translate as t } from '../../i18n'
import { calendarDays, dateKey, rangeDays, selectDate } from './guidance-dates'
import './GuidanceQuestion.css'

type Question = components['schemas']['PlanningQuestion']

export function GuidanceQuestion({ question, disabled, onSend }: {
  question: Question
  disabled: boolean
  onSend: (message: string) => Promise<boolean>
}) {
  const id = useId()
  const [selected, setSelected] = useState<string[]>([])
  const [custom, setCustom] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const sending = useRef(false)
  const locked = disabled || busy

  async function answer(value: string) {
    if (locked || sending.current) return
    sending.current = true
    setBusy(true)
    setFailed(false)
    try {
      const text = value === '__generate__'
        ? 'Please draft the full itinerary now. Label any provisional choices as assumptions.'
        : value === '__recommend__'
          ? `For “${question.title}”, please recommend an option and draft the full itinerary. Label provisional choices as assumptions.`
          : `For “${question.title}”, my choice is: ${value}`
      setFailed(!await onSend(text))
    } catch {
      setFailed(true)
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  const choices = question.options.filter((option) => option.value !== '__recommend__')
  return <section className="guidance-card" aria-labelledby={id} aria-busy={busy}>
    <span className="guidance-eyebrow">{t('一起把想法变成行程')}</span>
    <h3 id={id}>{question.title}</h3>
    <p className="guidance-hint">{t('按你的节奏来，随时可以改，也可以在聊天里直接告诉我。')}</p>
    <fieldset disabled={locked}>
      <legend className="sr-only">{question.title}</legend>
      {question.kind === 'date_range' && <DateRange onConfirm={(value) => void answer(value)} disabled={locked} />}
      <div className="guidance-options">
        {choices.map((option) => <button type="button" key={option.value}
          aria-pressed={question.kind === 'multiple' ? selected.includes(option.value) : undefined}
          onClick={() => question.kind === 'multiple'
            ? setSelected((current) => current.includes(option.value) ? current.filter((value) => value !== option.value) : [...current, option.value])
            : void answer(option.value)}>{option.label}</button>)}
      </div>
      {question.kind === 'multiple' && <button type="button" className="button-primary guidance-confirm" disabled={locked || selected.length === 0} onClick={() => void answer(selected.join('; '))}>{t('确认这些选择')}</button>}
      <form className="guidance-custom" onSubmit={(event) => { event.preventDefault(); if (custom.trim()) void answer(custom.trim()) }}>
        <label className="sr-only" htmlFor={`${id}-custom`}>{t('填写其他想法')}</label>
        <input id={`${id}-custom`} maxLength={500} value={custom} onChange={(event) => setCustom(event.target.value)} placeholder={t('其他想法，例如只确定月份…')} />
        <button type="submit" disabled={locked || !custom.trim()}>{t('确定')}</button>
      </form>
      <p className="guidance-hint">{t('信息还不够也没关系：可以先按已有信息生成计划，未确定的条件由 AI 暂定。')}</p>
      <button type="button" className="button-primary guidance-generate" onClick={() => void answer('__generate__')}>{t('先生成计划')}</button>
      <button type="button" className="guidance-recommend" onClick={() => void answer('__recommend__')}><Sparkles size={17} aria-hidden="true" />{t('还没想好，让 AI 推荐')}</button>
    </fieldset>
    {busy && <TravelThinking compact message={t('正在玩命思考中…')} />}
    {failed && <p role="alert">{t('这次未能完成，请查看聊天提示。你的选择还保留着。')}</p>}
  </section>
}

function DateRange({ onConfirm, disabled }: { onConfirm: (value: string) => void; disabled: boolean }) {
  const [today] = useState(() => dateKey(new Date()))
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [range, setRange] = useState<[string, string]>(['', ''])
  const [start, end] = range
  const monthKey = dateKey(month).slice(0, 7)
  const days = end ? rangeDays(start, end) : 0
  return <div className="guidance-calendar">
    <div className="guidance-month">
      <button type="button" aria-label={t('上个月')} disabled={disabled || monthKey <= today.slice(0, 7)} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft size={18} /></button>
      <strong aria-live="polite">{month.getFullYear()} / {month.getMonth() + 1}</strong>
      <button type="button" aria-label={t('下个月')} disabled={disabled} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight size={18} /></button>
    </div>
    <p className="guidance-hint">{t('先选出发日，再选结束日；同一天点两次可选一日游。')}</p>
    <div className="guidance-days">
      {['一', '二', '三', '四', '五', '六', '日'].map((day) => <span className="guidance-weekday" key={day}>{t(day)}</span>)}
      {calendarDays(month).map((day, index) => day === null ? <span key={`blank-${index}`} /> : <button
        key={day} type="button" disabled={disabled || day < today} aria-label={day}
        aria-pressed={day === start || day === end} aria-current={day === today ? 'date' : undefined}
        className={day === start || day === end ? 'is-endpoint' : start && end && day > start && day < end ? 'is-in-range' : ''}
        onClick={() => setRange(selectDate(start, end, day))}>{Number(day.slice(-2))}</button>)}
    </div>
    <p className="guidance-range" aria-live="polite">{start ? end ? `${start} — ${end} · ${days} ${t('天')} / ${days - 1} ${t('晚')}` : `${start} · ${t('再选一个结束日')}` : t('日期没定也没关系，可以选择下面的推荐。')}</p>
    <button type="button" className="button-primary" disabled={disabled || !end} onClick={() => onConfirm(`Departure: ${start}; return: ${end} (${days} days, ${days-1} nights).`)}>{t('确认日期')}</button>
  </div>
}

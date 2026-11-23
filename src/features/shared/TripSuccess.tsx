import { useEffect, useId, useRef } from 'react'
import { ArrowRight, CalendarDays, Compass, MapPin, UserRound, Users, X } from 'lucide-react'
import type { PlanDraft } from '../../domain'
import { getStoredLocale, translate as t } from '../../i18n'
import { formatDateRange } from '../../lib/format'
import './TripSuccess.css'

export interface TripSuccessProps {
  type: 'published' | 'joined'
  draft?: PlanDraft | null
  title?: string
  /** Only provide a known current membership count; planned participants are different. */
  memberCount?: number | null
  onContinue: () => void
  onClose: () => void
}

export function TripSuccess({ type, draft, title, memberCount, onContinue, onClose }: TripSuccessProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const continueRef = useRef<HTMLButtonElement>(null)
  const headingId = useId()
  const descriptionId = useId()
  const published = type === 'published'
  const planTitle = title || draft?.title || t('这次相聚')
  const countKnown = typeof memberCount === 'number' && Number.isSafeInteger(memberCount) && memberCount > 0
  const destinations = draft?.destinations.join(getStoredLocale() === 'en' ? ', ' : '、')

  useEffect(() => {
    const dialog = dialogRef.current
    const trigger = document.activeElement
    if (dialog && !dialog.open) dialog.showModal()
    continueRef.current?.focus({ preventScroll: true })
    return () => {
      queueMicrotask(() => {
        if (!dialog?.isConnected && trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
      })
    }
  }, [])

  return <dialog
    ref={dialogRef}
    className={`trip-success trip-success-${type}`}
    aria-labelledby={headingId}
    aria-describedby={descriptionId}
    onCancel={(event) => { event.preventDefault(); onClose() }}
  >
    <div className="trip-success-heading">
      <span className="eyebrow">{t('一起出发')}</span>
      <button type="button" className="icon-button subtle" aria-label={t('关闭')} onClick={onClose}><X size={19} aria-hidden="true" /></button>
    </div>
    {published ? <div className="trip-success-board">
      <article className="trip-success-poster" aria-label={t('已发布的行程')}>
        <span className="trip-success-pin" aria-hidden="true" />
        <span className="trip-success-poster-label"><Compass size={17} aria-hidden="true" />{t('初步方案')}</span>
        <h3>{planTitle}</h3>
        {draft?.start_date && <p><CalendarDays size={15} aria-hidden="true" />{formatDateRange(draft.start_date, draft.end_date)}</p>}
        {destinations && <p><MapPin size={15} aria-hidden="true" />{destinations}</p>}
      </article>
    </div> : <>
      <div className="trip-success-connection" aria-hidden="true">
        <span className="trip-success-orbit" />
        <span className="trip-success-connector" />
        <span className="trip-success-seat trip-success-seat-group"><Compass size={31} /></span>
        <span className="trip-success-seat trip-success-seat-you"><UserRound size={27} /></span>
        <span className="trip-success-spark trip-success-spark-one" />
        <span className="trip-success-spark trip-success-spark-two" />
      </div>
      <p className="trip-success-plan-name">{planTitle}</p>
    </>}
    <h2 id={headingId}>{t(published ? '初步方案已发布' : '已加入这次相聚')}</h2>
    <p id={descriptionId} className="trip-success-copy">{t(published ? '把邀请分享给朋友，一起把行程变得更好。' : '现在可以和大家一起查看、讨论和完善行程。')}</p>
    {countKnown && <p className="trip-success-member-count"><Users size={16} aria-hidden="true" />{t('当前同行人数')}<strong>{memberCount}</strong></p>}
    <div className="trip-success-actions">
      <button ref={continueRef} type="button" className="button-primary" onClick={onContinue}>{t('查看行程')}<ArrowRight size={16} aria-hidden="true" /></button>
      <button type="button" className="button-secondary" onClick={onClose}>{t('继续浏览')}</button>
    </div>
  </dialog>
}

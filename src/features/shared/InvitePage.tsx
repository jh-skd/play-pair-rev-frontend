import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Compass, TriangleAlert, UserPlus } from 'lucide-react'
import type { InvitationPreview, Trip } from '../../domain'
import { getStoredLocale, translate as t } from '../../i18n'
import { ApiError, api } from '../../lib/api'
import { formatDateRange } from '../../lib/format'
import { PlanDetail } from '../trip/PlanDetail'
import './InvitePage.css'

type PreviewState = { status: 'loading' } | { status: 'ready'; preview: InvitationPreview } | { status: 'error'; message: string }

const INVALID = '这条行程邀请无效、已过期或已被撤销。请向发起人要一条新的。'

export function InvitePage({
  invitationToken,
  signedIn,
  knownTrip,
  onSignIn,
  onAccept,
  onOpen,
}: {
  invitationToken: string
  signedIn: boolean
  /** The trip from the user's own list, when they already own or joined it. */
  knownTrip: (tripId: string) => (Trip & { owned: boolean }) | null
  onSignIn: () => void
  /** Resolves to an error message, or an empty string once the user has joined. */
  onAccept: (preview: InvitationPreview) => Promise<string>
  onOpen: (tripId: string) => void
}) {
  const [state, setState] = useState<PreviewState>({ status: 'loading' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const accepting = useRef(false)
  const previewRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    api.previewInvitation(invitationToken)
      .then((preview) => { if (active) setState({ status: 'ready', preview }) })
      .catch((cause: unknown) => {
        if (!active) return
        const message = cause instanceof ApiError && cause.status === 404
          ? INVALID
          : cause instanceof ApiError && (cause.code === 'network_error' || cause.code === 'request_timeout') ? '服务暂时无法连接，请稍后重试。' : cause instanceof Error ? cause.message : '操作未完成，请稍后再试。'
        setState({ status: 'error', message })
      })
    return () => { active = false }
  }, [invitationToken])

  async function accept(preview: InvitationPreview) {
    if (accepting.current) return
    accepting.current = true
    setBusy(true)
    setError('')
    try {
      setError(await onAccept(preview))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作未完成，请稍后再试。')
    } finally {
      accepting.current = false
      setBusy(false)
    }
  }

  if (state.status === 'loading') return <div className="route-loading"><span className="loader" /><span>{t('正在打开行程邀请…')}</span></div>
  if (state.status === 'error') {
    return (
      <section className="invite-page">
        <div className="invite-card invite-card-error" role="alert">
          <TriangleAlert size={22} />
          <h1>{t('无法打开这条行程邀请')}</h1>
          <p>{t(state.message)}</p>
          <Link className="text-action" to="/">{signedIn ? t('返回我的出行') : t('前往登录')} <ArrowRight size={15} /></Link>
        </div>
      </section>
    )
  }

  const { preview } = state
  const plan = preview.version.plan
  const existing = signedIn ? knownTrip(preview.trip_id) : null
  return (
    <section className="invite-page">
      <div className="invite-card">
        <span className="invite-icon" aria-hidden="true"><Compass size={22} /></span>
        <span className="eyebrow">{t('行程邀请')}</span>
        <h1>{plan.title || preview.idea}</h1>
        <p className="invite-summary">{[plan.destinations.join(getStoredLocale() === 'en' ? ', ' : '、'), formatDateRange(plan.start_date, plan.end_date), `${t('计划人数')} ${t(`${plan.participants} 人`)}`].filter(Boolean).join(' · ')}</p>
        <p className="invite-copy">{t('下面是发布时的初步方案。加入后，可以与大家继续完善当前计划。')}</p>
        {!existing && <p className="invite-preview-note">{t('先看看安排。只有你确认后，才会加入这次出行。')}</p>}
        {error && <p className="form-error" role="alert">{t(error)}</p>}
        <div className="invite-actions">
          {!existing && <button type="button" className="button-secondary invite-preview-link" onClick={() => { previewRef.current?.scrollIntoView({ block: 'start' }); previewRef.current?.focus({ preventScroll: true }) }}>{t('先看行程安排')}</button>}
          {existing ? (
            <>
              <span className="invite-state">{existing.owned ? t('这是你发起的出行。') : t('你已经加入了这次出行。')}</span>
              <button type="button" className="button-primary" onClick={() => onOpen(preview.trip_id)}>{t('打开出行')} <ArrowRight size={16} /></button>
            </>
          ) : signedIn ? (
            <button type="button" className="button-primary" disabled={busy} onClick={() => void accept(preview)}><UserPlus size={16} />{busy ? t('正在加入…') : t('同意并加入')}</button>
          ) : (
            <>
              <span className="invite-state">{t('登录后才能加入。')}</span>
              <button type="button" className="button-primary" onClick={onSignIn}>{t('登录后加入')} <ArrowRight size={16} /></button>
            </>
          )}
        </div>
      </div>
      <div ref={previewRef} id="invite-plan-preview" tabIndex={-1} className="plan-page invite-plan">
        <div className="plan-page-head"><div><span className="eyebrow">{t('V1 · 已发布')}</span><h2>{t('计划预览')}</h2><p>{t('预览只读。加入前不会看到发起人的私人讨论。')}</p></div></div>
        <PlanDetail draft={plan} problems={[]} confirmed={new Set(preview.version.confirmed_assumptions)} readOnly busy={false} canPublish={false} onConfirm={() => undefined} onPublish={() => undefined} tripId={preview.trip_id} />
      </div>
    </section>
  )
}

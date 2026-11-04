import { useEffect, useId, useRef, useState } from 'react'
import { Copy, Link2, X } from 'lucide-react'
import type { CreatedInvitation } from '../../domain'
import { getStoredLocale, translate as t } from '../../i18n'
import { platform } from '../../platform/runtime'
import { inviteShareText, isLocalInviteHost } from './invite-link'
import './InviteDialog.css'

export type InviteRecord = CreatedInvitation & { revoked: boolean }

function formatExpiry(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
}

export function InviteDialog({
  invitations,
  published,
  onOpenPlan,
  onCreate,
  onRevoke,
  onClose,
  onToast,
}: {
  /** Invitations created in this app session, newest first. Tokens are never persisted. */
  invitations: InviteRecord[]
  published: boolean
  onOpenPlan: () => void
  onCreate: () => Promise<string>
  onRevoke: (invitation: InviteRecord) => Promise<string>
  onClose: () => void
  onToast: (message: string) => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const actionLock = useRef(false)
  const localLink = !platform.isDesktop && isLocalInviteHost(location.hostname)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  async function run(action: () => Promise<string>) {
    if (actionLock.current) return
    actionLock.current = true
    setBusy(true)
    setError('')
    try {
      setError(await action())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('操作未完成，请稍后再试。'))
    } finally {
      actionLock.current = false
      setBusy(false)
    }
  }

  async function copy(text: string, input: HTMLInputElement | null, successMessage: string) {
    try {
      await navigator.clipboard.writeText(text)
      setError('')
      onToast(t(successMessage))
    } catch {
      input?.focus()
      input?.select()
      setError(t('无法自动复制，请手动选中后复制。'))
    }
  }

  return (
    <dialog ref={dialogRef} className="invite-dialog" aria-labelledby="invite-title" aria-busy={busy} onClose={onClose} onCancel={(event) => { if (busy) event.preventDefault() }}>
      <div className="dialog-heading">
        <div>
          <span className="eyebrow">{t('邀请与共同编辑')}</span>
          <h2 id="invite-title">{t('邀请朋友加入')}</h2>
        </div>
        <button type="button" className="icon-button subtle" aria-label={t('关闭')} disabled={busy} onClick={() => dialogRef.current?.close()}><X size={19} /></button>
      </div>
      <p className="dialog-copy">{t('朋友打开行程邀请后可以先预览 V1，登录并同意后加入。加入的人都能查看和编辑当前计划。')}</p>
      {!published && <div className="invite-publish-note" role="status">
        <strong>{t('先发布 V1，再邀请朋友')}</strong>
        <p>{t('请先检查计划、处理待确认事项并发布 V1，之后即可生成邀请。')}</p>
        <button type="button" className="button-secondary" onClick={onOpenPlan}>{t('查看计划并发布 V1')}</button>
      </div>}
      <ul className="invite-facts">
        <li>{t('每条行程邀请 7 天内有效，可以多人使用。')}</li>
        <li>{t('朋友也可以在 Play Pair 首页的“通过行程邀请加入”里粘贴邀请码，预览后确认加入。')}</li>
        <li>{t('邀请码和链接只在本次打开期间显示；之后需要重新生成。')}</li>
        <li>{t('撤销后链接失效，已加入的成员不受影响。')}</li>
      </ul>
      {localLink && <p className="invite-local-note">{t('本地链接只能在这台电脑打开。其他设备请在同一 Play Pair 服务的首页粘贴邀请码。')}</p>}
      <button type="button" className="button-primary invite-create" disabled={!published || busy} onClick={() => { if (published) void run(onCreate) }}><Link2 size={16} aria-hidden="true" />{busy ? t('请稍等…') : t('生成行程邀请')}</button>
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      {invitations.length > 0 && (
        <ul className="invite-list" aria-label={t('本次生成的行程邀请')}>
          {invitations.map((invitation) => (
            <InviteRow key={invitation.id} invitation={invitation} busy={busy} codeFirst={localLink || platform.isDesktop} onCopy={copy} onRevoke={() => void run(() => onRevoke(invitation))} />
          ))}
        </ul>
      )}
    </dialog>
  )
}

type CopyInvite = (text: string, input: HTMLInputElement | null, successMessage: string) => Promise<void>

function InviteRow({ invitation, busy, codeFirst, onCopy, onRevoke }: {
  invitation: InviteRecord
  busy: boolean
  codeFirst: boolean
  onCopy: CopyInvite
  onRevoke: () => void
}) {
  const code = <InviteField label={t('邀请码')} value={invitation.token} copyLabel={t('复制邀请码')} successMessage="邀请码已复制。" revoked={invitation.revoked} onCopy={onCopy} />
  const link = !platform.isDesktop && <InviteField label={t('邀请链接')} value={inviteShareText(invitation.token)} copyLabel={t('复制链接')} successMessage="邀请链接已复制。" revoked={invitation.revoked} onCopy={onCopy} />
  return (
    <li className={`invite-row ${invitation.revoked ? 'revoked' : ''}`}>
      {codeFirst ? <>{code}{link}</> : <>{link}{code}</>}
      <div className="invite-row-meta">
        <span>{invitation.revoked ? t('已撤销') : t(`有效期至 ${formatExpiry(invitation.expires_at)}`)}</span>
        {!invitation.revoked && <button type="button" className="quiet-link" disabled={busy} onClick={onRevoke}>{t('撤销这条行程邀请')}</button>}
      </div>
    </li>
  )
}

function InviteField({ label, value, copyLabel, successMessage, revoked, onCopy }: {
  label: string
  value: string
  copyLabel: string
  successMessage: string
  revoked: boolean
  onCopy: CopyInvite
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const id = useId()
  return <div className="invite-share-field">
    <label htmlFor={id}>{label}</label>
    <div className="invite-link-field">
      <input id={id} ref={inputRef} readOnly value={value} onFocus={(event) => event.currentTarget.select()} disabled={revoked} />
      {!revoked && <button type="button" className="button-secondary" onClick={() => void onCopy(value, inputRef.current, successMessage)}><Copy size={15} aria-hidden="true" />{copyLabel}</button>}
    </div>
  </div>
}

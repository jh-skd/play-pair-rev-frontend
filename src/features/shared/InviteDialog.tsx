import { useEffect, useRef, useState } from 'react'
import { Copy, Link2, X } from 'lucide-react'
import type { CreatedInvitation } from '../../domain'
import { getStoredLocale, translate as t } from '../../i18n'
import { platform } from '../../platform/runtime'
import { inviteShareText } from './invite-link'

export type InviteRecord = CreatedInvitation & { revoked: boolean }

function formatExpiry(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
}

export function InviteDialog({
  invitations,
  onCreate,
  onRevoke,
  onClose,
  onToast,
}: {
  /** Invitations created in this app session, newest first. Tokens are never persisted. */
  invitations: InviteRecord[]
  onCreate: () => Promise<string>
  onRevoke: (invitation: InviteRecord) => Promise<string>
  onClose: () => void
  onToast: (message: string) => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  async function run(action: () => Promise<string>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      setError(await action())
    } finally {
      setBusy(false)
    }
  }

  async function copy(invitation: InviteRecord, input: HTMLInputElement | null) {
    try {
      await navigator.clipboard.writeText(inviteShareText(invitation.token))
      onToast(platform.isDesktop ? t('行程邀请已复制。') : t('邀请链接已复制。'))
    } catch {
      input?.select()
      setError(t('无法自动复制，请手动选中后复制。'))
    }
  }

  return (
    <dialog ref={dialogRef} className="invite-dialog" aria-labelledby="invite-title" aria-busy={busy} onClose={onClose} onCancel={(event) => { if (busy) event.preventDefault() }}>
      <div className="dialog-heading">
        <div>
          <span className="eyebrow">M2 · {t('邀请与共同编辑')}</span>
          <h2 id="invite-title">{t('邀请朋友加入')}</h2>
        </div>
        <button type="button" className="icon-button subtle" aria-label={t('关闭')} disabled={busy} onClick={() => dialogRef.current?.close()}><X size={19} /></button>
      </div>
      <p className="dialog-copy">{t('朋友打开行程邀请后可以先预览 V1，登录并同意后加入。加入的人都能查看和编辑当前计划。')}</p>
      <ul className="invite-facts">
        <li>{t('每条行程邀请 7 天内有效，可以多人使用。')}</li>
        <li>{platform.isDesktop ? t('对方可以在 Play Pair 首页的“通过行程邀请加入”里粘贴它。') : t('链接只在本次打开期间显示；之后需要重新生成。')}</li>
        <li>{t('撤销后链接失效，已加入的成员不受影响。')}</li>
      </ul>
      <button type="button" className="button-primary invite-create" disabled={busy} onClick={() => void run(onCreate)}><Link2 size={16} />{busy ? t('请稍等…') : t('生成行程邀请')}</button>
      {error && <p className="form-error" role="alert">{t(error)}</p>}
      {invitations.length > 0 && (
        <ul className="invite-list" aria-label={t('本次生成的行程邀请')}>
          {invitations.map((invitation) => (
            <InviteRow key={invitation.id} invitation={invitation} busy={busy} onCopy={copy} onRevoke={() => void run(() => onRevoke(invitation))} />
          ))}
        </ul>
      )}
    </dialog>
  )
}

function InviteRow({ invitation, busy, onCopy, onRevoke }: {
  invitation: InviteRecord
  busy: boolean
  onCopy: (invitation: InviteRecord, input: HTMLInputElement | null) => Promise<void>
  onRevoke: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const label = platform.isDesktop ? t('行程邀请') : t('邀请链接')
  return (
    <li className={`invite-row ${invitation.revoked ? 'revoked' : ''}`}>
      <div className="invite-link-field">
        <input ref={inputRef} readOnly aria-label={label} value={inviteShareText(invitation.token)} onFocus={(event) => event.currentTarget.select()} disabled={invitation.revoked} />
        {!invitation.revoked && <button type="button" className="button-secondary" onClick={() => void onCopy(invitation, inputRef.current)}><Copy size={15} />{t('复制')}</button>}
      </div>
      <div className="invite-row-meta">
        <span>{invitation.revoked ? t('已撤销') : t(`有效期至 ${formatExpiry(invitation.expires_at)}`)}</span>
        {!invitation.revoked && <button type="button" className="quiet-link" disabled={busy} onClick={onRevoke}>{t('撤销这条行程邀请')}</button>}
      </div>
    </li>
  )
}

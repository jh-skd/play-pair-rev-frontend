import { translate as t } from '../../i18n'
import type { RecoverableMessage } from './use-message-composer'
import './MessageRecovery.css'

export function MessageRecovery({ messages, occupied, unexpectedFailure, onRecover }: {
  messages: RecoverableMessage[]
  occupied: boolean
  unexpectedFailure: boolean
  onRecover: (id: number) => void
}) {
  return <>
    {unexpectedFailure && <p className="form-error" role="alert">{t('操作未完成，请稍后再试。')}</p>}
    {messages.length > 0 && <details className="message-recovery" open>
      <summary>{t('待恢复的消息')} ({messages.length})</summary>
      <p>{t('这些消息的发送尚未确认，请先核对最新讨论记录。')}</p>
      {occupied && <p>{t('先处理输入框中的新草稿，再恢复这条消息。')}</p>}
      <ul>{messages.map((item) => <li key={item.id}><p>{item.content}</p><button type="button" className="button-secondary" disabled={occupied} onClick={() => onRecover(item.id)}>{t('恢复到输入框')}</button></li>)}</ul>
    </details>}
  </>
}

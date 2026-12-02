import { useCallback, useId, useMemo, useState, useSyncExternalStore } from 'react'
import { BookOpen, Lightbulb } from 'lucide-react'
import { translate as t } from '../../i18n'
import { markSuggestionsRead, parseSuggestionReads, readSuggestionSnapshot, subscribeSuggestionReads, suggestionVersion, type Suggestion } from './suggestion-receipts'

export function TripSuggestions({ items, readKey, recordedConfirmations }: {
  items: Suggestion[]
  readKey: string | null
  /** Only for proposal/history previews; these are recorded decisions, not personal read receipts. */
  recordedConfirmations?: readonly string[]
}) {
  const heading = useId()
  const [saveFailed, setSaveFailed] = useState(false)
  const subscribe = useCallback((notify: () => void) => subscribeSuggestionReads(readKey, notify), [readKey])
  const snapshot = useSyncExternalStore(subscribe, () => readSuggestionSnapshot(readKey), () => null)
  const read = useMemo(() => parseSuggestionReads(snapshot), [snapshot])
  const versions = useMemo(() => items.map(suggestionVersion), [items])
  const unread = versions.filter((version) => !read.has(version)).length

  function markAll() {
    if (readKey && unread) setSaveFailed(!markSuggestionsRead(readKey, versions))
  }

  return <section className="trip-suggestions" aria-labelledby={heading}>
    <header className="trip-suggestions-head">
      <div className="trip-suggestions-title"><Lightbulb size={18} aria-hidden="true" /><h3 id={heading}>{t('行程建议')}</h3></div>
      {readKey && <span className="trip-suggestions-count" role="status">{t(`${unread} 条未读`)}</span>}
    </header>
    <p className="trip-suggestions-help">{recordedConfirmations ? t('假设确认状态按此版本记录显示。') : readKey ? t('已读只表示你看过，不代表同意，也不影响发布。') : t('这些建议仅供参考。')}</p>
    <ul className="trip-suggestions-list">{items.map((item, index) => {
      const isUnread = Boolean(readKey) && !read.has(versions[index])
      return <li key={item.id} className={isUnread ? 'is-unread' : undefined}>
        <span>{item.text}</span>
        {readKey ? <small>{isUnread ? t('未读') : t('已读')}</small> : recordedConfirmations && <small>{recordedConfirmations.includes(item.id) ? t('已确认') : t('未确认')}</small>}
      </li>
    })}</ul>
    {readKey && <div className="trip-suggestions-actions">
      <button className="button-secondary" type="button" aria-disabled={unread === 0} onClick={markAll}><BookOpen size={16} aria-hidden="true" />{unread ? t('一键已读') : t('全部已读')}</button>
      {saveFailed && unread > 0 && <span role="alert">{t('未能保存已读状态，请重试。')}</span>}
    </div>}
  </section>
}

import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, CalendarDays, Map, Sparkles, Wallet } from 'lucide-react'
import type { PlanDraft, PlanningState } from '../../domain'
import { getStoredLocale, translate as t } from '../../i18n'
import { formatClock, formatDateRange, formatMoney } from '../../lib/format'

export function PlanConversation({ planning, draft, pending, loading, selfInitial, onOpenPlan, onOpenMap }: {
  planning: PlanningState
  draft: PlanDraft | null
  pending: string | null
  loading: boolean
  selfInitial: string
  onOpenPlan: () => void
  onOpenMap: () => void
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const [initialCount] = useState(planning.messages.length)

  useLayoutEffect(() => {
    const node = scrollRef.current
    if (node && follow.current) node.scrollTop = node.scrollHeight
  }, [planning.messages, draft, pending, loading])

  return <div className="conversation plan-conversation" aria-live="polite" aria-relevant="additions" ref={scrollRef} onScroll={() => {
    const node = scrollRef.current
    if (node) follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 96
  }}>
    {planning.messages.length === 0 ? !planning.published && <div className="conversation-start"><span className="assistant-avatar"><Sparkles size={17} /></span><div><strong>{t('计划从点子开始')}</strong><p>{t('告诉我时间、同行的人、预算或担心的事。还没确定的部分，也可以先留空。')}</p></div></div> : planning.messages.map((item, index) => <article className={`message ${item.role}${index >= initialCount ? ' message-arrived' : ''}`} key={`${item.role}-${index}`}>
      {item.role === 'assistant' ? <span className="assistant-avatar" aria-hidden="true"><Sparkles size={17} /></span> : <span className="self-avatar" aria-hidden="true">{selfInitial}</span>}
      <div className="message-body"><span className="sr-only">{item.role === 'assistant' ? 'Play Pair' : t('你')}</span><p>{item.content}</p></div>
    </article>)}
    {pending !== null && <article className="message user pending" aria-label={t('待确认的消息')}><span className="self-avatar" aria-hidden="true">{selfInitial}</span><div className="message-body"><span className="sr-only">{t('你')}</span><p>{pending}</p><small role="status">{t('发送中…')}</small></div></article>}
    {loading && <div className="thinking-row" role="status"><span className="typing-dots" aria-hidden="true"><i /><i /><i /></span><span>{t('AI 正在整理你的想法…')}</span></div>}
    {draft && <section className="conversation-plan" aria-label={t('行程摘要')}>
      <div className="conversation-plan-heading"><span><Sparkles size={14} aria-hidden="true" />{planning.published ? t('大家的行程') : t('AI 整理的初步方案')}</span><small>{planning.published ? t('已发布') : t('可继续完善')}</small></div>
      <h2>{draft.title || t('行程计划')}</h2>
      <div className="conversation-plan-meta"><span><CalendarDays size={14} aria-hidden="true" />{formatDateRange(draft.start_date, draft.end_date)}</span><span><Wallet size={14} aria-hidden="true" />{formatMoney(draft.budget?.total_minor, draft.budget?.currency)}</span>{typeof draft.participants === 'number' && <span>{getStoredLocale() === 'en' ? `${draft.participants} people planned` : `计划 ${draft.participants} 人`}</span>}</div>
      {(draft.activities?.length ?? 0) > 0 && <ol className="conversation-plan-stops">{draft.activities.slice(0, 2).map((activity, index) => <li key={index}><time>{formatClock(activity.start, draft.timezone)}</time><span>{activity.location}</span></li>)}</ol>}
      {(draft.activities?.length ?? 0) > 2 && <small className="conversation-plan-more">{getStoredLocale() === 'en' ? `${draft.activities.length} activities in the full plan` : `完整方案共 ${draft.activities.length} 项安排`}</small>}
      <div className="conversation-plan-actions"><button type="button" onClick={onOpenPlan}>{t(planning.published ? '查看当前计划' : '核对完整方案')}<ArrowRight size={15} aria-hidden="true" /></button><button type="button" onClick={onOpenMap}><Map size={15} aria-hidden="true" />{t('在地图上看看')}</button></div>
    </section>}
  </div>
}

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { CheckCircle2, History, MessageCircle, PenLine, RefreshCw, Send, Sparkles, TriangleAlert } from 'lucide-react'
import type { components } from '../../api/openapi'
import type { PlanDraft, SharedPlan } from '../../domain'
import { translate as t } from '../../i18n'
import { api, ApiError } from '../../lib/api'
import { SkeletonRows } from '../../components/Skeleton'
import { TravelThinking } from '../../components/TravelThinking'
import { formatDate } from '../../lib/format'
import { useProofAction } from '../../lib/use-proof-action'
import { PlanDetail } from '../trip/PlanDetail'
import { SharedPlanEditor } from '../shared/SharedPlanEditor'
import { summarizePlanChanges } from './plan-changes'
import {
  adjustInstruction, continuationInstruction, instructionTarget, isDecisionFollowUp, matchActivities,
  mentionsTarget, replacementInstruction, type PendingIntent,
} from './plan-intent'
import { PlanChangeList, PlanChangePreview } from '../shared/PlanChangePreview'
import { MessageRecovery } from '../chat/MessageRecovery'
import { useMessageComposer } from '../chat/use-message-composer'
import './NegotiationWorkspace.css'

type Schema = components['schemas']
type Snapshot = Schema['NegotiationSnapshot']
type Message = Schema['DiscussionMessage']
type Candidate = Schema['PlaceCandidate']
type PositionSummary = Schema['TargetPositionSummary']
type Proposal = Schema['PlanProposal']
type Tab = 'assistant' | 'discussion' | 'decisions' | 'history'
type Run = <T>(name: string, action: () => Promise<T>, done?: (value: T) => void, backgroundRefresh?: boolean) => Promise<boolean>
type ApplyTarget = { id: string; source: 'assistant' | 'decisions' }
type ChatItem = {
  id: number
  role: 'user' | 'assistant'
  text?: string
  proposal?: Proposal
  tone?: 'question' | 'error'
  /** The member's own wording, shown when a failed request is retried. */
  retry?: string
  /** The fully resolved instruction, so a retry keeps the matched activity. */
  instruction?: string
}

type Props = {
  token: string
  tripId: string
  userId: string
  ownerId: string
  sharedRevision: number
  onSharedPlanChanged: (shared: SharedPlan) => void
  onUnauthorized: () => void
  onToast: (message: string) => void
  initialTab?: Tab
  initialInstruction?: string
  initialInstructionVersion?: number
}

const aiTasks: Array<[Schema['DiscussionAITask'], string]> = [
  ['summary', '总结讨论'], ['answer', '回答问题'], ['recommend', '推荐安排'], ['extract_places', '提取候选地点'],
]

function failure(error: unknown) {
  return error instanceof Error ? error.message : t('操作未完成，请稍后再试。')
}

/** Distinguishes a model that changed nothing from a stale revision or a borrowed draft. */
function mutationFailure(name: string, error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === 'conflict') {
      if (name === 'plan-ai') return t('AI 这次没有产生实际改动，预览仍会与当前计划相同。你的输入已保留，可以重试或改成手动修改。')
      if (name === 'confirm-proposal') return t('这份建议已无法按现状发布：它可能与当前计划相同，或状态已被其他成员改变。请刷新后检查。')
      if (name === 'apply-proposal') return t('正式行程或成员需求已变化，这份建议没有应用。建议已保留，请刷新核对后重试。')
    }
    if (name === 'apply-proposal' && error.code === 'invalid_input') return t('这份建议未通过服务端校验，无法应用。建议已保留，请调整后重试。')
    if (name === 'confirm-proposal' && error.status === 403) return t('只有建议作者可以发布这份建议。')
    if (name === 'apply-proposal' && error.status === 403) return t('只有建议作者可以应用这份建议。')
  }
  return failure(error)
}

function chronological(previous: Message[], incoming: Message[]) {
  const unique = new Map(previous.map((message) => [message.id, message]))
  for (const message of incoming) unique.set(message.id, message)
  return [...unique.values()].sort((left, right) => left.sequence - right.sequence)
}

function PlanPreview({ plan, confirmed, token, tripId }: { plan: PlanDraft; confirmed: string[]; token: string; tripId: string }) {
  return <PlanDetail draft={plan} preview problems={[]} confirmed={new Set(confirmed)} readOnly busy={false} canPublish={false} onConfirm={() => undefined} onPublish={() => undefined} token={token} tripId={tripId} />
}

function SuggestionCard({
  proposal, base, currentRevision, userId, token, tripId, disabled, busy, applying, error,
  onContinue, onConfirm, onApply, onApplyOpen, onApplyCancel, onWithdraw,
}: {
  proposal: Proposal
  base: PlanDraft
  currentRevision: number
  userId: string
  token: string
  tripId: string
  disabled: boolean
  busy: string
  applying: boolean
  error: string
  onContinue: () => void
  onConfirm: () => void
  onApply: () => void
  onApplyOpen: () => void
  onApplyCancel: () => void
  onWithdraw: () => void
}) {
  const summary = useMemo(() => summarizePlanChanges(base, proposal.plan), [base, proposal.plan])
  const own = proposal.author_id === userId
  const privateDraft = proposal.status === 'awaiting_confirmation'
  const status = proposal.status === 'awaiting_confirmation' ? t('私有 · 等待你确认')
    : proposal.status === 'pending' ? t('已公开 · 待处理')
      : proposal.status === 'applied' ? t('已应用') : t('已撤回')
  return <article className="negotiation-suggestion" aria-label={t('改动预览')}>
    <header className="negotiation-suggestion-head">
      <strong>{t('改动预览')}</strong>
      <span className="negotiation-suggestion-status">{status}{proposal.source === 'ai' ? ` · ${t('AI 建议')}` : ''}</span>
    </header>
    {summary.hasChanges
      ? <ul className="negotiation-change-list">{summary.changes.map((change) => <li key={change}>{change}</li>)}</ul>
      : <p className="negotiation-muted">{t('这份建议与当前计划相同，没有可发布的改动。')}</p>}
    {summary.related && <p className="negotiation-muted">{t('同一天的关联安排已一并顺延，保持顺序和交通衔接。')}</p>}
    <details className="negotiation-suggestion-detail"><summary>{t('检查完整建议')}</summary>
      {proposal.problems.length > 0 && <div><p className="negotiation-muted">{t('以下是上次校验记录，应用时会按当前需求重新检查。')}</p><ul className="negotiation-problems">{proposal.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul></div>}
      <PlanPreview plan={proposal.plan} confirmed={proposal.confirmed_assumptions} token={token} tripId={tripId} />
    </details>
    <div className="negotiation-actions">
      {privateDraft && own && <>
        <button type="button" className="button-secondary" disabled={disabled} onClick={onContinue}>{t('继续调整')}</button>
        <button type="button" className="button-primary" disabled={disabled || !summary.hasChanges} onClick={onConfirm}>{t('确认发布建议')}</button>
        <button type="button" className="quiet-link" disabled={disabled} onClick={onWithdraw}>{t('撤回建议')}</button>
      </>}
      {proposal.status === 'pending' && own && <>
        <button type="button" className="button-primary" disabled={disabled} onClick={onApplyOpen}>{t('应用建议')}</button>
        <button type="button" className="button-secondary" disabled={disabled} onClick={onWithdraw}>{t('撤回建议')}</button>
      </>}
    </div>
    {applying && <Confirmation label={t('应用建议')} disabled={disabled} error={error} onCancel={onApplyCancel}>
      <h4>{t('将此建议应用到当前计划？')}</h4>
      <p>{t('当前修订')} {currentRevision} · {t('服务会重新核对当前约束，成功后生成新版本。')}</p>
      <div className="negotiation-actions">
        <button type="button" className="button-secondary" disabled={disabled} onClick={onApplyCancel}>{t('取消')}</button>
        <button type="button" className="button-primary" disabled={disabled} onClick={onApply}>{busy === 'apply-proposal' ? t('应用中…') : t('确认应用')}</button>
      </div>
    </Confirmation>}
  </article>
}

function Confirmation({ label, disabled, onCancel, error, children }: { label: string; disabled: boolean; onCancel: () => void; error?: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const callback = useRef(onCancel)
  useLayoutEffect(() => { callback.current = onCancel }, [onCancel])
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const element = dialog.current
    if (!element) return
    element.showModal()
    element.querySelector<HTMLButtonElement>('button')?.focus()
    return () => {
      element.close()
      if (previous?.isConnected) previous.focus()
    }
  }, [])
  return <dialog ref={dialog} className="negotiation-confirm" role="alertdialog" aria-label={label} onCancel={(event) => { event.preventDefault(); if (!disabled) callback.current() }}>{children}{error && <p className="form-error" role="alert">{error}</p>}</dialog>
}

/** A new session boundary prevents private proposals and drafts crossing accounts or trips. */
export function NegotiationWorkspace(props: Props) {
  return <NegotiationSession key={`${props.token}:${props.tripId}:${props.userId}`} {...props} />
}

function NegotiationSession({ token, tripId, userId, ownerId, sharedRevision, onSharedPlanChanged, onUnauthorized, onToast, initialTab, initialInstruction, initialInstructionVersion }: Props) {
  const [tab, setTab] = useState<Tab>(initialTab ?? 'assistant')
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [pollError, setPollError] = useState('')
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [denied, setDenied] = useState(false)
  const { message, setMessage, context: reference, setContext: setReference, pending, recoveries, unexpectedFailure, submit, recover } = useMessageComposer()
  const [aiTask, setAITask] = useState<Schema['DiscussionAITask']>('summary')
  const [aiPrompt, setAIPrompt] = useState('')
  const [hasOlder, setHasOlder] = useState(false)
  const [assistantInput, setAssistantInput] = useState('')
  const [chat, setChat] = useState<ChatItem[]>([])
  const [draftOverride, setDraftOverride] = useState<Proposal | null>(null)
  const [baseProposal, setBaseProposal] = useState<Proposal | null>(null)
  const [pendingIntent, setPendingIntent] = useState<PendingIntent | null>(null)
  const chatSequence = useRef(1)
  const assistantField = useRef<HTMLTextAreaElement>(null)
  const [manualBase, setManualBase] = useState<SharedPlan | null>(null)
  const [applying, setApplying] = useState<ApplyTarget | null>(null)
  const live = useRef(true)
  const actionLock = useRef(false)
  const actionController = useRef<AbortController | null>(null)
  const lastFailure = useRef<unknown>(null)
  const snapshotRef = useRef<Snapshot | null>(null)
  const revisionRef = useRef(sharedRevision)
  const refresh = useRef<(force?: boolean) => Promise<void>>(async () => undefined)
  const callbacks = useRef({ onSharedPlanChanged, onUnauthorized, onToast })
  const proof = useProofAction(tripId)
  const tabsId = useId()

  useLayoutEffect(() => { callbacks.current = { onSharedPlanChanged, onUnauthorized, onToast } }, [onSharedPlanChanged, onUnauthorized, onToast])
  useEffect(() => {
    if (!initialInstruction) return
    // The composer mounts after the first snapshot, so defer the parent-driven
    // prefill and keep trying to focus until it exists.
    let frame = 0
    const apply = (attempt: number) => {
      setAssistantInput(initialInstruction)
      if (assistantField.current) { assistantField.current.focus(); return }
      if (attempt < 30) frame = requestAnimationFrame(() => apply(attempt + 1))
    }
    frame = requestAnimationFrame(() => apply(0))
    return () => cancelAnimationFrame(frame)
  }, [initialInstruction, initialInstructionVersion])
  useLayoutEffect(() => { revisionRef.current = Math.max(revisionRef.current, sharedRevision) }, [sharedRevision])

  useEffect(() => {
    let stopped = false
    let inFlight = false
    let forceQueued = false
    let accessLost = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | null = null
    let initialized = false
    live.current = true

    async function poll(force = false) {
      if (stopped || document.hidden || accessLost) return
      if (inFlight) { forceQueued ||= force; return }
      clearTimeout(timer)
      inFlight = true
      controller = new AbortController()
      let staleRetry = false
      setRefreshing(true)
      try {
        const current = snapshotRef.current
        const next = await api.getNegotiation(token, tripId, force ? 0 : current?.cursor ?? 0, controller.signal)
        if (stopped || controller.signal.aborted) return
        if (next) {
          if (next.trip_id !== tripId) throw new Error(t('无法读取这次出行的协商状态。'))
          // A mutation can finish while a poll issued earlier is still in flight.
          if (next.current_revision < revisionRef.current) { forceQueued = true; staleRetry = true; return }
          snapshotRef.current = next
          setSnapshot(next)
          setMessages((currentMessages) => chronological(currentMessages, next.messages))
          if (!initialized) { setHasOlder(next.messages.length >= 100); initialized = true }
        }
        // Retry a failed shared-plan read even when the next cursor response is 204.
        const latest = next ?? snapshotRef.current
        if (latest && latest.current_revision !== revisionRef.current) {
          const shared = await api.getSharedPlan(token, tripId)
          if (stopped || controller.signal.aborted) return
          if (shared.revision < revisionRef.current) { forceQueued = true; staleRetry = true; return }
          revisionRef.current = shared.revision
          callbacks.current.onSharedPlanChanged(shared)
        }
        setPollError('')
      } catch (error) {
        if (stopped || controller?.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) { callbacks.current.onUnauthorized(); return }
        if (error instanceof ApiError && error.status === 404) { accessLost = true; setDenied(true) }
        setPollError(failure(error))
      } finally {
        inFlight = false
        if (!stopped) {
          setRefreshing(false)
          if (!document.hidden && !accessLost) {
            const queued = forceQueued
            forceQueued = false
            timer = setTimeout(() => { void poll(queued) }, queued && !staleRetry ? 0 : 4000)
          }
        }
      }
    }

    refresh.current = poll
    const visibility = () => {
      clearTimeout(timer)
      if (document.hidden) controller?.abort()
      else void poll(true)
    }
    document.addEventListener('visibilitychange', visibility)
    void poll(true)
    return () => {
      stopped = true
      live.current = false
      clearTimeout(timer)
      controller?.abort()
      actionController.current?.abort()
      document.removeEventListener('visibilitychange', visibility)
      refresh.current = async () => undefined
    }
  }, [token, tripId])

  const notifyShared = (shared: SharedPlan) => {
    const current = snapshotRef.current
    if (shared.trip_id !== tripId || shared.revision < Math.max(revisionRef.current, current?.current_revision ?? 0)) return
    revisionRef.current = shared.revision
    snapshotRef.current = current ? { ...current, current_revision: shared.revision, current_plan: shared.plan } : current
    setSnapshot((latest) => latest && latest.current_revision <= shared.revision ? { ...latest, current_revision: shared.revision, current_plan: shared.plan } : latest)
    callbacks.current.onSharedPlanChanged(shared)
  }

  // A private draft survives reloads and keeps receiving follow-up requests.
  // The override lets a just-created or just-published proposal render before the
  // next snapshot arrives; otherwise the newest own draft wins.
  const draftProposal = useMemo(() => {
    if (draftOverride) {
      if (draftOverride.status === 'withdrawn') return null
      const live = snapshot?.proposals.find((proposal) => proposal.id === draftOverride.id)
      return live ? (live.status === 'withdrawn' ? null : live) : draftOverride
    }
    if (!snapshot) return null
    const own = snapshot.proposals
      .filter((proposal) => proposal.author_id === userId && proposal.status === 'awaiting_confirmation')
      .sort((left, right) => right.updated_at.localeCompare(left.updated_at))
    return own[0] ?? null
  }, [draftOverride, snapshot, userId])

  const addChat = (item: Omit<ChatItem, 'id'>) => {
    setChat((current) => [...current, { ...item, id: chatSequence.current++ }])
  }

  const run: Run = async (name, action, done, backgroundRefresh = false) => {
    if (actionLock.current || denied) return false
    actionLock.current = true
    lastFailure.current = null
    setBusy(name)
    setActionError('')
    try {
      const result = await action()
      if (!live.current) return false
      done?.(result)
      if (backgroundRefresh) void refresh.current(true)
      else await refresh.current(true)
      return true
    } catch (error) {
      if (!live.current) return false
      lastFailure.current = error
      if (error instanceof ApiError && error.status === 401) callbacks.current.onUnauthorized()
      else {
        setActionError(mutationFailure(name, error))
        // Failed AI calls may already have persisted their prompt and call status.
        // Refresh the snapshot; do not replay an operation with uncertain outcome.
        if (backgroundRefresh) void refresh.current(true)
        else await refresh.current(true)
      }
      return false
    } finally {
      actionLock.current = false
      if (live.current) setBusy('')
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault()
    if (actionLock.current || denied) return
    await submit((content, submittedReference) => {
      const [referenceType, ...idParts] = submittedReference.split(':')
      const body: Schema['CreateDiscussionMessageRequest'] = {
        content,
        ...(submittedReference && ['candidate', 'proposal', 'revision'].includes(referenceType) ? { reference_type: referenceType as Schema['DiscussionReferenceType'], reference_id: idParts.join(':') } : {}),
      }
      return run('message', () => api.createDiscussionMessage(token, tripId, body), (created) => {
        setMessages((current) => chronological(current, [created]))
      }, true)
    })
  }

  async function askAI() {
    const prompt = aiPrompt.trim()
    if (!prompt) return
    const controller = new AbortController()
    actionController.current = controller
    await run('ai', () => proof.run('ai_discussion', (pow) => api.invokeDiscussionAI(token, tripId, { task: aiTask, prompt, ...(pow ? { pow } : {}) }, controller.signal), token))
  }

  function vagueInstruction(value: string) {
    return /^(改|调整|优化|修改|弄|变)(一下|下|一改|改)?[。.!！]?$/.test(value.trim())
  }

  function resolvedActivity(value: string) {
    if (!snapshot) return undefined
    const hits = matchActivities(snapshot.current_plan, value)
    return hits.length === 1 ? snapshot.current_plan.activities[hits[0]] : undefined
  }

  async function sendToAI(instruction: string, submitted: string) {
    const baseId = baseProposal?.id ?? (draftProposal?.status === 'awaiting_confirmation' ? draftProposal.id : undefined)
    const controller = new AbortController()
    actionController.current = controller
    const completed = await run('plan-ai', () => proof.run('ai_discussion', async (pow) => {
      const created = await api.assistPlan(token, tripId, {
        instruction,
        ...(baseId ? { base_proposal_id: baseId } : {}),
        ...(pow ? { pow } : {}),
      }, controller.signal)
      // The new draft replaces the previous private one; withdrawal is best effort.
      if (baseId) await api.withdrawPlanProposal(token, tripId, baseId).catch(() => undefined)
      return created
    }, token), (created) => {
      setDraftOverride(created)
      setBaseProposal(null)
      setAssistantInput('')
      addChat({ role: 'assistant', proposal: created })
    })
    if (!completed) {
      const stillSame = lastFailure.current instanceof ApiError && lastFailure.current.code === 'conflict'
      addChat({
        role: 'assistant', tone: 'error', retry: submitted, instruction,
        text: stillSame
          ? t('这次没有产生实际改动，预览仍会与当前计划相同。你的输入已保留，可以重试或改成手动修改。')
          : t('AI 没有完成这次修改。你的输入已保留，可以重试或改成手动修改。'),
      })
    }
  }

  async function askAssistant(value: string) {
    const submitted = value.trim()
    if (!submitted || actionLock.current || denied || !snapshot) return

    // A clarification continues the pending request. A fresh named edit starts
    // a new request instead.
    if (pendingIntent && !mentionsTarget(submitted)) {
      const activity = resolvedActivity(submitted)
      const decide = isDecisionFollowUp(submitted)
      setPendingIntent(null)
      addChat({ role: 'user', text: submitted })
      await sendToAI(continuationInstruction(snapshot.current_plan, pendingIntent, submitted, activity, decide), submitted)
      return
    }
    setPendingIntent(null)

    if (vagueInstruction(submitted)) {
      addChat({
        role: 'assistant', tone: 'question', retry: submitted,
        text: t('你想调整哪一天或哪个安排？例如：第二天别起那么早，市场挪到中午。'),
      })
      return
    }

    const target = instructionTarget(submitted)
    if (target) {
      const hits = matchActivities(snapshot.current_plan, target.text)
      if (hits.length === 1) {
        const activity = snapshot.current_plan.activities[hits[0]]
        addChat({ role: 'user', text: submitted })
        await sendToAI(
          target.kind === 'replace'
            ? replacementInstruction(snapshot.current_plan, submitted, activity, false)
            : adjustInstruction(snapshot.current_plan, submitted, activity),
          submitted,
        )
        return
      }
      if (hits.length > 1) {
        const options = hits.map((index) => snapshot.current_plan.activities[index].location)
        setPendingIntent({ kind: target.kind, original: submitted, target: target.text, options })
        addChat({ role: 'assistant', tone: 'question', retry: submitted, text: `${t('你指的是哪一处安排？')} ${options.slice(0, 3).join(' / ')}` })
        return
      }
    }

    addChat({ role: 'user', text: submitted })
    await sendToAI(submitted, submitted)
  }

  async function retryChat(item: ChatItem) {
    if (!item.instruction) {
      await askAssistant(item.retry ?? '')
      return
    }
    addChat({ role: 'user', text: item.retry ?? t('重试') })
    await sendToAI(item.instruction, item.retry ?? '')
  }

  async function decideForMe(value = assistantInput) {
    const supplied = value.trim()
    if (!snapshot) return
    if (pendingIntent) {
      const supplement = supplied === pendingIntent.original ? '' : supplied
      const activity = resolvedActivity(supplement)
      setPendingIntent(null)
      setAssistantInput('')
      addChat({ role: 'user', text: supplement || t('你帮我决定') })
      await sendToAI(continuationInstruction(snapshot.current_plan, pendingIntent, supplement, activity, true), supplement || pendingIntent.original)
      return
    }
    const instruction = supplied
      ? `${supplied}\n${t('剩下的细节你帮我决定，直接给出建议。')}`
      : t('请基于当前计划帮我决定怎么调整，直接给出完整建议。')
    setAssistantInput('')
    addChat({ role: 'user', text: supplied || t('你帮我决定') })
    await sendToAI(instruction, supplied)
  }

  async function openManual() {
    if (actionLock.current || denied) return
    setActionError('')
    if (draftProposal) {
      setManualBase({
        trip_id: tripId, revision: currentRevision, plan: draftProposal.plan,
        confirmed_assumptions: draftProposal.confirmed_assumptions,
        editor_id: userId, updated_at: draftProposal.updated_at,
      })
      setTab('assistant')
      return
    }
    await run('manual-open', () => api.getSharedPlan(token, tripId), (shared) => {
      setManualBase(shared)
      setTab('assistant')
    })
  }

  async function saveManual(_revision: number, plan: PlanDraft, confirmed: string[]) {
    const previous = draftProposal
    const ok = await run('create-proposal', async () => {
      const proposal = await api.createPlanProposal(token, tripId, { plan, confirmed_assumptions: confirmed })
      if (previous?.status === 'awaiting_confirmation') {
        await api.withdrawPlanProposal(token, tripId, previous.id).catch(() => undefined)
      }
      return proposal
    }, (proposal) => {
      setManualBase(null)
      setDraftOverride(proposal)
      addChat({ role: 'assistant', proposal })
      callbacks.current.onToast(t('手动修改已生成私有建议，请确认后再公开。'))
    })
    return { ok }
  }

  async function confirmDraft(proposal: Proposal) {
    if (snapshot && !summarizePlanChanges(snapshot.current_plan, proposal.plan).hasChanges) {
      setActionError(t('这份建议与当前计划相同，先调整出实际改动后才能发布。'))
      return
    }
    await run('confirm-proposal', () => api.confirmPlanProposal(token, tripId, proposal.id), (updated) => {
      setDraftOverride(updated)
      callbacks.current.onToast(t('建议已发布给其他成员；应用到正式行程仍需单独确认。'))
    })
  }

  async function withdrawDraft(proposal: Proposal) {
    await run('withdraw-proposal', () => api.withdrawPlanProposal(token, tripId, proposal.id), () => {
      setDraftOverride({ ...proposal, status: 'withdrawn' })
      setBaseProposal(null)
      addChat({ role: 'assistant', text: t('私有建议已撤回。') })
    })
  }

  const memberName = (id: string) => id === userId ? t('你') : id === ownerId ? `${t('发起人')} · ${id}` : id
  const disabled = Boolean(busy) || denied
  const currentRevision = snapshot?.current_revision ?? sharedRevision
  const referencedRevision = reference.startsWith('revision:') ? reference.slice('revision:'.length) : ''
  const visibleProposals = snapshot?.proposals.filter((proposal) => proposal.status !== 'awaiting_confirmation' || proposal.author_id === userId) ?? []
  const tabLabels: Array<[Tab, string]> = [['assistant', 'AI 对话'], ['discussion', '讨论记录'], ['decisions', '协商决策'], ['history', '版本历史']]

  return (
    <section className="negotiation-workspace" aria-label={t('共同协商')}>
      <header className="negotiation-heading">
        <div><h2>{t('共同协商')}</h2><p>{t('交流、需求与建议共同完善计划；任何讨论都不会自动改动行程。')}</p></div>
        <button type="button" className="button-secondary" disabled={refreshing || denied} onClick={() => void refresh.current(true)}><RefreshCw size={15} aria-hidden="true" />{t('刷新协商')}</button>
      </header>
      {snapshot?.plan_blocked && <div className="negotiation-warning" role="status"><TriangleAlert size={18} aria-hidden="true" /><div><strong>{t('当前计划与成员的硬性需求存在冲突')}</strong><ul>{snapshot.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul></div></div>}
      {pollError && <p className="form-error" role="alert">{pollError}</p>}
      {actionError && <p className="form-error" role="alert">{actionError}</p>}
      {proof.solving && <div className="proof-progress" role="status"><span className="loader" />{t('安全校验进行中，页面仍可操作。')}<button type="button" className="quiet-link" onClick={proof.cancel}>{t('取消校验')}</button></div>}
      <div className="negotiation-tabs" role="tablist" aria-label={t('共同协商分页')}>
        {tabLabels.map(([id, label]) => <button key={id} id={`${tabsId}-${id}`} type="button" role="tab" aria-controls={`${tabsId}-${id}-panel`} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)} onKeyDown={(event) => {
          const index = tabLabels.findIndex(([value]) => value === id)
          const count = tabLabels.length
          const next = event.key === 'ArrowRight' ? (index + 1) % count : event.key === 'ArrowLeft' ? (index + count - 1) % count : event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : -1
          if (next < 0) return
          event.preventDefault(); setTab(tabLabels[next][0]); document.getElementById(`${tabsId}-${tabLabels[next][0]}`)?.focus()
        }}>{id === 'assistant' ? <Sparkles size={16} aria-hidden="true" /> : id === 'discussion' ? <MessageCircle size={16} aria-hidden="true" /> : id === 'history' ? <History size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}{t(label)}</button>)}
      </div>
      {!snapshot && !pollError && <SkeletonRows rows={3} label={t('正在载入共同协商…')} />}
      {snapshot && <>
        <section id={`${tabsId}-assistant-panel`} role="tabpanel" aria-labelledby={`${tabsId}-assistant`} hidden={tab !== 'assistant'}>
          {manualBase ? <section className="negotiation-manual" aria-label={t('手动修改')}>
            <header className="negotiation-manual-head">
              <button type="button" className="quiet-link" onClick={() => setManualBase(null)}>{t('返回对话')}</button>
              <p className="negotiation-muted">{draftProposal ? t('手动修改会从当前私有建议继续。') : t('手动修改会从当前计划开始。')}</p>
            </header>
            <SharedPlanEditor latest={manualBase} mode="proposal" busy={disabled} onClose={() => setManualBase(null)} onSave={saveManual} />
          </section> : <>
            <p className="negotiation-muted">{t('建议只对你可见，确认发布后其他成员才能看到。')}</p>
            <ol className="negotiation-chat" aria-label={t('AI 修改对话')}>
              <li className="negotiation-chat-item is-assistant">
                <div className="negotiation-chat-meta"><strong>Play Pair AI</strong></div>
                <p>{t('告诉我想怎么改，我会只调整相关安排，先生成一份私有建议。')}</p>
              </li>
              {chat.map((item) => {
                const live = item.proposal ? snapshot.proposals.find((proposal) => proposal.id === item.proposal!.id) ?? item.proposal : null
                if (live?.status === 'withdrawn') return null
                return <li className={`negotiation-chat-item is-${item.role}${item.tone ? ` is-${item.tone}` : ''}`} key={item.id}>
                {item.role === 'user' ? <p>{item.text}</p> : item.proposal ? <SuggestionCard
                  proposal={live ?? item.proposal}
                  base={snapshot.current_plan}
                  currentRevision={currentRevision}
                  userId={userId}
                  token={token}
                  tripId={tripId}
                  disabled={disabled}
                  busy={busy}
                  applying={applying?.id === item.proposal.id && applying.source === 'assistant'}
                  error={actionError}
                  onContinue={() => { setBaseProposal(item.proposal!); setAssistantInput(''); requestAnimationFrame(() => document.getElementById(`${tabsId}-assistant-input`)?.focus()) }}
                  onConfirm={() => void confirmDraft(item.proposal!)}
                  onWithdraw={() => void withdrawDraft(item.proposal!)}
                  onApplyOpen={() => { setActionError(''); setApplying({ id: item.proposal!.id, source: 'assistant' }) }}
                  onApplyCancel={() => setApplying(null)}
                  onApply={() => void run('apply-proposal', () => api.applyPlanProposal(token, tripId, item.proposal!.id, currentRevision), (shared) => { notifyShared(shared); setApplying(null) })}
                /> : <>
                  <p>{item.text}</p>
                  {item.tone === 'error' && <div className="negotiation-actions">
                    <button type="button" className="button-secondary" disabled={disabled} onClick={() => void retryChat(item)}>{t('重试')}</button>
                    <button type="button" className="button-secondary" disabled={disabled} onClick={() => void openManual()}>{t('转手动修改')}</button>
                  </div>}
                  {item.tone === 'question' && <div className="negotiation-actions">
                    <button type="button" className="button-secondary" disabled={disabled} onClick={() => decideForMe(item.retry ?? '')}>{t('你帮我决定')}</button>
                  </div>}
                </>}
              </li>})}
              {draftProposal && !chat.some((item) => item.proposal?.id === draftProposal.id) && <li className="negotiation-chat-item is-assistant">
                <SuggestionCard
                  proposal={snapshot.proposals.find((proposal) => proposal.id === draftProposal.id) ?? draftProposal}
                  base={snapshot.current_plan}
                  currentRevision={currentRevision}
                  userId={userId}
                  token={token}
                  tripId={tripId}
                  disabled={disabled}
                  busy={busy}
                  applying={applying?.id === draftProposal.id && applying.source === 'assistant'}
                  error={actionError}
                  onContinue={() => { setBaseProposal(draftProposal); setAssistantInput(''); requestAnimationFrame(() => document.getElementById(`${tabsId}-assistant-input`)?.focus()) }}
                  onConfirm={() => void confirmDraft(draftProposal)}
                  onWithdraw={() => void withdrawDraft(draftProposal)}
                  onApplyOpen={() => { setActionError(''); setApplying({ id: draftProposal.id, source: 'assistant' }) }}
                  onApplyCancel={() => setApplying(null)}
                  onApply={() => void run('apply-proposal', () => api.applyPlanProposal(token, tripId, draftProposal.id, currentRevision), (shared) => { notifyShared(shared); setApplying(null) })}
                />
              </li>}
            </ol>
            <form className="negotiation-composer" onSubmit={(event) => { event.preventDefault(); void askAssistant(assistantInput) }}>
              <label className="composer-label" htmlFor={`${tabsId}-assistant-input`}><span>{t('描述你想怎么改')}</span></label>
              <textarea ref={assistantField} id={`${tabsId}-assistant-input`} rows={2} maxLength={4000} value={assistantInput} disabled={disabled} placeholder={t('例如：第二天别起那么早，市场挪到中午，其他先不动')} onChange={(event) => setAssistantInput(event.target.value)} />
              {tab === 'assistant' && busy === 'plan-ai' && <TravelThinking message={t(baseProposal ? '正在整理这次改动…' : '正在把你的想法排进行程…')} />}
              <div className="negotiation-actions">
                <button className="button-primary" type="submit" disabled={disabled || !assistantInput.trim()}>{busy === 'plan-ai' ? t('AI 正在生成建议…') : <><Send size={15} aria-hidden="true" />{t('发送给 AI')}</>}</button>
                <button type="button" className="button-secondary" disabled={disabled || busy === 'plan-ai'} onClick={() => void openManual()}><PenLine size={15} aria-hidden="true" />{t('手动修改')}</button>
                <button type="button" className="quiet-link" disabled={disabled || busy === 'plan-ai'} onClick={() => decideForMe()}>{t('你帮我决定')}</button>
              </div>
              {baseProposal && <p className="negotiation-muted">{t('正在基于上一份私有建议调整。')}</p>}
            </form>
          </>}
        </section>
        <section id={`${tabsId}-discussion-panel`} role="tabpanel" aria-labelledby={`${tabsId}-discussion`} hidden={tab !== 'discussion'}>
          <p className="negotiation-muted">{t('成员')}：{snapshot.members.map((member) => memberName(member.user_id)).join(' · ')}</p>
          {hasOlder && <button type="button" className="quiet-link" disabled={disabled} onClick={() => void run('older-messages', () => api.listDiscussionMessages(token, tripId, 30, messages[0]?.sequence ?? 0), (page) => { setMessages((current) => chronological(current, page.messages)); setHasOlder(page.messages.length === 30) })}>{t('载入更早讨论')}</button>}
          <ol className="negotiation-messages" aria-label={t('成员讨论记录')}>
            {messages.length === 0 && <li className="negotiation-muted">{t('还没有成员讨论。')}</li>}
            {messages.map((item) => <li className={`negotiation-message ${item.role === 'ai' ? 'is-ai' : ''}`} key={item.id}>
              <div className="negotiation-item-meta"><strong>{item.role === 'ai' ? 'Play Pair AI' : memberName(item.author_id ?? '')}</strong><time dateTime={item.created_at}>{formatDate(item.created_at)}</time></div>
              <p>{item.content}</p>
              {item.reference_type && <small>{t('引用')}：{t(item.reference_type === 'candidate' ? '候选地点' : item.reference_type === 'proposal' ? '计划建议' : '修订')} {item.reference_id}</small>}
            </li>)}
            {pending !== null && <li className="negotiation-message" aria-label={t('待确认的消息')}><div className="negotiation-item-meta"><strong>{t('你')}</strong><span role="status">{t('发送中…')}</span></div><p>{pending}</p></li>}
          </ol>
          <form className="negotiation-form" onSubmit={(event) => void send(event)}>
            <MessageRecovery messages={recoveries} occupied={message.length > 0} unexpectedFailure={unexpectedFailure} onRecover={recover} />
            <label>{t('发送给成员的消息')}<textarea value={message} maxLength={4000} rows={3} onChange={(event) => setMessage(event.target.value)} required /></label>
            <label>{t('引用对象')}<select value={reference} onChange={(event) => setReference(event.target.value)}><option value="">{t('无引用')}</option><option value={`revision:${currentRevision}`}>{t('当前修订')} {currentRevision}</option>{referencedRevision && referencedRevision !== String(currentRevision) && <option value={reference}>{t('修订')} {referencedRevision}</option>}{snapshot.candidates.map((candidate) => <option key={`candidate:${candidate.id}`} value={`candidate:${candidate.id}`}>{t('候选地点')} · {candidate.name}</option>)}{visibleProposals.filter((proposal) => proposal.status !== 'awaiting_confirmation').map((proposal) => <option key={`proposal:${proposal.id}`} value={`proposal:${proposal.id}`}>{t('计划建议')} · {proposal.plan.title}</option>)}</select></label>
            <div className="negotiation-actions"><button className="button-primary" type="submit" disabled={disabled || !message.trim()}>{busy === 'message' ? t('发送中…') : t('发送给成员')}</button></div>
          </form>
          <section className="negotiation-section" aria-labelledby={`${tabsId}-ai`}>
            <h3 id={`${tabsId}-ai`}><Sparkles size={17} aria-hidden="true" />{t('明确调用 AI')}</h3>
            <p className="negotiation-muted">{t('AI 回复只进入讨论，不会自动修改共享计划。失败后请核对讨论记录再决定是否重试。')}</p>
            <div className="negotiation-form"><label>{t('AI 任务')}<select value={aiTask} onChange={(event) => setAITask(event.target.value as Schema['DiscussionAITask'])}>{aiTasks.map(([task, label]) => <option value={task} key={task}>{t(label)}</option>)}</select></label><label>{t('给 AI 的问题')}<textarea rows={2} maxLength={4000} value={aiPrompt} onChange={(event) => setAIPrompt(event.target.value)} /></label><div className="negotiation-actions"><button type="button" className="button-secondary" disabled={disabled || !aiPrompt.trim()} onClick={() => void askAI()}>{busy === 'ai' ? t('AI 正在处理…') : t('询问 AI')}</button></div></div>
            <ul className="negotiation-call-list" aria-label={t('AI 调用记录')}>{snapshot.ai_calls.map((call) => <li key={call.id}><span>{t(aiTasks.find(([task]) => task === call.task)?.[1] ?? call.task)} · {memberName(call.requester_id)}</span><strong>{t(call.status === 'succeeded' ? '已完成' : call.status === 'failed' ? '调用失败' : '处理中')}</strong>{call.status === 'failed' && <small>{t('没有生成有效回复，请核对讨论后再决定下一步。')}</small>}</li>)}</ul>
          </section>
        </section>
        <section id={`${tabsId}-decisions-panel`} role="tabpanel" aria-labelledby={`${tabsId}-decisions`} hidden={tab !== 'decisions'}>
          <RequirementForm token={token} tripId={tripId} userId={userId} snapshot={snapshot} disabled={disabled} run={run} memberName={memberName} />
          <CandidateSection token={token} tripId={tripId} userId={userId} snapshot={snapshot} messages={messages} disabled={disabled} run={run} memberName={memberName} />
          <section className="negotiation-section" aria-labelledby={`${tabsId}-proposals`}>
            <h3 id={`${tabsId}-proposals`}>{t('计划建议')}</h3>
            <p className="negotiation-muted">{t('建议先由作者私下审阅，明确确认后才公开。公开与应用是两个独立操作。')}</p>
            {!manualBase && <button type="button" className="button-secondary" disabled={disabled} onClick={() => void run('open-proposal', () => api.getSharedPlan(token, tripId), setManualBase)}>{t('创建计划建议')}</button>}
            {manualBase && <SharedPlanEditor latest={manualBase} mode="proposal" busy={disabled} onClose={() => setManualBase(null)} onSave={async (_revision, plan, confirmed) => ({ ok: await run('create-proposal', () => api.createPlanProposal(token, tripId, { plan, confirmed_assumptions: confirmed }), () => { setManualBase(null); callbacks.current.onToast(t('计划建议已保存为私有草稿，请先检查，再明确确认公开。')) }) })} />}
            <PlanAssistantForm
              key={initialInstructionVersion ?? 0}
              token={token}
              tripId={tripId}
              disabled={disabled}
              busy={busy}
              run={run}
              proof={proof}
              onToast={(message) => callbacks.current.onToast(message)}
              setActionController={(controller) => { actionController.current = controller }}
              initialInstruction={initialInstruction}
              active={tab === 'decisions'}
            />
            {visibleProposals.length === 0 && <p className="negotiation-muted">{t('还没有计划建议。')}</p>}
            {visibleProposals.map((proposal) => {
              const summary = summarizePlanChanges(snapshot.current_plan, proposal.plan)
              return <article className="negotiation-card" aria-label={proposal.plan.title} key={proposal.id}>
              <div className="negotiation-item-meta"><h4>{proposal.plan.title || t('行程计划')}</h4><span>{proposal.author_id === userId ? t('你') : memberName(proposal.author_id)}</span></div>
              <p className="negotiation-status">{t(proposal.status === 'awaiting_confirmation' ? '私有 · 等待你确认' : proposal.status === 'pending' ? '已公开 · 待处理' : proposal.status === 'applied' ? '已应用' : '已撤回')}{proposal.source === 'ai' ? ` · ${t('AI 建议')}` : ` · ${t('成员建议')}`}</p>
              {(proposal.status === 'awaiting_confirmation' || proposal.status === 'pending') && <PlanChangePreview before={snapshot.current_plan} after={proposal.plan} />}
              {proposal.status === 'awaiting_confirmation' && !summary.hasChanges && <p className="negotiation-muted" role="status">{t('这份建议与当前计划相同，没有可发布的改动。')}</p>}
              {proposal.problems.length > 0 && <div><p className="negotiation-muted">{t('以下是上次校验记录，应用时会按当前需求重新检查。')}</p><ul className="negotiation-problems">{proposal.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul></div>}
              <details open={proposal.status === 'awaiting_confirmation' && proposal.author_id === userId}><summary>{t('检查完整建议')}</summary><PlanPreview plan={proposal.plan} confirmed={proposal.confirmed_assumptions} token={token} tripId={tripId} /></details>
              {proposal.status !== 'awaiting_confirmation' && proposal.status !== 'withdrawn' && <Positions targetType="proposal" targetId={proposal.id} userId={userId} snapshot={snapshot} disabled={disabled} readOnly={proposal.status !== 'pending'} memberName={memberName} onSet={(stance) => run('position', () => api.setPosition(token, tripId, { target_type: 'proposal', target_id: proposal.id, stance }))} />}
              {proposal.author_id === userId && <div className="negotiation-actions">
                {proposal.status === 'awaiting_confirmation' && <button type="button" className="button-primary" disabled={disabled || !summary.hasChanges} onClick={() => void confirmDraft(proposal)}>{t('确认并公开建议')}</button>}
                {proposal.status === 'pending' && <button type="button" className="button-primary" disabled={disabled} onClick={() => { setActionError(''); setApplying({ id: proposal.id, source: 'decisions' }) }}>{t('应用建议')}</button>}
                {(proposal.status === 'awaiting_confirmation' || proposal.status === 'pending') && <button type="button" className="button-secondary" disabled={disabled} onClick={() => void run('withdraw-proposal', () => api.withdrawPlanProposal(token, tripId, proposal.id))}>{t('撤回建议')}</button>}
              </div>}
              {applying?.id === proposal.id && applying.source === 'decisions' && <Confirmation label={t('应用建议')} disabled={disabled} error={actionError} onCancel={() => setApplying(null)}><h4>{t('将此建议应用到当前计划？')}</h4><p>{t('当前修订')} {currentRevision} · {t('服务会重新核对当前约束，成功后生成新版本。')}</p><PlanChangePreview before={snapshot.current_plan} after={proposal.plan} /><div className="negotiation-actions"><button type="button" className="button-secondary" disabled={disabled} onClick={() => setApplying(null)}>{t('取消')}</button><button type="button" className="button-primary" disabled={disabled} onClick={() => void run('apply-proposal', () => api.applyPlanProposal(token, tripId, proposal.id, currentRevision), (shared) => { notifyShared(shared); setApplying(null) })}>{busy === 'apply-proposal' ? t('应用中…') : t('确认应用')}</button></div></Confirmation>}
            </article>})}
          </section>
        </section>
        <section id={`${tabsId}-history-panel`} role="tabpanel" aria-labelledby={`${tabsId}-history`} hidden={tab !== 'history'}>
          <VersionHistory active={tab === 'history'} token={token} tripId={tripId} currentRevision={currentRevision} currentPlan={snapshot.current_plan} disabled={disabled} run={run} onShared={notifyShared} memberName={memberName} onUnauthorized={onUnauthorized} mutationError={actionError} clearError={() => setActionError('')} />
        </section>
      </>}
    </section>
  )
}

function PlanAssistantForm({ token, tripId, disabled, busy, run, proof, onToast, setActionController, initialInstruction, active }: {
  token: string
  tripId: string
  disabled: boolean
  busy: string
  run: Run
  proof: ReturnType<typeof useProofAction>
  onToast: (message: string) => void
  setActionController: (controller: AbortController) => void
  initialInstruction?: string
  active: boolean
}) {
  const [instruction, setInstruction] = useState(initialInstruction ?? '')
  const input = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (initialInstruction) input.current?.focus()
  }, [initialInstruction])

  async function ask() {
    const value = instruction.trim()
    if (!value) return
    const controller = new AbortController()
    setActionController(controller)
    await run('plan-ai', () => proof.run('ai_discussion', (pow) => api.assistPlan(token, tripId, { instruction: value, ...(pow ? { pow } : {}) }, controller.signal), token), () => onToast(t('计划建议已保存为私有草稿，请先检查，再明确确认公开。')))
  }

  return <div className="negotiation-form negotiation-assistant">
    <label>{t('计划修改请求')}<textarea ref={input} rows={2} maxLength={4000} value={instruction} onChange={(event) => setInstruction(event.target.value)} /></label>
    {active && busy === 'plan-ai' && <TravelThinking message={t('正在把你的想法排进行程…')} />}
    <div className="negotiation-actions"><button type="button" className="button-secondary" disabled={disabled || !instruction.trim()} onClick={() => void ask()}><Sparkles size={16} aria-hidden="true" />{busy === 'plan-ai' ? t('AI 正在处理…') : t('请 AI 提出计划建议')}</button></div>
  </div>
}

function RequirementForm({ token, tripId, userId, snapshot, disabled, run, memberName }: { token: string; tripId: string; userId: string; snapshot: Snapshot; disabled: boolean; run: Run; memberName: (id: string) => string }) {
  const [strength, setStrength] = useState<Schema['MemberRequirementStrength']>('soft')
  const [text, setText] = useState('')
  const [kind, setKind] = useState<Schema['MemberConstraintKind']>('required_destination')
  const [value, setValue] = useState('')
  const [budget, setBudget] = useState('')
  const preferenceInput = useRef<HTMLTextAreaElement>(null)
  const id = useId()
  const quickPreferences = ['节奏轻松一些', '想留时间拍照', '想尝尝当地美食']
  const constraintLabels: Array<[Schema['MemberConstraintKind'], string]> = [['earliest_date', '最早日期'], ['latest_date', '最晚日期'], ['max_budget_minor', '预算上限'], ['required_destination', '必须包含的地点']]

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!text.trim()) return
    const submitted = { text, value, budget }
    const body: Schema['CreateRequirementRequest'] = { strength, text: text.trim() }
    if (strength === 'hard') body.constraint = kind === 'max_budget_minor' ? { kind, amount_minor: Math.round(Number(budget) * 100) } : { kind, value: value.trim() }
    if (await run('requirement', () => api.createRequirement(token, tripId, body))) {
      setText((current) => current === submitted.text ? '' : current)
      setValue((current) => current === submitted.value ? '' : current)
      setBudget((current) => current === submitted.budget ? '' : current)
    }
  }

  return <section className="negotiation-section" aria-labelledby={`${id}-requirements`}>
    <h3 id={`${id}-requirements`}>{t('成员需求')}</h3>
    <p className="negotiation-muted">{t('硬性需求会参与计划校验；偏好可以继续讨论。每个人只能撤回自己的需求。')}</p>
    <div className="negotiation-preferences" role="group" aria-label={t('这次出行的偏好')}>
      <p>{t('这次想怎么一起玩？')}</p>
      <div>{quickPreferences.map((preference) => <button type="button" key={preference} className="negotiation-preference" disabled={disabled} onClick={() => {
        setStrength('soft')
        setText((current) => current.trim() && !current.includes(t(preference)) ? `${current.trim()}；${t(preference)}`.slice(0, 1000) : current.trim() ? current : t(preference))
        preferenceInput.current?.focus()
      }}>{t(preference)}</button>)}</div>
      <small>{t('选好后可继续补充，再添加到本次出行。')}</small>
    </div>
    <ul className="negotiation-requirements">{snapshot.requirements.map((requirement) => <li className="negotiation-card" key={requirement.id}><strong>{requirement.text}</strong><small>{memberName(requirement.member_id)} · {t(requirement.strength === 'hard' ? '硬性需求' : '软性偏好')} · {t(requirement.status === 'active' ? '生效中' : '已撤回')}</small>{requirement.constraint && <p>{t(constraintLabels.find(([key]) => key === requirement.constraint?.kind)?.[1] ?? '')}：{requirement.constraint.kind === 'max_budget_minor' ? `${(requirement.constraint.amount_minor ?? 0) / 100} ${snapshot.current_plan.budget.currency}` : requirement.constraint.value}</p>}{requirement.member_id === userId && requirement.status === 'active' && <button type="button" className="quiet-link" disabled={disabled} onClick={() => void run('withdraw-requirement', () => api.withdrawRequirement(token, tripId, requirement.id))}>{t('撤回需求')}</button>}</li>)}</ul>
    <form className="negotiation-form" onSubmit={(event) => void submit(event)}><label>{t('需求类型')}<select value={strength} onChange={(event) => setStrength(event.target.value as Schema['MemberRequirementStrength'])}><option value="soft">{t('软性偏好')}</option><option value="hard">{t('硬性需求')}</option></select></label><label>{t('需求内容')}<textarea ref={preferenceInput} required rows={2} value={text} maxLength={1000} onChange={(event) => setText(event.target.value)} /></label>{strength === 'hard' && <div className="negotiation-grid"><label>{t('约束类型')}<select value={kind} onChange={(event) => { setKind(event.target.value as Schema['MemberConstraintKind']); setValue('') }}>{constraintLabels.map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</select></label>{kind === 'max_budget_minor' ? <label>{t('预算上限')} ({snapshot.current_plan.budget.currency})<input required type="number" min="0" step="0.01" value={budget} onChange={(event) => setBudget(event.target.value)} /></label> : <label>{t('约束值')}<input required type={kind.includes('date') ? 'date' : 'text'} maxLength={300} value={value} onChange={(event) => setValue(event.target.value)} /></label>}</div>}<div className="negotiation-actions"><button type="submit" className="button-primary" disabled={disabled || !text.trim()}>{t('添加需求')}</button></div></form>
  </section>
}

function Positions({ targetType, targetId, userId, snapshot, disabled, readOnly = false, onSet, memberName }: { targetType: Schema['PositionTargetType']; targetId: string; userId: string; snapshot: Snapshot; disabled: boolean; readOnly?: boolean; onSet: (stance: Schema['PositionStance']) => Promise<boolean>; memberName: (id: string) => string }) {
  const summary: PositionSummary | undefined = snapshot.position_summaries.find((item) => item.target_type === targetType && item.target_id === targetId)
  const own = snapshot.positions.find((item) => item.member_id === userId && item.target_type === targetType && item.target_id === targetId)
  return <div className="negotiation-positions">
    {!readOnly && <div className="negotiation-actions">{([['support', '支持'], ['oppose', '反对'], ['withdraw', '撤回表态']] as const).map(([stance, label]) => <button key={stance} type="button" className="button-secondary" disabled={disabled || (stance === 'withdraw' && (!own || own.stance === 'withdraw'))} aria-pressed={own?.stance === stance} onClick={() => void onSet(stance)}>{t(label)}</button>)}</div>}
    {summary ? <dl className="negotiation-position-summary">{([['supporters', '支持成员'], ['opposers', '反对成员'], ['undeclared', '未表态成员']] as const).map(([key, label]) => <div key={key}><dt>{t(label)} ({summary[key].length})</dt><dd>{summary[key].length ? summary[key].map(memberName).join(' · ') : t('暂无')}</dd></div>)}</dl> : <p className="negotiation-muted">{t('表态汇总暂不可用。')}</p>}
    <p className="negotiation-muted">{t('未表态不代表同意；支持情况不等于全员定稿。')}</p>
  </div>
}

function CandidateSection({ token, tripId, userId, snapshot, messages, disabled, run, memberName }: { token: string; tripId: string; userId: string; snapshot: Snapshot; messages: Message[]; disabled: boolean; run: Run; memberName: (id: string) => string }) {
  const [name, setName] = useState('')
  const [source, setSource] = useState('')
  const id = useId()
  return <section className="negotiation-section" aria-labelledby={`${id}-candidates`}><h3 id={`${id}-candidates`}>{t('候选地点')}</h3><p className="negotiation-muted">{t('候选必须有讨论来源。确认真实地点与支持该候选是两个独立操作。')}</p><form className="negotiation-form" onSubmit={(event) => { event.preventDefault(); if (!name.trim() || !source) return; const submitted = { name, source }; void run('candidate', () => api.createCandidate(token, tripId, { name: submitted.name.trim(), source_message_ids: [submitted.source] }), () => { setName((current) => current === submitted.name ? '' : current); setSource((current) => current === submitted.source ? '' : current) }) }}><label>{t('候选名称')}<input required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} /></label><label>{t('来源消息')}<select required value={source} onChange={(event) => setSource(event.target.value)}><option value="">{t('选择一条来源消息')}</option>{messages.map((item) => <option value={item.id} key={item.id}>{item.content.slice(0, 100)}</option>)}</select></label><div className="negotiation-actions"><button className="button-primary" type="submit" disabled={disabled || !name.trim() || !source}>{t('添加候选')}</button></div></form><div className="negotiation-candidates">{snapshot.candidates.map((candidate) => <CandidateCard key={candidate.id} candidate={candidate} token={token} tripId={tripId} disabled={disabled} run={run}><Positions targetType="candidate" targetId={candidate.id} userId={userId} snapshot={snapshot} disabled={disabled} memberName={memberName} onSet={(stance) => run('position', () => api.setPosition(token, tripId, { target_type: 'candidate', target_id: candidate.id, stance }))} /></CandidateCard>)}</div></section>
}

function CandidateCard({ candidate, token, tripId, disabled, run, children }: { candidate: Candidate; token: string; tripId: string; disabled: boolean; run: Run; children: ReactNode }) {
  const [query, setQuery] = useState(candidate.name)
  const [city, setCity] = useState('')
  const [places, setPlaces] = useState<Schema['Place'][]>([])
  const [selected, setSelected] = useState('')
  const [reason, setReason] = useState('')
  const id = useId()
  return <article className="negotiation-card" aria-label={candidate.name}><h4>{candidate.name}</h4><p className="negotiation-status">{t(candidate.status === 'resolved' ? '地点已确认' : candidate.status === 'rejected' ? '候选已拒绝' : '地点待核实')}</p>{candidate.place && <p>{candidate.place.name} · {candidate.place.address} · AMap</p>}{candidate.reason && <p>{candidate.reason}</p>}{candidate.status === 'suggested' && <details><summary>{t('核实候选地点')}</summary><div className="negotiation-form"><label>{t('地点搜索')}<input maxLength={200} value={query} onChange={(event) => setQuery(event.target.value)} /></label><label>{t('城市')}<input maxLength={100} value={city} onChange={(event) => setCity(event.target.value)} /></label><button className="button-secondary" type="button" disabled={disabled || !query.trim()} onClick={() => void run('search-place', () => api.searchPlaces(token, query.trim(), city.trim()), (result) => { setPlaces(result.places); setSelected('') })}>{t('搜索地点')}</button>{places.map((place) => <label className="negotiation-radio" key={place.id}><input type="radio" name={`${id}-place`} checked={selected === place.id} onChange={() => setSelected(place.id)} /><span>{place.name} · {place.address}</span></label>)}<button type="button" className="button-primary" disabled={disabled || !places.some((place) => place.id === selected)} onClick={() => void run('resolve-candidate', () => api.resolveCandidate(token, tripId, candidate.id, { outcome: 'resolved', place_id: selected }))}>{t('确认地点')}</button><label>{t('拒绝原因')}<textarea rows={2} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} /></label><button type="button" className="button-secondary" disabled={disabled} onClick={() => void run('reject-candidate', () => api.resolveCandidate(token, tripId, candidate.id, { outcome: 'rejected', ...(reason.trim() ? { reason: reason.trim() } : {}) }))}>{t('拒绝候选')}</button></div></details>}{children}</article>
}

function VersionHistory({ active, token, tripId, currentRevision, currentPlan, disabled, run, onShared, memberName, onUnauthorized, mutationError, clearError }: { active: boolean; token: string; tripId: string; currentRevision: number; currentPlan: PlanDraft; disabled: boolean; run: Run; onShared: (shared: SharedPlan) => void; memberName: (id: string) => string; onUnauthorized: () => void; mutationError: string; clearError: () => void }) {
  const [history, setHistory] = useState<SharedPlan[]>([])
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [comparison, setComparison] = useState<Schema['VersionComparison'] | null>(null)
  const [comparisonPlans, setComparisonPlans] = useState<{ before: PlanDraft; after: PlanDraft } | null>(null)
  const [restoring, setRestoring] = useState<SharedPlan | null>(null)
  const generation = useRef(0)
  const unauthorized = useRef(onUnauthorized)
  useLayoutEffect(() => { unauthorized.current = onUnauthorized }, [onUnauthorized])

  useEffect(() => {
    if (!active) return
    const request = ++generation.current
    let stopped = false
    void api.getSharedPlanHistory(token, tripId).then((page) => {
      if (stopped || generation.current !== request) return
      setHistory(page.revisions); setMore(page.revisions.length === 20); setError(''); setLoaded(true); setLoading(false)
    }).catch((cause: unknown) => {
      if (!stopped && generation.current === request) {
        if (cause instanceof ApiError && cause.status === 401) unauthorized.current()
        else setError(failure(cause))
        setLoaded(true); setLoading(false)
      }
    })
    return () => { stopped = true; generation.current += 1 }
  }, [active, token, tripId, currentRevision])

  async function older() {
    if (loading || !more) return
    const request = generation.current
    setLoading(true)
    try {
      const page = await api.getSharedPlanHistory(token, tripId, 20, history[history.length - 1]?.revision ?? 0)
      if (generation.current !== request) return
      setHistory((current) => [...new Map([...current, ...page.revisions].map((item) => [item.revision, item])).values()].sort((left, right) => right.revision - left.revision)); setMore(page.revisions.length === 20)
    } catch (cause) {
      if (generation.current === request) {
        if (cause instanceof ApiError && cause.status === 401) unauthorized.current()
        else setError(failure(cause))
      }
    } finally { if (generation.current === request) setLoading(false) }
  }

  return (
    <section className="negotiation-section">
      <h3>{t('版本历史')}</h3>
      <p className="negotiation-muted">{t('历史版本保持不变。回溯会按当前约束重新校验并新增修订。')}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {error && <button type="button" className="button-secondary" disabled={disabled} onClick={() => void run('reload-history', () => api.getSharedPlanHistory(token, tripId), (page) => { setHistory(page.revisions); setMore(page.revisions.length === 20); setError(''); setLoaded(true) })}>{t('重新载入历史')}</button>}
      {!loaded && !error && <SkeletonRows rows={3} label={t('正在载入历史版本…')} />}
      {loaded && history.length === 0 && !error && <p className="negotiation-muted">{t('暂无历史版本。')}</p>}
      <ol className="negotiation-history">
        {history.map((version) => (
          <li className="negotiation-card" key={version.revision} aria-label={t('修订') + ' ' + version.revision}>
            <div className="negotiation-item-meta">
              <h4>{t('修订')} {version.revision} · {version.plan.title}</h4>
              <small>{memberName(version.editor_id)} · {formatDate(version.updated_at)}</small>
            </div>
            <details><summary>{t('查看完整版本')}</summary><PlanPreview plan={version.plan} confirmed={version.confirmed_assumptions} token={token} tripId={tripId} /></details>
            <div className="negotiation-actions">
              <button type="button" className="button-secondary" disabled={disabled || version.revision === currentRevision} onClick={() => void run('compare', () => api.compareSharedPlan(token, tripId, version.revision, currentRevision), (result) => { setComparison(result); setComparisonPlans({ before: version.plan, after: currentPlan }) })}>{t('与当前版本比较')}</button>
              <button type="button" className="button-secondary" disabled={disabled || version.revision === currentRevision} onClick={() => { clearError(); setRestoring(version) }}>{t('恢复此版本')}</button>
            </div>
          </li>
        ))}
      </ol>
      {more && <button type="button" className="quiet-link" disabled={disabled || loading} onClick={() => void older()}>{t('载入更早版本')}</button>}
      {comparison && (
        <div className="negotiation-comparison" aria-label={t('版本差异')}>
          <h4>{t('修订')} {comparison.from_revision} → {comparison.to_revision}</h4>
          {comparison.differences.length === 0 && <p>{t('这两个版本的计划内容相同。')}</p>}
          {comparisonPlans && <PlanChangeList changes={comparison.differences} before={comparisonPlans.before} after={comparisonPlans.after} beforeLabel="较早版本" afterLabel="较新版本" />}
        </div>
      )}
      {restoring && (
        <Confirmation label={t('恢复此版本')} disabled={disabled} error={mutationError} onCancel={() => setRestoring(null)}>
          <h4>{t('确认恢复历史内容？')}</h4>
          <p>{t('目标修订')} {restoring.revision} · {t('当前修订')} {currentRevision}</p>
          <p>{t('服务会重新核对当前约束，成功后生成新版本。')}</p>
          <PlanChangePreview before={currentPlan} after={restoring.plan} />
          <div className="negotiation-actions">
            <button type="button" className="button-secondary" disabled={disabled} onClick={() => setRestoring(null)}>{t('取消')}</button>
            <button type="button" className="button-primary" disabled={disabled} onClick={() => void run('revert', () => api.revertSharedPlan(token, tripId, currentRevision, restoring.revision), (shared) => { onShared(shared); setRestoring(null); setComparison(null) })}>{t('确认恢复')}</button>
          </div>
        </Confirmation>
      )}
    </section>
  )
}

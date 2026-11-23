import { GuidanceQuestion } from './features/trip/GuidanceQuestion'
import { TravelThinking } from './components/TravelThinking'
import { SkeletonRows } from './components/Skeleton'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { Link, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  MapPin,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  House,
  MessagesSquare,
  MoreHorizontal,
  Pin,
  ShieldCheck,
  Trash2,
  CheckCircle2,
  Compass,
  FileText,
  KeyRound,
  LockKeyhole,
  LogOut,
  Mail,
  Plus,
  Settings2,
  Sparkles,
  TriangleAlert,
  UserPlus,
  X,
} from 'lucide-react'
import type { PlanDraft, PlanningState, SharedPlan, Trip, User } from './domain'
import { ApiError, api } from './lib/api'
import { platform } from './platform/runtime'
import { saveTextFile } from './platform/save-file'
import { AdminConsole } from './features/admin/AdminConsole'
import { SettingsView } from './features/settings/SettingsView'
import { TripTools } from './features/trip/TripTools'
import { PlanDetail } from './features/trip/PlanDetail'
import { prefetchTripPlaces } from './features/trip/use-trip-map'
import { WorkbenchResizer } from './features/trip/WorkbenchResizer'
import { ColumnResizer } from './features/trip/ColumnResizer'
import { useWorkbenchWidth } from './features/trip/workbench-width'
import { LIST_DEFAULT, LIST_MAX, LIST_MIN, resetLayoutPrefs, useLayoutPrefs } from './features/trip/layout-prefs'
import { InviteDialog, type InviteRecord } from './features/shared/InviteDialog'
import { InvitePage } from './features/shared/InvitePage'
import { parseInviteToken } from './features/shared/invite-link'
import { type SharedSaveResult } from './features/shared/SharedPlanEditor'
import { SharedPlanPanel } from './features/shared/SharedPlanPanel'
import { NegotiationWorkspace } from './features/negotiation/NegotiationWorkspace'
import { MessageRecovery } from './features/chat/MessageRecovery'
import { useMessageComposer } from './features/chat/use-message-composer'
import { TripMembers } from './features/trip/TripMembers'
import { useTripContext } from './features/trip/use-trip-context'
import { TripSuccess } from './features/shared/TripSuccess'
import './features/shared/SharedPlan.css'
import { useProofAction } from './lib/use-proof-action'
import { PoWError } from './lib/pow'
import { getStoredLocale, translate as t } from './i18n'
import { formatClock, formatDate, formatDateInTimezone, formatDateRange, formatMoney } from './lib/format'
import { coverDestination } from './features/trip/map-locations'
import { MediaImage } from './features/trip/MediaImage'
import { loadTripCover } from './features/trip/trip-cover'
import { useLocale } from './LocaleProvider'
import { LanguageSelect } from './LanguageSelect'
import './App.css'
import './ui-theme.css'
import './features/auth/AuthScreen.css'
import './shell.css'
import './features/chat/PlanningExperience.css'

const SESSION_KEY = 'playpair.m1.session.v1'

function HomeCover({ cover, name }: { cover: { src: string }; name: string }) {
  const [failedSrc, setFailedSrc] = useState('')
  if (failedSrc === cover.src) return <span className="home-trip-cover home-trip-cover-fallback" role="img" aria-label={t('封面暂时无法加载')}><Compass size={22} /></span>
  return <img key={cover.src} className="home-trip-cover" src={cover.src} alt={name} onError={() => setFailedSrc(cover.src)} />
}

function sourceLabel(source?: string) {
  if (source === 'pixabay') return 'Pixabay'
  if (source === 'pexels') return 'Pexels'
  if (source === 'wikimedia') return t('维基共享资源')
  return source ?? ''
}

function errorText(error: unknown) {
  if (error instanceof PoWError) return error.message
  if (error instanceof ApiError) {
    if (error.code === 'network_error' || error.code === 'request_timeout') {
      return t('服务暂时无法连接，请稍后重试。')
    }
    return error.message
  }
  return t('操作未完成，请稍后再试。')
}

/** Owners keep the private M1 planning state; members only ever see the shared current plan. */
async function fetchTripState(token: string, tripId: string, userId: string) {
  const trip = await api.getTrip(token, tripId)
  if (trip.owner_id !== userId) return { trip, planning: null, shared: await api.getSharedPlan(token, tripId) }
  const planning = await api.getPlanning(token, tripId)
  const shared = planning.published ? await api.getSharedPlan(token, tripId) : null
  return { trip, planning, shared }
}

function App() {
  const { locale } = useLocale()
  const navigate = useNavigate()
  const location = useLocation()
  const navigationEpoch = useRef(0)
  useLayoutEffect(() => { navigationEpoch.current += 1 }, [location])
  const [initialToken] = useState(() => sessionStorage.getItem(SESSION_KEY))
  const sessionEpoch = useRef(0)
  const publishing = useRef(false)
  const [authReady, setAuthReady] = useState(() => !initialToken)
  const [token, setToken] = useState<string | null>(initialToken)
  const [sessionRestoreError, setSessionRestoreError] = useState('')
  const [user, setUser] = useState<User | null>(null)
  const [trips, setTrips] = useState<Trip[]>([])
  const [nextOffset, setNextOffset] = useState(0)
  const [hasMoreTrips, setHasMoreTrips] = useState(false)
  const [listBusy, setListBusy] = useState(false)
  const [listError, setListError] = useState('')
  const [creating, setCreating] = useState(false)
  const createDialogRef = useRef<HTMLElement | null>(null)
  const createDialogTriggerRef = useRef<HTMLElement | null>(null)
  const createInFlightRef = useRef(false)
  const [createIdea, setCreateIdea] = useState('')
  const [createBusy, setCreateBusy] = useState(false)
  const [createError, setCreateError] = useState('')
  const [selectedTrip, setSelectedTrip] = useState<Trip | null>(null)
  const [planning, setPlanning] = useState<PlanningState | null>(null)
  const [shared, setShared] = useState<SharedPlan | null>(null)
  const [planningTripId, setPlanningTripId] = useState<string | null>(null)
  const [planningError, setPlanningError] = useState('')
  const [planningErrorTripId, setPlanningErrorTripId] = useState<string | null>(null)
  const [toast, setToast] = useState('')
  const [success, setSuccess] = useState<{ type: 'published' | 'joined'; tripId: string; draft?: PlanDraft } | null>(null)
  const [aiDisabled, setAIDisabled] = useState(false)
  const [sharedBusy, setSharedBusy] = useState(false)
  const [layout, updateLayout] = useLayoutPrefs()
  const listCollapsed = layout.listCollapsed
  const [menuTripId, setMenuTripId] = useState<string | null>(null)
  const [removingTrip, setRemovingTrip] = useState<Trip | null>(null)
  const [removeBusy, setRemoveBusy] = useState(false)
  // Invitation tokens are shown once by the API, so they live only in memory for this session.
  const [invitations, setInvitations] = useState<Record<string, InviteRecord[]>>({})
  const [inviteReturn, setInviteReturn] = useState<string | null>(null)

  const openCreateDialog = (trigger: HTMLElement, idea?: string) => {
    createDialogTriggerRef.current = trigger
    setCreateError('')
    if (idea) setCreateIdea(idea)
    setCreating(true)
  }

  useEffect(() => {
    if (!creating) return
    const dialog = createDialogRef.current
    if (!dialog) return

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog.querySelector<HTMLElement>('textarea')?.focus()

    const trapFocus = (event: globalThis.KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (!createInFlightRef.current) setCreating(false)
        return
      }
      if (event.key !== 'Tab') return

      const focusable = [...dialog.querySelectorAll<HTMLElement>(
        'button:not(:disabled), textarea:not(:disabled), input:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])',
      )]
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    dialog.addEventListener('keydown', trapFocus)
    return () => {
      dialog.removeEventListener('keydown', trapFocus)
      document.body.style.overflow = previousOverflow
      const trigger = createDialogTriggerRef.current
      if (trigger?.isConnected) requestAnimationFrame(() => trigger.focus())
    }
  }, [creating])

  const clearSession = useCallback(() => {
    sessionEpoch.current += 1
    setListBusy(false)
    setListError('')
    setHasMoreTrips(false)
    setCreating(false)
    setToast('')
    setSuccess(null)
    sessionStorage.removeItem(SESSION_KEY)
    setToken(null)
    setAIDisabled(false)
    setUser(null)
    setTrips([])
    setSelectedTrip(null)
    setPlanning(null)
    setShared(null)
    setInvitations({})
    setSessionRestoreError('')
    navigate('/login', { replace: true })
  }, [navigate])

  const expireIfUnauthorized = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.status === 401) {
      clearSession()
      return true
    }
    return false
  }, [clearSession])

  const loadTrips = useCallback(async (sessionToken: string, append = false) => {
    const epoch = sessionEpoch.current
    const offset = append ? nextOffset : 0
    setListBusy(true)
    setListError('')
    try {
      const result = await api.listTrips(sessionToken, offset, 50)
      if (epoch !== sessionEpoch.current) return
      setTrips((current) => append ? [...current, ...result.trips] : result.trips)
      setNextOffset(offset + result.trips.length)
      setHasMoreTrips(result.trips.length === 50)
    } catch (error) {
      if (epoch !== sessionEpoch.current) return
      if (error instanceof ApiError && error.status === 401) {
        clearSession()
        return
      }
      setListError(errorText(error))
    } finally {
      if (epoch === sessionEpoch.current) setListBusy(false)
    }
  }, [clearSession, nextOffset])

  useEffect(() => {
    if (!initialToken) return
    let active = true
    void (async () => {
      try {
        const currentUser = await api.me(initialToken)
        if (!active) return
        setToken(initialToken)
        setUser(currentUser)
        try {
          const result = await api.listTrips(initialToken, 0, 50)
          if (!active) return
          setTrips(result.trips)
          setNextOffset(result.trips.length)
          setHasMoreTrips(result.trips.length === 50)
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) throw error
          if (active) setListError(errorText(error))
        }
      } catch (error) {
        if (active) {
          if (error instanceof ApiError && error.status === 401) {
            sessionStorage.removeItem(SESSION_KEY)
            setToken(null)
          } else {
            setToken(initialToken)
            setSessionRestoreError(errorText(error))
          }
        }
      } finally {
        if (active) setAuthReady(true)
      }
    })()

    return () => { active = false }
  }, [initialToken])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 4200)
    return () => clearTimeout(timer)
  }, [toast])

  const activeId = useMemo(() => {
    const match = location.pathname.match(/^\/trips\/([^/]+)/)
    return match ? decodeURIComponent(match[1]) : null
  }, [location.pathname])
  const section = activeId || location.pathname === '/chats' ? 'chat'
    : location.pathname === '/settings' ? 'settings'
    : location.pathname === '/admin' ? 'admin'
    : 'home'
  // The chat icon reopens the last chat instead of always landing on the list.
  // Scoped to the session token so a different account never inherits it.
  const [lastTrip, setLastTrip] = useState<{ token: string, id: string } | null>(null)
  if (activeId && token && (lastTrip?.id !== activeId || lastTrip.token !== token)) setLastTrip({ token, id: activeId })
  const lastTripId = lastTrip && lastTrip.token === token ? lastTrip.id : null
  const planningContext = useMemo(() => ({ token, activeId }), [token, activeId])
  const currentPlanningContextRef = useRef(planningContext)
  const [busyPlanningContext, setBusyPlanningContext] = useState<typeof planningContext | null>(null)
  const planningBusy = busyPlanningContext === planningContext
  const proofAction = useProofAction(planningContext)

  useLayoutEffect(() => {
    currentPlanningContextRef.current = planningContext
  }, [planningContext])

  function isCurrentPlanningContext() {
    return currentPlanningContextRef.current === planningContext
  }

  const userId = user?.id ?? null
  const inviteMatch = location.pathname.match(/^\/invite\/([^/]+)$/)
  const inviteToken = inviteMatch ? decodeURIComponent(inviteMatch[1]) : null
  const routeTrip = selectedTrip?.id === activeId ? selectedTrip : null
  const routePlanning = planningTripId === activeId ? planning : null
  const routeShared = planningTripId === activeId ? shared : null
  const routeError = planningErrorTripId === activeId ? planningError : ''
  const routeLoading = Boolean(activeId) && planningTripId !== activeId && planningErrorTripId !== activeId

  useEffect(() => {
    if (!token || !activeId || !userId) return

    let active = true
    void fetchTripState(token, activeId, userId)
      .then(({ trip, planning: state, shared: current }) => {
        if (!active) return
        setSelectedTrip(trip)
        setPlanning(state)
        setShared(current)
        setPlanningTripId(trip.id)
        setPlanningError('')
        setPlanningErrorTripId(null)
        setTrips((current) => current.map((item) => item.id === trip.id ? trip : item))
      })
      .catch((error: unknown) => {
        if (active) {
          if (!expireIfUnauthorized(error)) {
            setPlanningError(errorText(error))
            setPlanningErrorTripId(activeId)
          }
        }
      })

    return () => { active = false }
  }, [activeId, expireIfUnauthorized, token, userId])

  async function handleSignedIn(nextToken: string, nextUser: User) {
    sessionEpoch.current += 1
    const epoch = sessionEpoch.current
    sessionStorage.setItem(SESSION_KEY, nextToken)
    setToken(nextToken)
    setUser(nextUser)
    setSessionRestoreError('')
    await loadTrips(nextToken)
    if (epoch !== sessionEpoch.current) return
    navigate(inviteReturn ?? '/', { replace: true })
    setInviteReturn(null)
  }

  async function createTrip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || !createIdea.trim() || createInFlightRef.current) return
    createInFlightRef.current = true
    setCreateBusy(true)
    setCreateError('')
    try {
      const trip = await api.createTrip(token, { idea: createIdea.trim() })
      setTrips((current) => [trip, ...current])
      setCreateIdea('')
      setCreating(false)
      navigate(`/trips/${encodeURIComponent(trip.id)}`)
    } catch (error) {
      if (!expireIfUnauthorized(error)) setCreateError(errorText(error))
    } finally {
      createInFlightRef.current = false
      setCreateBusy(false)
    }
  }

  async function loadMoreTrips() {
    if (token) await loadTrips(token, true)
  }

  useEffect(() => {
    if (!menuTripId) return
    const close = () => setMenuTripId(null)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [menuTripId])

  async function toggleTripPin(trip: Trip) {
    if (!token) return
    setMenuTripId(null)
    try {
      if (trip.pinned) await api.unpinTrip(token, trip.id)
      else await api.pinTrip(token, trip.id)
      await loadTrips(token)
      setToast(t(trip.pinned ? '已取消置顶。' : '已置顶到列表顶部。'))
    } catch (error) {
      if (!expireIfUnauthorized(error)) setToast(errorText(error))
    }
  }

  function askRemoveTrip(trip: Trip) {
    setMenuTripId(null)
    setRemovingTrip(trip)
  }

  async function removeTripNow() {
    if (!token || !removingTrip || removeBusy) return
    setRemoveBusy(true)
    try {
      const result = await api.removeTrip(token, removingTrip.id)
      const remaining = trips.filter((item) => item.id !== removingTrip.id)
      setTrips(remaining)
      const removedCurrent = activeId === removingTrip.id
      setRemovingTrip(null)
      if (removedCurrent) navigate(remaining[0] ? `/trips/${encodeURIComponent(remaining[0].id)}` : '/chats')
      setToast(t(result.removed === 'trip' ? '行程已删除。' : '已退出这次行程。'))
    } catch (error) {
      if (!expireIfUnauthorized(error)) setToast(errorText(error))
    } finally {
      setRemoveBusy(false)
    }
  }

  async function logout() {
    if (token) {
      try { await api.logout(token) } catch { /* Clear the local session even when the service is unavailable. */ }
    }
    clearSession()
  }

  async function refreshPlanning() {
    if (!token || !activeId || !userId) return
    setBusyPlanningContext(planningContext)
    setPlanningError('')
    try {
      const { trip, planning: state, shared: current } = await fetchTripState(token, activeId, userId)
      if (!isCurrentPlanningContext()) return
      setSelectedTrip(trip)
      setTrips((current) => current.map((item) => item.id === trip.id ? trip : item))
      setPlanning(state)
      setShared(current)
      setPlanningTripId(trip.id)
      setPlanningError('')
      setPlanningErrorTripId(null)
    } catch (error) {
      if (!isCurrentPlanningContext()) return
      if (!expireIfUnauthorized(error)) {
        setPlanningError(errorText(error))
        setPlanningErrorTripId(activeId)
      }
    } finally {
      setBusyPlanningContext((current) => current === planningContext ? null : current)
    }
  }

  async function sendMessage(message: string): Promise<boolean> {
    if (!token || !selectedTrip || !planning || selectedTrip.id !== activeId || planningTripId !== activeId || planningBusy) return false
    setBusyPlanningContext(planningContext)
    setPlanningError('')
    try {
      const state = await proofAction.run('ai_discussion', (pow) => api.discuss(token, selectedTrip.id, { revision: planning.revision, message, ...(pow ? { pow } : {}) }), token)
      if (!isCurrentPlanningContext()) return false
      setAIDisabled(false)
      setPlanning(state)
      setPlanningTripId(selectedTrip.id)
      setSelectedTrip((current) => current?.id === selectedTrip.id ? { ...current, revision: state.revision, updated_at: new Date().toISOString() } : current)
      setTrips((current) => current.map((trip) => trip.id === selectedTrip.id ? { ...trip, revision: state.revision } : trip))
      return true
    } catch (error) {
      if (!isCurrentPlanningContext()) return false
      if (error instanceof ApiError && error.code === 'ai_disabled') setAIDisabled(true)
      if (expireIfUnauthorized(error)) {
        return false
      } else if (error instanceof ApiError && error.status === 503 && error.inputSaved) {
        try {
          const { trip, planning: state, shared: current } = await fetchTripState(token, selectedTrip.id, user!.id)
          if (!isCurrentPlanningContext()) return false
          setSelectedTrip(trip)
          setPlanning(state)
          setShared(current)
          setPlanningTripId(trip.id)
          setPlanningError('')
          setPlanningErrorTripId(null)
          setTrips((current) => current.map((item) => item.id === trip.id ? trip : item))
          setToast(t('这条消息已经保存，AI 暂时没有返回。请看一下最新进度，再决定下一步。'))
        } catch {
          if (!isCurrentPlanningContext()) return false
          setPlanningError(t('这条消息已保存，但暂时无法刷新规划。重新载入页面可查看最新状态；不要再次发送同一句话。'))
          setPlanningErrorTripId(selectedTrip.id)
        }
        return true
      } else if (error instanceof ApiError && error.status === 409) {
        await refreshPlanning()
        if (!isCurrentPlanningContext()) return false
        setToast(t('计划已更新，已载入最新修订。请检查后继续。'))
        return false
      } else {
        setPlanningError(errorText(error))
        setPlanningErrorTripId(selectedTrip.id)
        return false
      }
    } finally {
      setBusyPlanningContext((current) => current === planningContext ? null : current)
    }
  }

  async function confirmTodos(ids: string[]) {
    if (!token || !selectedTrip || !planning || selectedTrip.id !== activeId || planningTripId !== activeId || planningBusy) return
    setBusyPlanningContext(planningContext)
    setPlanningError('')
    try {
      const state = await api.confirmAssumptions(token, selectedTrip.id, { revision: planning.revision, assumption_ids: ids })
      if (!isCurrentPlanningContext()) return
      setPlanning(state)
      setPlanningTripId(selectedTrip.id)
      setSelectedTrip((trip) => trip?.id === selectedTrip.id ? { ...trip, revision: state.revision } : trip)
      setTrips((current) => current.map((trip) => trip.id === selectedTrip.id ? { ...trip, revision: state.revision } : trip))
    } catch (error) {
      if (!isCurrentPlanningContext()) return
      if (expireIfUnauthorized(error)) {
        return
      } else if (error instanceof ApiError && error.status === 409) {
        await refreshPlanning()
        if (!isCurrentPlanningContext()) return
        setToast(t('规划版本已变化，已刷新确认状态。'))
      } else setPlanningError(errorText(error))
      if (!(error instanceof ApiError && error.status === 409)) setPlanningErrorTripId(selectedTrip.id)
    } finally {
      setBusyPlanningContext((current) => current === planningContext ? null : current)
    }
  }

  async function publishPlan() {
    if (!token || !selectedTrip || !planning || selectedTrip.id !== activeId || planningTripId !== activeId || planningBusy || publishing.current) return
    publishing.current = true
    setBusyPlanningContext(planningContext)
    setPlanningError('')
    try {
      const published = await api.publish(token, selectedTrip.id, { revision: planning.revision })
      if (!isCurrentPlanningContext()) return
      setPlanning((current) => current ? { ...current, published } : current)
      setSuccess({ type: 'published', tripId: selectedTrip.id, draft: published.plan })
      setToast('')
      await refreshPlanning()
      if (!isCurrentPlanningContext()) return
    } catch (error) {
      if (!isCurrentPlanningContext()) return
      if (expireIfUnauthorized(error)) {
        return
      } else if (error instanceof ApiError && error.status === 409) {
        await refreshPlanning()
        if (!isCurrentPlanningContext()) return
        setToast(t('计划状态有变化，已刷新。确认内容后再试一次。'))
      } else if (error instanceof ApiError && error.status === 422) {
        await refreshPlanning()
        if (!isCurrentPlanningContext()) return
        setPlanningError(t('计划还未达到发布条件。请检查发布前待办和计划信息。'))
        setPlanningErrorTripId(selectedTrip.id)
      } else {
        setPlanningError(errorText(error))
        setPlanningErrorTripId(selectedTrip.id)
      }
    } finally {
      publishing.current = false
      setBusyPlanningContext((current) => current === planningContext ? null : current)
    }
  }

  async function saveSharedPlan(revision: number, plan: PlanDraft, confirmed: string[]): Promise<SharedSaveResult> {
    if (!token || !selectedTrip || selectedTrip.id !== activeId || sharedBusy) return { ok: false }
    const tripId = selectedTrip.id
    setSharedBusy(true)
    try {
      const saved = await api.saveSharedPlan(token, tripId, { revision, plan, confirmed_assumptions: confirmed })
      if (!isCurrentPlanningContext()) return { ok: false }
      setShared(saved)
      setSelectedTrip((trip) => trip?.id === tripId ? { ...trip, revision: saved.revision } : trip)
      setTrips((current) => current.map((trip) => trip.id === tripId ? { ...trip, revision: saved.revision } : trip))
      setToast(t(`已保存为修订 ${saved.revision}。`))
      return { ok: true }
    } catch (error) {
      if (expireIfUnauthorized(error)) return { ok: false }
      if (error instanceof ApiError && error.status === 409) {
        try {
          const latest = await api.getSharedPlan(token, tripId)
          if (!isCurrentPlanningContext()) return { ok: false }
          setShared(latest)
          // A newer revision makes the editor show the conflict; otherwise a required task still needs attention.
          return { ok: false, message: latest.revision === revision ? '保存没有成功：还有发布前待办未处理。请刷新后再试。' : '' }
        } catch (cause) {
          if (expireIfUnauthorized(cause)) return { ok: false }
          return { ok: false, message: '计划刚刚被其他成员修改，但暂时无法载入最新版本。你的修改还在，请稍后再试。' }
        }
      }
      if (error instanceof ApiError && error.status === 422) return { ok: false, message: '服务没有接受这次修改。请检查是否放宽了原有的日期、预算或必去地点，或删除了已记录的需要。' }
      if (error instanceof ApiError && error.status === 404) return { ok: false, message: '你已经无法访问这次出行。' }
      return { ok: false, message: errorText(error) }
    } finally {
      setSharedBusy(false)
    }
  }

  function handleSharedPlanChanged(next: SharedPlan) {
    if (!isCurrentPlanningContext() || next.trip_id !== activeId) return
    setShared((current) => current?.trip_id === next.trip_id && current.revision > next.revision ? current : next)
    setSelectedTrip((trip) => trip?.id === next.trip_id ? { ...trip, revision: Math.max(trip.revision, next.revision) } : trip)
    setTrips((current) => current.map((trip) => trip.id === next.trip_id ? { ...trip, revision: Math.max(trip.revision, next.revision) } : trip))
  }

  async function createInvitation(tripId: string) {
    if (!token) return ''
    const epoch = sessionEpoch.current
    try {
      const created = await api.createInvitation(token, tripId)
      if (epoch !== sessionEpoch.current) return ''
      setInvitations((current) => ({ ...current, [tripId]: [{ ...created, revoked: false }, ...(current[tripId] ?? [])] }))
      return ''
    } catch (error) {
      if (epoch !== sessionEpoch.current) return ''
      if (expireIfUnauthorized(error)) return ''
      if (error instanceof ApiError && error.status === 409) return '初步方案发布后才能邀请朋友。'
      return errorText(error)
    }
  }

  async function revokeInvitation(tripId: string, invitation: InviteRecord) {
    if (!token) return ''
    const epoch = sessionEpoch.current
    try {
      await api.revokeInvitation(token, tripId, invitation.id)
      if (epoch !== sessionEpoch.current) return ''
      setInvitations((current) => ({ ...current, [tripId]: (current[tripId] ?? []).map((item) => item.id === invitation.id ? { ...item, revoked: true } : item) }))
      setToast(t('行程邀请已撤销，已加入的成员不受影响。'))
      return ''
    } catch (error) {
      if (epoch !== sessionEpoch.current) return ''
      if (expireIfUnauthorized(error)) return ''
      return errorText(error)
    }
  }

  async function acceptInvitation(invitationToken: string, invitedPlan: PlanDraft) {
    if (!token) return ''
    const epoch = sessionEpoch.current
    const navigation = navigationEpoch.current
    const active = () => epoch === sessionEpoch.current && navigation === navigationEpoch.current
    try {
      const { trip_id: tripId } = await api.acceptInvitation(token, invitationToken)
      if (!active()) return ''
      await loadTrips(token)
      if (!active()) return ''
      navigate(`/trips/${encodeURIComponent(tripId)}`)
      setSuccess({ type: 'joined', tripId, draft: invitedPlan })
      setToast('')
      return ''
    } catch (error) {
      if (!active()) return ''
      if (error instanceof ApiError && error.status === 401) {
        setInviteReturn(location.pathname)
        clearSession()
        return ''
      }
      if (error instanceof ApiError && error.status === 404) return '这条行程邀请无效、已过期或已被撤销。请向发起人要一条新的。'
      return errorText(error)
    }
  }

  const knownTrip = (tripId: string) => {
    const trip = trips.find((item) => item.id === tripId)
    return trip && user ? { ...trip, owned: trip.owner_id === user.id } : null
  }

  if (!authReady) return <div className="boot-screen" aria-label={t("正在恢复登录状态")}><span className="loader" /></div>

  return (
    <>
      {(!token || !user) && inviteToken ? (
        <div className="invite-standalone" lang={locale}>
          <div className="invite-standalone-bar"><span className="brand"><span className="brand-mark"><Compass size={19} strokeWidth={2.2} /></span><span>Play Pair</span></span><LanguageSelect /></div>
          <InvitePage key={inviteToken} invitationToken={inviteToken} signedIn={false} knownTrip={() => null} onSignIn={() => { setInviteReturn(location.pathname); navigate('/login') }} onAccept={async () => ''} onOpen={() => undefined} />
        </div>
      ) : !token || !user ? (
        <AuthScreen initialError={sessionRestoreError} notice={inviteReturn ? t('登录后会回到行程邀请，确认后再加入。') : ''} onSignedIn={handleSignedIn} />
      ) : (
        <div className={`app-frame section-${section} ${location.pathname === '/chats' ? 'chat-index' : ''} ${listCollapsed ? 'list-collapsed' : ''}`} style={{ '--list-width': `${layout.listWidth}px` } as CSSProperties} inert={creating}>
          <header className="taskbar">
            <Link to="/" className="brand taskbar-brand" aria-label={t("Play Pair 首页")}>
              <span className="brand-mark"><Compass size={18} strokeWidth={2.2} /></span>
              <span>Play Pair</span>
            </Link>
            <nav className="taskbar-nav" aria-label={t("主导航")}>
              <Link to="/" className={`taskbar-tab ${section === 'home' ? 'active' : ''}`} aria-label={t("首页")} title={t("首页")} aria-current={section === 'home' ? 'page' : undefined}><House size={18} /><span>{t("首页")}</span></Link>
              <Link to={section !== 'chat' && lastTripId ? `/trips/${encodeURIComponent(lastTripId)}` : '/chats'} className={`taskbar-tab ${section === 'chat' ? 'active' : ''}`} aria-label={t("聊天")} title={t("聊天")} aria-current={section === 'chat' ? 'page' : undefined}><MessagesSquare size={18} /><span>{t("聊天")}</span></Link>
              <Link to="/settings" className={`taskbar-tab ${section === 'settings' ? 'active' : ''}`} aria-label={t("设置")} title={t("设置")} aria-current={section === 'settings' ? 'page' : undefined}><Settings2 size={18} /><span>{t("设置")}</span></Link>
            </nav>
            <div className="taskbar-tools">
              {user.role === 'admin' && <Link to="/admin" className={`taskbar-icon taskbar-admin ${section === 'admin' ? 'active' : ''}`} aria-label={t("管理控制台")} title={t("管理控制台")} aria-current={section === 'admin' ? 'page' : undefined}><ShieldCheck size={18} /></Link>}
              <LanguageSelect className="taskbar-language" />
              <span className="account-avatar taskbar-avatar" title={user.email} aria-hidden="true">{user.email.slice(0, 1).toUpperCase()}</span>
              <button className="taskbar-icon" aria-label={t("退出登录")} title={t("退出登录")} onClick={() => void logout()}>
                <LogOut size={17} />
              </button>
            </div>
          </header>

          <div className="app-body">
          {section === 'chat' && <button type="button" className="chat-list-toggle" aria-controls="chat-list" aria-expanded={!listCollapsed} aria-label={listCollapsed ? t('展开群聊列表') : t('收起群聊列表')} title={listCollapsed ? t('展开群聊列表') : t('收起群聊列表')} onClick={() => updateLayout({ listCollapsed: !listCollapsed })}>{listCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}</button>}
          {section === 'chat' && (
          <aside className="sidebar chat-list" id="chat-list" inert={listCollapsed} aria-hidden={listCollapsed || undefined}>
            <div className="chat-list-head"><h2>{t("我的群聊")}</h2><span>{trips.length}</span><button type="button" className="chat-list-refresh" aria-label={t('刷新列表')} title={t('刷新列表')} disabled={listBusy} onClick={() => void loadTrips(token)}><RefreshCw size={14} /></button></div>
            <nav className="trip-nav" aria-label={t("我的群聊")}>
              {listBusy && trips.length === 0 && <SkeletonRows rows={4} variant="chat" label={t('正在载入群聊列表…')} />}
              {trips.map((trip, index) => {
                const name = trip.title || trip.idea
                return <div className={`chat-row-wrap ${activeId === trip.id ? 'active' : ''}`} key={trip.id}>
                  <Link
                    to={`/trips/${encodeURIComponent(trip.id)}`}
                    className={`chat-row ${activeId === trip.id ? 'active' : ''}`}
                    aria-current={activeId === trip.id ? 'page' : undefined}
                  >
                    <span className={`chat-avatar tint-${index % 4}`} aria-hidden="true">{Array.from(name.trim())[0] ?? '#'}</span>
                    <span className="chat-row-copy">
                      <span className="chat-row-top"><strong>{name}</strong><time dateTime={trip.updated_at}>{formatDate(trip.updated_at)}</time></span>
                      <small>{trip.owner_id === user.id ? t('我发起的') : t('已加入')}{trip.pinned ? ` · ${t('已置顶')}` : ''}</small>
                    </span>
                  </Link>
                  <button type="button" className="chat-more" aria-label={`${t('会话操作')} · ${name}`} aria-haspopup="menu" aria-expanded={menuTripId === trip.id} onClick={(event) => { event.preventDefault(); event.stopPropagation(); setMenuTripId((current) => current === trip.id ? null : trip.id) }}><MoreHorizontal size={16} /></button>
                  {menuTripId === trip.id && <div className="chat-menu" role="menu" aria-label={`${t('会话操作')} · ${name}`} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === 'Escape') setMenuTripId(null) }}>
                    <button type="button" role="menuitem" onClick={() => void toggleTripPin(trip)}><Pin size={14} />{trip.pinned ? t('取消置顶') : t('置顶')}</button>
                    <button type="button" role="menuitem" className="danger" onClick={() => askRemoveTrip(trip)}><Trash2 size={14} />{trip.owner_id === user.id ? t('删除行程') : t('退出行程')}</button>
                  </div>}
                </div>
              })}
            </nav>
            {hasMoreTrips && (
              <button className="quiet-link more-trips" disabled={listBusy} onClick={() => void loadMoreTrips()}>
                {listBusy ? t('载入中…') : t('载入更早的出行')}
              </button>
            )}
            {listError && <p className="sidebar-error" role="alert">{t(listError)}</p>}
          </aside>
          )}
          {section === 'chat' && !listCollapsed && <ColumnResizer value={layout.listWidth} min={LIST_MIN} max={LIST_MAX} defaultValue={LIST_DEFAULT} onChange={(listWidth) => updateLayout({ listWidth })} label={t('调整会话列表宽度')} axis="left" className="list-resizer" />}

          <main className="main-area" lang={locale}>
            <Routes>
              <Route path="/settings" element={<SettingsView user={user} onLogout={() => void logout()} onResetLayout={() => { resetLayoutPrefs(); window.location.reload() }} />} />
              <Route path="/admin" element={user.role === 'admin'
                ? <AdminConsole key={token} token={token} onUnauthorized={clearSession} onAIConfigChange={(enabled) => setAIDisabled(!enabled)} />
                : <section className="home-view"><h1>{t("没有管理员权限")}</h1><p>{t("此页面仅对管理员开放。")}</p><Link className="text-action" to="/">{t("返回我的出行")}</Link></section>} />
              <Route path="/" element={(
                <HomeView
                  email={user.email}
                  userId={user.id}
                  token={token}
                  trips={trips}
                  listBusy={listBusy}
                  hasMoreTrips={hasMoreTrips}
                  onLoadMore={loadMoreTrips}
                  onJoin={(invitation) => navigate(`/invite/${encodeURIComponent(invitation)}`)}
                  onCreate={openCreateDialog}
                  onOpenTrip={(id) => navigate(`/trips/${encodeURIComponent(id)}`)}
                />
              )} />
              <Route path="/invite/:token" element={inviteToken ? (
                <InvitePage
                  key={inviteToken}
                  invitationToken={inviteToken}
                  signedIn
                  knownTrip={knownTrip}
                  onSignIn={() => undefined}
                  onAccept={(preview) => acceptInvitation(inviteToken, preview.version.plan)}
                  onOpen={(tripId) => navigate(`/trips/${encodeURIComponent(tripId)}`)}
                />
              ) : null} />
              <Route path="/chats" element={(
                <section className="home-view chats-empty">
                  <MessagesSquare size={28} />
                  <h1>{trips.length ? t('选择一个群聊') : t('还没有群聊')}</h1>
                  <p>{trips.length ? t('从左侧列表打开一个群聊，继续和大家讨论。') : t('在首页创建群聊，或通过朋友的邀请加入。')}</p>
                  {!trips.length && <Link className="text-action" to="/">{t('去首页创建或加入群聊')}<ArrowRight size={16} /></Link>}
                </section>
              )} />
              <Route path="/trips/:tripId" element={(
                <TripView
                  key={`${token}:${activeId ?? 'trip'}`}
                  token={token}
                  trip={routeTrip}
                  planning={routePlanning}
                  shared={routeShared}
                  userId={user.id}
                  toolsCollapsed={layout.toolsCollapsed}
                  onToggleTools={() => updateLayout({ toolsCollapsed: !layout.toolsCollapsed })}
                  selfInitial={user.email.slice(0, 1).toUpperCase()}
                  sharedBusy={sharedBusy}
                  onSaveShared={saveSharedPlan}
                  onSharedPlanChanged={handleSharedPlanChanged}
                  onUnauthorized={clearSession}
                  invitations={activeId ? invitations[activeId] ?? [] : []}
                  onCreateInvitation={() => activeId ? createInvitation(activeId) : Promise.resolve('')}
                  onRevokeInvitation={(invitation) => activeId ? revokeInvitation(activeId, invitation) : Promise.resolve('')}
                  loading={planningBusy || routeLoading}
                  error={routeError}
                  onRefresh={() => void refreshPlanning()}
                  onSend={sendMessage}
                  onConfirm={(ids) => void confirmTodos(ids)}
                  onPublish={() => void publishPlan()}
                  onToast={setToast}
                  aiDisabled={aiDisabled}
                  solving={proofAction.solving}
                  onCancelProof={proofAction.cancel}
                />
              )} />
              <Route path="*" element={<HomeView email={user.email} userId={user.id} token={token} trips={trips} listBusy={listBusy} hasMoreTrips={hasMoreTrips} onLoadMore={loadMoreTrips} onJoin={(invitation) => navigate(`/invite/${encodeURIComponent(invitation)}`)} onCreate={openCreateDialog} onOpenTrip={(id) => navigate(`/trips/${encodeURIComponent(id)}`)} />} />
            </Routes>
          </main>
          </div>
        </div>
      )}

      {token && success && <TripSuccess type={success.type} draft={success.draft} onContinue={() => { const tripId = success.tripId; setSuccess(null); navigate(`/trips/${encodeURIComponent(tripId)}`) }} onClose={() => setSuccess(null)} />}

      {creating && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !createInFlightRef.current) setCreating(false) }}>
          <section ref={createDialogRef} className="create-dialog" role="dialog" aria-modal="true" aria-busy={createBusy} aria-labelledby="create-title" aria-describedby="create-description">
            <div className="dialog-heading">
              <div>
                <span className="eyebrow">{t("开始一个计划")}</span>
                <h2 id="create-title">{t("创建群聊")}</h2>
              </div>
              <button className="icon-button subtle" aria-label={t("关闭")} disabled={createBusy} onClick={() => setCreating(false)}><X size={19} /></button>
            </div>
            <p id="create-description" className="dialog-copy">{t("创建出行讨论，和 AI 一起完善计划。")}</p>
            <form onSubmit={(event) => void createTrip(event)}>
              <label className="field-label" htmlFor="trip-idea">{t("群聊主题")}</label>
              <textarea
                id="trip-idea"
                autoFocus
                rows={4}
                maxLength={4000}
                value={createIdea}
                disabled={createBusy}
                onChange={(event) => setCreateIdea(event.target.value)}
                placeholder={t("例如：周末去杭州走走，大家一起商量时间和安排。")}
              />
              <div className="field-meta"><span>{t("先从一个想法开始")}</span><span>{createIdea.length}/4000</span></div>
              {createError && <p className="form-error" role="alert">{t(createError)}</p>}
              <div className="dialog-actions">
                <button type="button" className="button-secondary" disabled={createBusy} onClick={() => setCreating(false)}>{t("取消")}</button>
                <button type="submit" className="button-primary" disabled={!createIdea.trim() || createBusy}>
                  {createBusy ? t('创建中…') : t('创建群聊')} <ArrowRight size={16} />
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {removingTrip && <RemoveTripDialog trip={removingTrip} isOwner={removingTrip.owner_id === user?.id} busy={removeBusy} onCancel={() => { if (!removeBusy) setRemovingTrip(null) }} onConfirm={() => void removeTripNow()} />}
      {toast && <div className="toast" role="status"><CheckCircle2 size={17} />{t(toast)}</div>}
    </>
  )
}

function AuthScreen({ onSignedIn, initialError, notice }: { onSignedIn: (token: string, user: User) => Promise<void>; initialError: string; notice: string }) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [registrationCode, setRegistrationCode] = useState('')
  const proofAction = useProofAction(mode)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(initialError)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (mode === 'register') {
      const bytes = new TextEncoder().encode(password).length
      if (bytes < 12 || bytes > 72) {
        setError(t('新密码长度需要为 12–72 个 UTF-8 字节。'))
        return
      }
    }
    setBusy(true)
    let registered = false
    try {
      if (mode === 'register') {
        await proofAction.run('registration', (pow) => api.register({ email: email.trim(), password, registration_code: registrationCode.trim(), ...(pow ? { pow } : {}) }))
        registered = true
        setRegistrationCode('')
        setMode('login')
      }
      const session = await api.login({ email: email.trim(), password })
      await onSignedIn(session.token, session.user)
    } catch (cause) {
      setError(registered ? `${t('账号已创建，请直接登录。')}${errorText(cause)}` : cause instanceof ApiError && cause.status === 401 ? t('邮箱或密码不正确。') : errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  const switchMode = (next: 'login' | 'register') => {
    if (next === mode || busy) return
    setMode(next)
    setError('')
  }

  return (
    <div className="auth-page">
      <div className="auth-scenery" aria-hidden="true">
        <span className="auth-sun" />
        <span className="auth-cloud auth-cloud-a" />
        <span className="auth-cloud auth-cloud-b" />
        <span className="auth-hill auth-hill-far" />
        <span className="auth-hill auth-hill-mid" />
        <span className="auth-hill auth-hill-near" />
        <svg className="auth-route" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice">
          <path d="M60 690 C 240 600, 300 720, 470 640 S 760 470, 930 540 S 1120 470, 1180 380" />
        </svg>
        <span className="auth-pin auth-pin-a" />
        <span className="auth-pin auth-pin-b" />
        <span className="auth-pin auth-pin-c" />
      </div>
      <div className="auth-toolbar">
        <LanguageSelect className="auth-language-select" />
      </div>
      <main className="auth-window">
        <header className="auth-header">
          <span className="auth-app-icon" aria-hidden="true"><Compass size={30} strokeWidth={2.1} /></span>
          <h1>Play Pair</h1>
          <p>{mode === 'login' ? t('登录以继续你的出行计划') : t('使用注册码创建账号')}</p>
          {notice && <p className="auth-notice" role="status">{notice}</p>}
        </header>

        <div className="auth-segmented" role="tablist" aria-label={t('账号操作')} onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          const next = mode === 'login' ? 'register' : 'login'
          switchMode(next)
          document.getElementById(`auth-tab-${next}`)?.focus()
        }}>
          <button type="button" role="tab" id="auth-tab-login" aria-selected={mode === 'login'} aria-controls="auth-form" tabIndex={mode === 'login' ? 0 : -1} disabled={busy} onClick={() => switchMode('login')}>{t('登录')}</button>
          <button type="button" role="tab" id="auth-tab-register" aria-selected={mode === 'register'} aria-controls="auth-form" tabIndex={mode === 'register' ? 0 : -1} disabled={busy} onClick={() => switchMode('register')}>{t('注册账号')}</button>
        </div>

        <form id="auth-form" className="auth-form" role="tabpanel" aria-labelledby={mode === 'login' ? 'auth-tab-login' : 'auth-tab-register'} onSubmit={(event) => void submit(event)}>
          <div className="auth-fields">
            <div className="auth-field">
              <Mail size={16} aria-hidden="true" />
              <label className="sr-only" htmlFor="email">{t("邮箱")}</label>
              <input disabled={busy} id="email" type="email" autoComplete="email" required placeholder={t('邮箱')} value={email} onChange={(event) => setEmail(event.target.value)} />
            </div>
            <div className="auth-field">
              <LockKeyhole size={16} aria-hidden="true" />
              <label className="sr-only" htmlFor="password">{t("密码")}</label>
              <input disabled={busy} id="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required placeholder={t('密码')} aria-describedby={mode === 'register' ? 'password-hint' : undefined} value={password} onChange={(event) => setPassword(event.target.value)} />
            </div>
            {mode === 'register' && <div className="auth-field">
              <KeyRound size={16} aria-hidden="true" />
              <label className="sr-only" htmlFor="registration-code">{t("注册码")}</label>
              <input id="registration-code" autoComplete="off" maxLength={256} required placeholder={t('注册码')} aria-describedby="registration-code-hint" value={registrationCode} disabled={busy} onChange={(event) => setRegistrationCode(event.target.value)} />
            </div>}
          </div>
          {mode === 'register' && <ul className="auth-hints">
            <li id="password-hint">{t("注册密码需要 12–72 个 UTF-8 字节。")}</li>
            <li id="registration-code-hint">{t("使用管理员提供的一次性注册码创建账号。")}</li>
          </ul>}
          {proofAction.solving && <div className="proof-progress" role="status"><span className="loader" />{t("安全校验进行中，页面仍可操作。")}<button type="button" className="quiet-link" onClick={proofAction.cancel}>{t("取消校验")}</button></div>}
          {error && <p className="form-error" role="alert">{t(error)}</p>}
          <button className="button-primary auth-submit" type="submit" disabled={busy}>
            {busy ? t('请稍等…') : mode === 'login' ? t('登录') : t('注册并开始')}
          </button>
        </form>
      </main>

      <footer className="auth-footer">
        {platform.isDesktop ? t('登录状态只在本次打开应用期间保留，不保存密码。') : t('登录令牌只保存在当前浏览器会话中，不保存密码。')}
      </footer>
    </div>
  )
}

function HomeView({
  email,
  userId,
  token,
  trips,
  listBusy,
  hasMoreTrips,
  onLoadMore,
  onJoin,
  onCreate,
  onOpenTrip,
}: {
  email: string
  userId: string
  token: string
  trips: Trip[]
  listBusy: boolean
  hasMoreTrips: boolean
  onLoadMore: () => Promise<void>
  onJoin: (invitationToken: string) => void
  onCreate: (trigger: HTMLElement, idea?: string) => void
  onOpenTrip: (tripId: string) => void
}) {
  const [idea, setIdea] = useState('')
  const [joinText, setJoinText] = useState('')
  const [joinError, setJoinError] = useState('')
  function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const invitation = parseInviteToken(joinText)
    if (!invitation) {
      setJoinError(t('没有识别出行程邀请，请粘贴完整的邀请码或邀请链接。'))
      return
    }
    setJoinError('')
    onJoin(invitation)
  }
  return (
    <section className="home-view">
      <div className="home-intro">
        <div className="home-intro-content">
          <span className="eyebrow">A LITTLE IDEA, A NEW JOURNEY</span>
          <h1>{t("下一站，去哪里？")}</h1>
          <p>{t("是寻访街巷里的惊喜，还是向着星辰与深渊？")}</p>
          <form className="home-idea-form" onSubmit={(event) => { event.preventDefault(); onCreate(event.currentTarget.querySelector('button')!, idea.trim() || undefined) }}>
            <input aria-label={t("旅行想法")} value={idea} onChange={(event) => setIdea(event.target.value)} maxLength={4000} placeholder={t("想去哪里 / 玩几天 / 预算多少，告诉我你的想法")} />
            <button type="submit" aria-label={t("开始规划")}><ArrowRight size={18} /></button>
          </form>
          <div className="home-inspiration" aria-label={t("出行灵感")}>
            {['周末出逃', '城市漫游', '人文探索', '山海之间'].map((hint) => <button type="button" key={hint} onClick={() => setIdea(t(hint))}>{t(hint)}</button>)}
          </div>
        </div>
      </div>
      <section className="home-trips" aria-labelledby="home-trips-title">
        <div className="home-trips-head">
          <div><span className="eyebrow">MY TRIPS</span><h2 id="home-trips-title">{t('我的行程')}</h2><p>{t('从上次离开的地方继续。')}</p></div>
          {trips.length > 0 && <span className="home-trips-count">{trips.length}</span>}
        </div>
        {trips.length === 0 ? (listBusy ? <SkeletonRows rows={3} label={t('正在载入行程列表…')} /> : <div className="home-trips-empty">
          <Compass size={22} />
          <p>{t('还没有行程。先从一个想法开始。')}</p>
          <button type="button" className="button-primary" onClick={(event) => onCreate(event.currentTarget)}>{t('创建群聊')}</button>
        </div>) : <div className="home-trip-grid">
          {trips.map((trip) => {
            const name = trip.title || trip.idea
            const destinations = trip.destinations ?? []
            const status = trip.status === 'published' ? t('已发布') : trip.status === 'draft' ? t('草稿') : t('未开始')
            const dates = trip.start_date ? formatDateRange(trip.start_date, trip.end_date) : t('日期待定')
            const localCover = loadTripCover(trip.id)
            const backendCover = trip.cover_url ? {
              src: api.assetUrl(trip.cover_url), sourceName: trip.cover_source_name ?? '',
              sourceUrl: trip.cover_source_url ?? '', author: trip.cover_author ?? '',
            } : null
            const autoCover = trip.auto_cover_url ? {
              src: api.assetUrl(trip.auto_cover_url), sourceName: sourceLabel(trip.auto_cover_source),
              sourceUrl: trip.auto_cover_source_page_url ?? '', author: trip.auto_cover_author ?? '',
            } : null
            const cover = backendCover ?? (localCover ? { src: localCover.dataUrl, sourceName: localCover.sourceName, sourceUrl: localCover.sourceUrl, author: localCover.author } : null) ?? autoCover
            return <article className="home-trip-card" key={trip.id}>
              <button type="button" className="home-trip-cover-button" aria-label={`${t('打开行程')} · ${name}`} onClick={() => onOpenTrip(trip.id)}>
                {cover ? <HomeCover cover={cover} name={name} /> : <MediaImage token={token} tripId={trip.id} subjectKey="cover" query={coverDestination(destinations, name) || name} kind="destination" alt={name} className="home-trip-cover" showSource={false} destinations={destinations} />}
                <span className="home-trip-status">{status}</span>
              </button>
              <div className="home-trip-body">
                <strong>{name}</strong>
                <small>{[destinations.slice(0, 2).join('、'), dates].filter(Boolean).join(' · ')}</small>
                {cover && (cover.sourceUrl
                  ? <a className="home-trip-source" href={cover.sourceUrl} target="_blank" rel="noreferrer">{t('行程封面')}：{cover.sourceName}{cover.author ? ` · ${cover.author}` : ''}</a>
                  : <span className="home-trip-source">{t('行程封面')}：{cover.sourceName}{cover.author ? ` · ${cover.author}` : ''}</span>)}
                <div className="home-trip-foot"><span>{trip.owner_id === userId ? t('我发起的') : t('已加入')} · {formatDate(trip.updated_at)}</span><button type="button" className="home-trip-open" onClick={() => onOpenTrip(trip.id)}>{trip.status === 'empty' ? t('继续规划') : t('查看行程')}<ArrowRight size={14} /></button></div>
              </div>
            </article>
          })}
        </div>}
        {hasMoreTrips && <button type="button" className="quiet-link home-trips-more" disabled={listBusy} onClick={() => void onLoadMore()}>{listBusy ? t('载入中…') : t('载入更早的行程')}</button>}
      </section>
      <div className="home-actions">
        <section className="home-action-card" aria-labelledby="home-create-title">
          <span className="home-action-icon"><Plus size={18} /></span>
          <div className="home-action-copy">
            <h2 id="home-create-title">{t('创建群聊')}</h2>
            <p>{t('发起一次出行讨论，和 AI 一起完善计划。')}</p>
          </div>
          <button type="button" className="button-primary" onClick={(event) => onCreate(event.currentTarget, idea.trim() || undefined)}><Plus size={16} />{t('创建群聊')}</button>
        </section>
        <form className="home-action-card home-join" onSubmit={join} aria-labelledby="home-join-title">
          <span className="home-action-icon"><UserPlus size={18} /></span>
          <div className="home-action-copy">
            <h2 id="home-join-title">{t('加入群聊')}</h2>
            <label htmlFor="join-invite">{t('通过行程邀请加入')}</label>
          </div>
          <div className="home-join-row">
            <input id="join-invite" value={joinText} autoComplete="off" spellCheck={false} aria-invalid={Boolean(joinError)} aria-describedby={joinError ? 'join-invite-error' : undefined} onChange={(event) => { setJoinText(event.target.value); setJoinError('') }} placeholder={t('粘贴朋友发来的邀请码或邀请链接')} />
            <button type="submit" className="button-secondary" disabled={!joinText.trim()}>{t('查看邀请')}</button>
          </div>
          {joinError && <p id="join-invite-error" className="form-error" role="alert">{joinError}</p>}
        </form>
      </div>
      <p className="home-private-note">{getStoredLocale() === 'en' ? `${email}'s trip space` : `${email} 的出行空间`}</p>

    </section>
  )
}

function TripView({
  token,
  trip,
  planning,
  shared,
  userId,
  toolsCollapsed,
  onToggleTools,
  selfInitial,
  sharedBusy,
  onSaveShared,
  onSharedPlanChanged,
  onUnauthorized,
  invitations,
  onCreateInvitation,
  onRevokeInvitation,
  loading,
  error,
  onRefresh,
  onSend,
  onConfirm,
  onPublish,
  onToast,
  solving,
  onCancelProof,
  aiDisabled,
}: {
  token: string
  trip: Trip | null
  planning: PlanningState | null
  shared: SharedPlan | null
  userId: string
  toolsCollapsed: boolean
  onToggleTools: () => void
  selfInitial: string
  sharedBusy: boolean
  onSaveShared: (revision: number, plan: PlanDraft, confirmed: string[]) => Promise<SharedSaveResult>
  onSharedPlanChanged: (shared: SharedPlan) => void
  onUnauthorized: () => void
  invitations: InviteRecord[]
  onCreateInvitation: () => Promise<string>
  onRevokeInvitation: (invitation: InviteRecord) => Promise<string>
  loading: boolean
  error: string
  onRefresh: () => void
  onSend: (message: string) => Promise<boolean>
  onConfirm: (ids: string[]) => void
  onPublish: () => void
  onToast: (message: string) => void
  solving: boolean
  onCancelProof: () => void
  aiDisabled: boolean
}) {
  const [tabOverride, setTabOverride] = useState<'discussion' | 'plan' | 'negotiation' | null>(null)
  const [negotiationSeed, setNegotiationSeed] = useState<{ tab?: 'assistant' | 'decisions'; instruction?: string; version?: number } | null>(null)
  const negotiationSeedVersion = useRef(0)
  const { message, setMessage, pending, recoveries, unexpectedFailure, submit: submitDraft, recover } = useMessageComposer()
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const conversationRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const messages = conversationRef.current?.querySelectorAll('.message')
    messages?.item(messages.length - 1)?.scrollIntoView({ block: 'start', behavior: 'instant' })
  }, [trip?.id, planning?.messages.length])
  useLayoutEffect(() => {
    const element = composerRef.current
    if (!element) return
    element.style.height = 'auto'
    const height = Math.min(160, Math.max(44, element.scrollHeight))
    element.style.height = `${height}px`
    element.style.overflowY = element.scrollHeight > 160 ? 'auto' : 'hidden'
  }, [message])
  const startedGuidance = useRef<string | null>(null)
  useEffect(() => {
    if (!trip || !planning || planning.messages.length || planning.draft || planning.published || loading || aiDisabled || startedGuidance.current === trip.id) return
    startedGuidance.current = trip.id
    setTabOverride('discussion')
    void onSend('请根据我的出行想法，带我一步步完善计划。')
  }, [trip, planning, loading, aiDisabled, onSend])
  const [inviting, setInviting] = useState(false)
  const [workbenchWidth, setWorkbenchWidth] = useWorkbenchWidth()
  const workbenchStyle = { '--workbench': `${workbenchWidth}px` } as CSSProperties

  const draft = shared?.plan ?? planning?.published?.plan ?? planning?.draft ?? null
  // Resolving after a save is fire-and-forget: a lookup failure never blocks
  // saving, publishing or opening the plan.
  const draftTripId = trip?.id
  useEffect(() => {
    if (!token || !draftTripId || !draft) return
    const timer = window.setTimeout(() => { void prefetchTripPlaces(token, draftTripId, draft) }, 600)
    return () => window.clearTimeout(timer)
  }, [draft, draftTripId, token])
  useEffect(() => {
    try { localStorage.removeItem('playpair.place-cache.v3') } catch { /* Storage can be disabled. */ }
  }, [])
  const hadDraft = useRef(Boolean(draft))
  useEffect(() => {
    if (!hadDraft.current && draft) setTabOverride('plan')
    hadDraft.current = Boolean(draft)
  }, [draft])
  const confirmed = new Set(planning?.confirmed_assumptions ?? [])
  const problems = planning?.draft ? planning.problems : []
  const canPublish = Boolean(planning?.draft && problems.length === 0 && !planning.published && !loading)
  const planIsMain = Boolean(draft)
  const tab = tabOverride ?? (planIsMain ? 'plan' : 'discussion')
  const context = useTripContext(token, trip?.id, Boolean(shared) && tab !== 'negotiation', onUnauthorized)

  async function submitMessage() {
    setTabOverride('discussion')
    await submitDraft((text) => onSend(text))
  }

  async function sendFromChat(text: string) {
    setTabOverride('discussion')
    return onSend(text)
  }

  const backToChatRef = useRef<HTMLButtonElement>(null)
  const planScrollRef = useRef<HTMLDivElement>(null)

  function suggestPlace() {
    setTabOverride('discussion')
    setMessage((current) => current.trim() ? current : t('我想添加一个地点：'))
    requestAnimationFrame(() => document.getElementById('message')?.focus())
  }
  function suggestText(text: string) {
    setMessage((current) => current.trim() ? `${current}\n${t(text)}` : t(text))
    document.getElementById('message')?.focus()
  }
  const memberScrollRef = useRef<HTMLDivElement>(null)
  const planReturnRef = useRef<HTMLElement | null>(null)

  function openPlan() {
    planReturnRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setTabOverride('plan')
    requestAnimationFrame(() => backToChatRef.current?.focus())
  }

  function closePlan() {
    setTabOverride('discussion')
    requestAnimationFrame(() => planReturnRef.current?.isConnected ? planReturnRef.current.focus() : document.getElementById('message')?.focus())
  }

  function openMemberPlan() {
    setTabOverride('plan')
    requestAnimationFrame(() => {
      memberScrollRef.current?.scrollTo({ top: 0 })
      memberScrollRef.current?.focus()
    })
  }

  function openNegotiation(seed: typeof negotiationSeed = null) {
    setNegotiationSeed(seed ? { ...seed, version: ++negotiationSeedVersion.current } : null)
    setTabOverride('negotiation')
  }

  function prefillInspirationReference(reference: { title: string; url: string }) {
    const instruction = `${t('参考这篇灵感：')}「${reference.title}」\n${reference.url}\n${t('请结合当前行程判断是否值得加入，只提出修改建议，不要直接修改计划。')}`
    if (shared) {
      openNegotiation({ tab: 'assistant', instruction })
      return
    }
    if (!planning?.published) {
      setTabOverride('discussion')
      setMessage((current) => {
        const base = current.trimEnd()
        if (!base) return instruction
        if (base.includes(reference.url)) return current
        return `${base}\n${instruction}`
      })
      requestAnimationFrame(() => document.getElementById('message')?.focus())
      return
    }
    onToast(t('修改入口暂时不可用，请稍后再试。'))
  }

  function editWithAI() {
    if (planning?.published || shared) {
      openNegotiation({ tab: 'assistant', instruction: t('请在这份计划基础上给出修改建议。') })
      return
    }
    setTabOverride('discussion')
    setMessage((current) => current.trim() ? current : t('我想调整这份计划：'))
    requestAnimationFrame(() => document.getElementById('message')?.focus())
  }

  async function exportPlan() {
    const plan = shared?.plan ?? planning?.published?.plan
    if (!plan) return
    const content = renderPlanMarkdown(plan)
    const safeTitle = (plan.title || t('Play Pair-出行计划')).replace(/[\\/:*?"<>|]/g, '-').slice(0, 60)
    try {
      const saved = await saveTextFile(`${safeTitle}.md`, content)
      if (saved) onToast(t('计划已导出。'))
    } catch (error) {
      onToast(error instanceof Error ? error.message : t('文件没有保存成功，请重试。'))
    }
  }

  if (loading && !planning && !shared) return <div className="route-loading"><span className="loader" /><span>{t("正在载入这次出行…")}</span></div>
  if (error && !planning && !shared) return <div className="route-error"><TriangleAlert size={20} /><p>{t(error)}</p><button className="button-secondary" onClick={onRefresh}>{t("重新载入")}</button></div>
  if (!trip || (!planning && !shared)) return <div className="route-loading">{t("正在载入…")}</div>

  const exportButton = <button className="export-button" onClick={() => void exportPlan()}><ArrowDownToLine size={16} />{t("导出")}</button>
  const negotiation = shared && tab === 'negotiation' ? (
    <NegotiationWorkspace
      key={`${token}:${trip.id}`}
      token={token}
      tripId={trip.id}
      userId={userId}
      ownerId={trip.owner_id}
      sharedRevision={shared.revision}
      onSharedPlanChanged={onSharedPlanChanged}
      onUnauthorized={onUnauthorized}
      onToast={onToast}
      initialTab={negotiationSeed?.tab}
      initialInstruction={negotiationSeed?.instruction}
      initialInstructionVersion={negotiationSeed?.version}
    />
  ) : null
  const negotiationButton = shared ? <button type="button" className="button-secondary negotiation-open" onClick={() => openNegotiation()}><MessagesSquare size={16} aria-hidden="true" />{t('协商工作区')}</button> : null
  if (!planning && shared) {
    // Members joined through an invitation: no access to the owner's private M1 discussion.
    return (
      <section className={`trip-view chat-window member-trip-view ${toolsCollapsed ? 'tools-collapsed' : ''}`} style={workbenchStyle}>
        <div className="chat-column">
          <div className="chat-pane">
            <header className="chat-head chat-head-shared">
              <Link className="chat-back" to="/chats" aria-label={t('返回群聊列表')}><ArrowLeft size={18} /></Link>
              <div className="chat-head-copy">
                <h1>{shared.plan.title || trip.idea}</h1>
                <div className="trip-subline"><span>{t("修订 ")}{shared.revision}</span><span className="dot-separator">·</span><span>{t('你是这次出行的成员')}</span></div>
              </div>
              <div className="chat-head-actions">{exportButton}{negotiationButton}<ToolsToggle collapsed={toolsCollapsed} onToggle={onToggleTools} /></div>
            </header>
            <TripMembers members={context.snapshot?.members} ownerId={trip.owner_id} failed={context.failed} />
            {error && <div className="inline-error" role="alert"><TriangleAlert size={17} /><span>{t(error)}</span><button className="inline-retry" onClick={onRefresh}>{t("刷新状态")}</button></div>}
            <div className="plan-scroll" ref={memberScrollRef} role="region" aria-label={t('计划')} tabIndex={-1} hidden={tab === 'negotiation'}>
              <p className="shared-member-note">{t('发起人与 AI 的初版讨论不会对成员显示。')}</p>
              <SharedPlanPanel shared={shared} userId={userId} ownerId={trip.owner_id} busy={sharedBusy} loading={loading} token={token} onSave={onSaveShared} onRefresh={onRefresh} onEditWithAI={editWithAI} />
            </div>
            {tab === 'negotiation' && <div className="plan-scroll"><button type="button" className="quiet-link" onClick={openMemberPlan}>{t('返回当前计划')}</button>{negotiation}</div>}
          </div>
        </div>
        {!toolsCollapsed && <WorkbenchResizer width={workbenchWidth} onResize={setWorkbenchWidth} />}
        {!toolsCollapsed && <TripTools key={trip.id} tripId={trip.id} token={token} draft={shared.plan} published problems={[]} onOpenPlan={openMemberPlan} onSuggestPlace={() => undefined} onUseReference={prefillInspirationReference} />}
      </section>
    )
  }
  if (!planning) return <div className="route-loading">{t("正在载入…")}</div>

  return (
    <section className={`trip-view chat-window ${toolsCollapsed ? 'tools-collapsed' : ''}`} style={workbenchStyle}>
      <div className="chat-column">
        <div className="chat-pane" id="discussion-panel" hidden={tab !== 'discussion'}>
          <header className={`chat-head ${shared ? 'chat-head-shared' : ''}`}>
            <Link className="chat-back" to="/chats" aria-label={t('返回群聊列表')}><ArrowLeft size={18} /></Link>
            <div className="chat-head-copy">
              <h1>{planning.published?.plan.title || trip.idea}</h1>
              <div className="trip-subline"><span>{t("修订 ")}{shared?.revision ?? planning.revision}</span><span className="dot-separator">·</span><span>{planning.published ? t('计划已发布') : t('AI 规划中')}</span></div>
            </div>
            <div className="chat-head-actions">
              {draft && <ViewSwitch view="discussion" onPlan={openPlan} onChat={closePlan} />}
              {shared && negotiationButton}
              <button type="button" className="button-secondary invite-open" onClick={() => setInviting(true)}><UserPlus size={16} aria-hidden="true" />{t('邀请朋友')}</button>
              <ToolsToggle collapsed={toolsCollapsed} onToggle={onToggleTools} />
            </div>
          </header>
          {shared && <TripMembers members={context.snapshot?.members} ownerId={trip.owner_id} failed={context.failed} />}
          {error && <div className="inline-error" role="alert"><TriangleAlert size={17} /><span>{t(error)}</span><button className="inline-retry" onClick={onRefresh}>{t("刷新状态")}</button></div>}
          <div className="conversation" ref={conversationRef} aria-live="polite">
            {planning.messages.length === 0 ? (
              <div className="conversation-start"><span className="assistant-avatar"><Sparkles size={17} /></span><div><strong>{t("计划从点子开始")}</strong><p>{t("告诉我时间、同行的人、预算或担心的事。还没确定的部分，也可以先留空。")}</p></div></div>
            ) : planning.messages.map((item, index) => (
              <article className={`message ${item.role}`} key={`${trip.id}-${index}`}>
                {item.role === 'assistant' ? <span className="assistant-avatar" aria-hidden="true"><Sparkles size={17} /></span> : <span className="self-avatar" aria-hidden="true">{selfInitial}</span>}
                <div className="message-body"><span className="sr-only">{item.role === 'assistant' ? 'Play Pair' : t('你')}</span><p>{item.content}</p>{item.role === 'assistant' && item.question && index === planning.messages.length - 1 && !planning.published && <GuidanceQuestion key={`${trip.id}-${index}`} question={item.question} disabled={loading || aiDisabled} onSend={sendFromChat} />}</div>
              </article>
            ))}
            {pending !== null && <article className="message user pending" aria-label={t('待确认的消息')}><span className="self-avatar" aria-hidden="true">{selfInitial}</span><div className="message-body"><span className="sr-only">{t('你')}</span><p>{pending}</p><small role="status">{t('发送中…')}</small></div></article>}
            {!loading && !aiDisabled && !planning.published && (planning.messages.length === 0 || planning.messages.at(-1)?.role === 'user') && <button type="button" className="button-secondary" onClick={() => void sendFromChat('请继续根据已有信息引导我完成出行规划。')}>{t('继续 AI 引导')}</button>}
            {loading && !solving && <div className="thinking-row"><TravelThinking message={t(planning.draft ? '正在把你的想法排进行程…' : '正在玩命思考中…')} /></div>}
          </div>
          {aiDisabled && !planning.published && <p className="proof-progress" role="status">{t("AI 讨论已暂停。你仍可查看计划和确认假设；恢复后可再次发送。")}</p>}
          {solving && <div className="proof-progress" role="status"><span className="loader" />{t("安全校验进行中，页面仍可操作。")}<button type="button" className="quiet-link" onClick={onCancelProof}>{t("取消校验")}</button></div>}
          {planning.published && <div className="published-banner"><CheckCircle2 size={17} /><span>{t('初步方案已发布。接下来，邀请朋友一起完善。')}</span><div className="published-actions"><button type="button" className="banner-link" onClick={() => openPlan()}>{t("查看计划")}</button>{exportButton}</div></div>}
          {!planning.published && (
            <form className="composer" onSubmit={(event) => { event.preventDefault(); void submitMessage() }}>
              <MessageRecovery messages={recoveries} occupied={message.length > 0} unexpectedFailure={unexpectedFailure} onRecover={recover} />
              <div className="composer-tools" role="toolbar" aria-label={t('聊天工具')}>
                <button type="button" className="composer-tool" aria-label={t('轻松一点')} onClick={() => suggestText('希望安排节奏轻松一些，留出自由活动时间。')}><Compass size={17} /><span>{t('轻松一点')}</span></button>
                <button type="button" className="composer-tool" aria-label={t('补充预算')} onClick={() => suggestText('这次出行的预算是：')}><FileText size={17} /><span>{t('补充预算')}</span></button>
                <button type="button" className="composer-tool" aria-label={t('添加地点')} onClick={suggestPlace}><MapPin size={18} /><span>{t('添加地点')}</span></button>
              </div>
              <label className="sr-only" htmlFor="message">{t("继续讨论群聊")}</label>
              <textarea ref={composerRef} id="message" rows={1} maxLength={4000} value={message} onChange={(event) => setMessage(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); void submitMessage() } }} placeholder={t("在群聊里补充想法…")} />
              <div className="composer-foot"><span>{t("Enter 发送 · Shift + Enter 换行")}</span><button type="submit" className="send-button" aria-label={t("发送消息")} disabled={!message.trim() || loading || pending !== null}>{t('发送')}</button></div>
            </form>
          )}
        </div>
        <section className="chat-pane plan-pane" id="plan-panel" aria-label={t('计划')} hidden={tab !== 'plan'}>
          <header className={`chat-head ${shared ? 'chat-head-shared' : ''}`}>
            <button ref={backToChatRef} type="button" className="back-link" onClick={closePlan}><ArrowLeft size={15} />{t('返回聊天')}</button>
            <ViewSwitch view="plan" onPlan={openPlan} onChat={closePlan} />
            <div className="chat-head-copy"><strong>{t('计划')}</strong></div>
            {((planning.published && shared) || Boolean(draft && !shared && !planning.published)) && <div className="chat-head-actions">
              {!shared && draft && !planning.published && <button type="button" className="button-primary" onClick={editWithAI}><Sparkles size={15} />{t('与 AI 一起修改')}</button>}
              {planning.published && exportButton}
              {planning.published && negotiationButton}
              <ToolsToggle collapsed={toolsCollapsed} onToggle={onToggleTools} />
            </div>}
            {!shared && draft && <div className="chat-head-actions"><button type="button" className="button-secondary invite-open" onClick={() => setInviting(true)}><UserPlus size={16} aria-hidden="true" />{t('邀请朋友')}</button></div>}
          </header>
          {error && <div className="inline-error" role="alert"><TriangleAlert size={17} /><span>{t(error)}</span><button className="inline-retry" onClick={onRefresh}>{t('刷新状态')}</button></div>}
          <div className="plan-scroll" ref={planScrollRef}>
          {shared ? <SharedPlanPanel shared={shared} userId={userId} ownerId={trip.owner_id} busy={sharedBusy} loading={loading} token={token} onSave={onSaveShared} onRefresh={onRefresh} status={t('V1 已发布 · 可邀请朋友共同编辑')} onInvite={() => setInviting(true)} onEditWithAI={editWithAI} /> : <div className="plan-page">
            {!draft && <div className="plan-page-head">
              <div>
                <span className="eyebrow">{t('当前草稿')}</span>
                <h2>{t('行程计划')}</h2>
                <p>{t('先在讨论里聊出大致方向。')}</p>
              </div>
            </div>}
            {!draft ? <div className="plan-empty"><FileText size={22} /><p>{t("AI 还没有形成计划草稿。")}</p><button className="text-action" onClick={closePlan}>{t("回到讨论 ")}<ArrowRight size={15} /></button></div> : (
              <PlanDetail
                draft={draft}
                problems={planning.published ? [] : problems}
                confirmed={confirmed}
                readOnly={Boolean(planning.published)}
                busy={loading}
                canPublish={canPublish}
                onConfirm={onConfirm}
                onPublish={onPublish}
                token={token}
                tripId={trip.id}
              />
            )}
          </div>}
          </div>
        </section>
        {tab === 'negotiation' && <section className="chat-pane negotiation-pane" aria-label={t('协商工作区')}><header className="chat-head"><button type="button" className="back-link" onClick={closePlan}><ArrowLeft size={15} aria-hidden="true" />{t('返回聊天')}</button><div className="chat-head-copy"><strong>{t('协商工作区')}</strong></div><button type="button" className="quiet-link" onClick={openPlan}>{t('查看当前计划')}</button></header><div className="plan-scroll">{negotiation}</div></section>}
      </div>
      {!toolsCollapsed && <WorkbenchResizer width={workbenchWidth} onResize={setWorkbenchWidth} />}
      {!toolsCollapsed && <TripTools key={trip.id} tripId={trip.id} token={token} draft={draft} published={Boolean(planning.published)} problems={problems} onOpenPlan={() => openPlan()} onSuggestPlace={suggestPlace} onUseReference={prefillInspirationReference} />}
      {inviting && <InviteDialog published={Boolean(planning.published)} invitations={invitations} onOpenPlan={() => { setInviting(false); openPlan() }} onCreate={onCreateInvitation} onRevoke={onRevokeInvitation} onClose={() => setInviting(false)} onToast={onToast} />}
    </section>
  )
}

function RemoveTripDialog({ trip, isOwner, busy, onCancel, onConfirm }: { trip: Trip; isOwner: boolean; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog ref={dialog} className="remove-dialog" role="alertdialog" aria-labelledby="remove-trip-title" aria-describedby="remove-trip-copy" onCancel={(event) => { event.preventDefault(); onCancel() }}>
    <div className="dialog-heading">
      <div><span className="eyebrow">{t('会话管理')}</span><h2 id="remove-trip-title">{isOwner ? t('删除这次行程？') : t('退出这次行程？')}</h2></div>
      <button type="button" className="icon-button subtle" aria-label={t('关闭删除确认')} disabled={busy} onClick={onCancel}><X size={19} /></button>
    </div>
    <p id="remove-trip-copy" className="dialog-copy">{isOwner
      ? t('这是你发起的行程。删除后，聊天记录、计划、邀请和共享版本都会从服务器移除，其他成员也会失去访问。')
      : t('你只会从自己的列表中移除这次行程；发起人和其他成员的计划不会被删除。')}</p>
    <p className="remove-trip-name">{trip.title || trip.idea}</p>
    <div className="dialog-actions">
      <button type="button" className="button-secondary" disabled={busy} onClick={onCancel}>{t('取消')}</button>
      <button type="button" className="button-danger" disabled={busy} onClick={onConfirm}>{busy ? t('处理中…') : isOwner ? t('删除行程') : t('退出行程')}</button>
    </div>
  </dialog>
}

function ToolsToggle({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  return <button type="button" className="chat-head-icon" aria-label={collapsed ? t('展开辅助信息') : t('收起辅助信息')} title={collapsed ? t('展开辅助信息') : t('收起辅助信息')} aria-expanded={!collapsed} onClick={onToggle}>{collapsed ? <PanelRightOpen size={17} /> : <PanelRightClose size={17} />}</button>
}

function ViewSwitch({ view, onPlan, onChat }: { view: 'plan' | 'discussion'; onPlan: () => void; onChat: () => void }) {
  return <div className="view-switch" role="group" aria-label={t('视图切换')}>
    <button type="button" aria-pressed={view === 'plan'} onClick={onPlan}>{t('完整计划')}</button>
    <button type="button" aria-pressed={view === 'discussion'} onClick={onChat}>{t('聊天讨论')}</button>
  </div>
}

function renderPlanMarkdown(plan: PlanDraft) {
  const locale = getStoredLocale()
  const separator = locale === 'en' ? ' to ' : t(' 至 ')
  const listSeparator = locale === 'en' ? ', ' : '、'
  const colon = locale === 'en' ? ': ' : '：'
  const lines = [
    `# ${plan.title || t('出行计划')}`,
    '',
    `- ${t('日期')}${colon}${plan.start_date || t('待定')}${plan.end_date && plan.end_date !== plan.start_date ? `${separator}${plan.end_date}` : ''}`,
    `- ${locale === 'en' ? 'Time zone' : t('时区')}${colon}${plan.timezone || t('待确认')}`,
    `- ${t('目的地')}${colon}${plan.destinations?.join(listSeparator) || t('待定')}`,
    `- ${locale === 'en' ? 'People' : t('人数')}${colon}${plan.participants ?? t('待定')}`,
    `- ${t('预算')}${colon}${formatMoney(plan.budget?.total_minor, plan.budget?.currency)}`,
    '',
  ]
  if (plan.activities?.length) {
    lines.push(t('## 行程安排'), '')
    plan.activities.forEach((activity) => lines.push(`- ${formatDateInTimezone(activity.start, plan.timezone)} ${formatClock(activity.start, plan.timezone)}–${formatDateInTimezone(activity.end, plan.timezone)} ${formatClock(activity.end, plan.timezone)} ${activity.location}${colon}${activity.description}${locale === 'en' ? ` (${activity.transport})` : `（${activity.transport}）`}`))
    lines.push('')
  }
  if (plan.requirements?.length) lines.push(t('## 已记录的需要'), '', ...plan.requirements.map((item) => `- ${item}`), '')
  if (plan.facts?.length) lines.push(t('## 依据与待核实信息'), '', ...plan.facts.map((fact) => `- ${fact.claim}${fact.pending ? locale === 'en' ? ` (${t('待核实')}: ${fact.note || t('出发前复核')})` : `（待核实：${fact.note || t('出发前复核')}）` : ''}`), '')
  return lines.join('\n')
}

export default App

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Link, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  PanelLeftClose,
  PanelLeftOpen,
  Check,
  CheckCircle2,
  CircleHelp,
  Compass,
  FileText,
  KeyRound,
  LockKeyhole,
  LogOut,
  Mail,
  MessageCircle,
  Plus,
  Send,
  Settings2,
  Sparkles,
  TriangleAlert,
  X,
} from 'lucide-react'
import type { PlanDraft, PlanningState, Trip, User } from './domain'
import { ApiError, api, getAssumptionIds } from './lib/api'
import { platform } from './platform/runtime'
import { saveTextFile } from './platform/save-file'
import { AdminConsole } from './features/admin/AdminConsole'
import { SettingsView } from './features/settings/SettingsView'
import { TripTools } from './features/trip/TripTools'
import { useProofAction } from './lib/use-proof-action'
import { PoWError } from './lib/pow'
import { getStoredLocale, translate as t } from './i18n'
import { useLocale } from './LocaleProvider'
import { LanguageSelect } from './LanguageSelect'
import './App.css'
import './ui-theme.css'
import './features/auth/AuthScreen.css'

const SESSION_KEY = 'playpair.m1.session.v1'

function formatDate(value?: string) {
  if (!value) return t('日期待讨论')
  const date = new Date(`${value.slice(0, 10)}T12:00:00`)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', { month: 'long', day: 'numeric' }).format(date)
}

function formatDateRange(start?: string, end?: string) {
  if (!start) return t('时间待讨论')
  return `${formatDate(start)}${end && end !== start ? ` – ${formatDate(end)}` : ''}`
}

function formatMoney(value?: number, currency = 'CNY') {
  if (typeof value !== 'number') return t('待估算')
  return new Intl.NumberFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(value / 100)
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

function App() {
  const { locale } = useLocale()
  const navigate = useNavigate()
  const location = useLocation()
  const [initialToken] = useState(() => sessionStorage.getItem(SESSION_KEY))
  const sessionEpoch = useRef(0)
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
  const [planningTripId, setPlanningTripId] = useState<string | null>(null)
  const [planningError, setPlanningError] = useState('')
  const [planningErrorTripId, setPlanningErrorTripId] = useState<string | null>(null)
  const [toast, setToast] = useState('')
  const [aiDisabled, setAIDisabled] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)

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
    sessionStorage.removeItem(SESSION_KEY)
    setToken(null)
    setAIDisabled(false)
    setUser(null)
    setTrips([])
    setSelectedTrip(null)
    setPlanning(null)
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

  const routeTrip = selectedTrip?.id === activeId ? selectedTrip : null
  const routePlanning = planningTripId === activeId ? planning : null
  const routeError = planningErrorTripId === activeId ? planningError : ''
  const routeLoading = Boolean(activeId) && planningTripId !== activeId && planningErrorTripId !== activeId

  useEffect(() => {
    if (!token || !activeId) return

    let active = true
    void Promise.all([api.getTrip(token, activeId), api.getPlanning(token, activeId)])
      .then(([trip, state]) => {
        if (!active) return
        setSelectedTrip(trip)
        setPlanning(state)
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
  }, [activeId, expireIfUnauthorized, token])

  async function handleSignedIn(nextToken: string, nextUser: User) {
    sessionEpoch.current += 1
    const epoch = sessionEpoch.current
    sessionStorage.setItem(SESSION_KEY, nextToken)
    setToken(nextToken)
    setUser(nextUser)
    setSessionRestoreError('')
    await loadTrips(nextToken)
    if (epoch !== sessionEpoch.current) return
    navigate('/', { replace: true })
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

  async function logout() {
    if (token) {
      try { await api.logout(token) } catch { /* Clear the local session even when the service is unavailable. */ }
    }
    clearSession()
  }

  async function refreshPlanning() {
    if (!token || !activeId) return
    setBusyPlanningContext(planningContext)
    setPlanningError('')
    try {
      const [trip, state] = await Promise.all([api.getTrip(token, activeId), api.getPlanning(token, activeId)])
      if (!isCurrentPlanningContext()) return
      setSelectedTrip(trip)
      setTrips((current) => current.map((item) => item.id === trip.id ? trip : item))
      setPlanning(state)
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
          const [trip, state] = await Promise.all([api.getTrip(token, selectedTrip.id), api.getPlanning(token, selectedTrip.id)])
          if (!isCurrentPlanningContext()) return false
          setSelectedTrip(trip)
          setPlanning(state)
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

  async function confirmAssumptions(ids: string[]) {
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
    if (!token || !selectedTrip || !planning || selectedTrip.id !== activeId || planningTripId !== activeId || planningBusy) return
    setBusyPlanningContext(planningContext)
    setPlanningError('')
    try {
      await api.publish(token, selectedTrip.id, { revision: planning.revision })
      if (!isCurrentPlanningContext()) return
      await refreshPlanning()
      if (!isCurrentPlanningContext()) return
      setToast(t('V1 已发布。现在可以导出或查看计划。'))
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
        setPlanningError(t('计划还未达到发布条件。请检查下方未解决事项和假设。'))
        setPlanningErrorTripId(selectedTrip.id)
      } else {
        setPlanningError(errorText(error))
        setPlanningErrorTripId(selectedTrip.id)
      }
    } finally {
      setBusyPlanningContext((current) => current === planningContext ? null : current)
    }
  }

  if (!authReady) return <div className="boot-screen" aria-label={t("正在恢复登录状态")}><span className="loader" /></div>

  return (
    <>
      {!token || !user ? (
        <AuthScreen initialError={sessionRestoreError} onSignedIn={handleSignedIn} />
      ) : (
        <div className={`app-frame ${location.pathname === '/settings' ? 'settings-route' : ''} ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`} inert={creating}>
          <aside className="sidebar">
            <button type="button" className="sidebar-toggle" aria-label={sidebarCollapsed ? t('展开出行列表') : t('收起出行列表')} aria-expanded={!sidebarCollapsed} onClick={() => setSidebarCollapsed((value) => !value)}>{sidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}</button>
            <Link to="/" className="brand" aria-label={t("Play Pair 首页")}>
              <span className="brand-mark"><Compass size={19} strokeWidth={2.2} /></span>
              <span>Play Pair</span>
            </Link>

            <button className="new-trip-button" onClick={(event) => openCreateDialog(event.currentTarget)}>
              <Plus size={17} />
              <span>{t("创建群聊")}</span>
            </button>

            <div className="sidebar-section-label">{t("我的群聊")}</div>
            <nav className="trip-nav" aria-label={t("我的群聊")}>
              {trips.map((trip) => (
                <Link
                  key={trip.id}
                  to={`/trips/${encodeURIComponent(trip.id)}`}
                  className={`trip-nav-item ${activeId === trip.id ? 'active' : ''}`}
                >
                  <span className="trip-nav-dot" />
                  <span className="trip-nav-copy">
                    <span>{trip.idea}</span>
                    <small>{formatDate(trip.updated_at)}</small>
                  </span>
                </Link>
              ))}
            </nav>
            {hasMoreTrips && (
              <button className="quiet-link more-trips" disabled={listBusy} onClick={() => void loadMoreTrips()}>
                {listBusy ? t('载入中…') : t('载入更早的出行')}
              </button>
            )}
            {listError && <p className="sidebar-error" role="alert">{t(listError)}</p>}
            <div className="sidebar-spacer" />

            <Link to="/settings" className={`settings-nav-link ${location.pathname === '/settings' ? 'active' : ''}`}><Settings2 size={16} />{t("设置")}</Link>
            {user.role === 'admin' && <Link to="/admin" className="admin-nav-link">{t("管理控制台")}</Link>}
            <div className="account-row">
              <span className="account-avatar">{user.email.slice(0, 1).toUpperCase()}</span>
              <span className="account-email">{user.email}</span>
              <button className="icon-button subtle" aria-label={t("退出登录")} title={t("退出登录")} onClick={() => void logout()}>
                <LogOut size={16} />
              </button>
            </div>
            <div className="platform-line">{platform.isDesktop ? t('桌面版') : t('网页版')}</div>
          </aside>

          <main className="main-area" lang={locale}>
            <header className="topbar">
              <div className="breadcrumb">
                <span>{location.pathname === '/admin' ? t('管理控制台') : location.pathname === '/settings' ? t('设置') : t('出行规划')}</span>
                {activeId && selectedTrip && <><span className="breadcrumb-slash">/</span><span className="breadcrumb-current">{selectedTrip.idea}</span></>}
              </div>
              <div className="topbar-tools">
                <LanguageSelect />
                <div className="service-state">{t("你的出行工作台")}</div>
              </div>
            </header>

            <Routes>
              <Route path="/settings" element={<SettingsView user={user} onLogout={() => void logout()} />} />
              <Route path="/admin" element={user.role === 'admin'
                ? <AdminConsole key={token} token={token} onUnauthorized={clearSession} onAIConfigChange={(enabled) => setAIDisabled(!enabled)} />
                : <section className="home-view"><h1>{t("没有管理员权限")}</h1><p>{t("此页面仅对管理员开放。")}</p><Link className="text-action" to="/">{t("返回我的出行")}</Link></section>} />
              <Route path="/" element={(
                <HomeView
                  email={user.email}
                  trips={trips}
                  busy={listBusy}
                  onCreate={openCreateDialog}
                  onOpen={(trip) => navigate(`/trips/${encodeURIComponent(trip.id)}`)}
                  onRefresh={() => void loadTrips(token)}
                />
              )} />
              <Route path="/trips/:tripId" element={(
                <TripView
                  key={activeId ?? 'trip'}
                  trip={routeTrip}
                  planning={routePlanning}
                  loading={planningBusy || routeLoading}
                  error={routeError}
                  onRefresh={() => void refreshPlanning()}
                  onSend={sendMessage}
                  onConfirm={(ids) => void confirmAssumptions(ids)}
                  onPublish={() => void publishPlan()}
                  onToast={setToast}
                  aiDisabled={aiDisabled}
                  solving={proofAction.solving}
                  onCancelProof={proofAction.cancel}
                />
              )} />
              <Route path="*" element={<HomeView email={user.email} trips={trips} busy={listBusy} onCreate={openCreateDialog} onOpen={(trip) => navigate(`/trips/${encodeURIComponent(trip.id)}`)} onRefresh={() => void loadTrips(token)} />} />
            </Routes>
          </main>
        </div>
      )}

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

      {toast && <div className="toast" role="status"><CheckCircle2 size={17} />{t(toast)}</div>}
    </>
  )
}

function AuthScreen({ onSignedIn, initialError }: { onSignedIn: (token: string, user: User) => Promise<void>; initialError: string }) {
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
  trips,
  busy,
  onCreate,
  onOpen,
  onRefresh,
}: {
  email: string
  trips: Trip[]
  busy: boolean
  onCreate: (trigger: HTMLElement, idea?: string) => void
  onOpen: (trip: Trip) => void
  onRefresh: () => void
}) {
  const [idea, setIdea] = useState('')
  return (
    <section className="home-view">
      <div className="home-intro">
        <div className="home-intro-content">
          <span className="eyebrow">A LITTLE IDEA, A NEW JOURNEY</span>
          <h1>{t("下一站，去哪里？")}</h1>
          <p>{t("从一句出行想法开始，把目的地、时间和预算慢慢聊成计划。")}</p>
          <form className="home-idea-form" onSubmit={(event) => { event.preventDefault(); onCreate(event.currentTarget.querySelector('button')!, idea.trim() || undefined) }}>
            <input aria-label={t("旅行想法")} value={idea} onChange={(event) => setIdea(event.target.value)} maxLength={4000} placeholder={t("想去哪里 / 玩几天 / 预算多少，告诉我你的想法")} />
            <button type="submit" aria-label={t("开始规划")}><ArrowRight size={18} /></button>
          </form>
          <div className="home-inspiration" aria-label={t("出行灵感")}>
            {['周末出逃', '城市漫游', '人文探索', '山海之间'].map((hint) => <button type="button" key={hint} onClick={() => setIdea(t(hint))}>{t(hint)}</button>)}
          </div>
        </div>
      </div>
      <p className="home-private-note">{getStoredLocale() === 'en' ? `${email}'s trip space` : `${email} 的出行空间`}</p>

      {trips.length === 0 ? (
        <div className="empty-overview">
          <div className="empty-copy">
            <span className="empty-icon"><Sparkles size={20} /></span>
            <span className="eyebrow">{t("从一句话开始")}</span>
            <h2>{t("周末想去哪？")}</h2>
            <p>{t("把目的地、时间或一点模糊的念头写下来。后面可以慢慢补齐。")}</p>
            <button className="text-action" onClick={(event) => onCreate(event.currentTarget)}>{t("写下第一个点子 ")}<ArrowRight size={16} /></button>
          </div>
          <div className="empty-image">
            <img src="/assets/friends-outdoors.jpg" alt={t("朋友们在户外分享周末时光")} />
            <span>{t("氛围示意 · 非具体目的地")}</span>
          </div>
        </div>
      ) : (
        <div className="trip-overview-section">
          <div className="section-heading">
            <div><h2>{t("最近的群聊")}</h2><span>{trips.length} {t("个群聊")}</span></div>
            <button className="quiet-link" onClick={onRefresh} disabled={busy}>{busy ? t('刷新中…') : t('刷新列表')}</button>
          </div>
          <div className="trip-list">
            {trips.map((trip, index) => (
              <button className="trip-row" key={trip.id} onClick={() => onOpen(trip)}>
                <span className={`trip-row-icon tint-${index % 4}`}><Compass size={18} /></span>
                <span className="trip-row-main"><strong>{trip.idea}</strong><small>{t("修订 ")}{trip.revision} {t(" · 更新于 ")}{formatDate(trip.updated_at)}</small></span>
                <span className="trip-row-state">{t("继续规划")}</span>
                <ArrowRight className="trip-row-arrow" size={17} />
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

function TripView({
  trip,
  planning,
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
  trip: Trip | null
  planning: PlanningState | null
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
  const [tab, setTab] = useState<'discussion' | 'plan'>('discussion')
  const [message, setMessage] = useState('')
  const sendingRef = useRef(false)

  const draft = planning?.published?.plan ?? planning?.draft ?? null
  const assumptionIds = getAssumptionIds(planning?.draft ?? null)
  const confirmed = new Set(planning?.confirmed_assumptions ?? [])
  const allAssumptionsConfirmed = assumptionIds.every((id) => confirmed.has(id))
  const problems = planning?.draft ? planning.problems : []
  const canPublish = Boolean(planning?.draft && problems.length === 0 && allAssumptionsConfirmed && !planning.published && !loading)

  async function submitMessage() {
    const submitted = message
    const text = submitted.trim()
    if (!text || loading || sendingRef.current) return
    sendingRef.current = true
    try {
      if (await onSend(text)) setMessage((current) => current === submitted ? '' : current)
    } finally {
      sendingRef.current = false
    }
  }

  function handleWorkspaceTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const order = ['discussion', 'plan'] as const
    const currentIndex = event.currentTarget.id === 'plan-tab' ? 1 : 0
    const nextIndex = event.key === 'ArrowRight'
      ? (currentIndex + 1) % order.length
      : event.key === 'ArrowLeft'
        ? (currentIndex - 1 + order.length) % order.length
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? order.length - 1
            : -1
    if (nextIndex < 0) return
    event.preventDefault()
    const nextTab = order[nextIndex]
    setTab(nextTab)
    document.getElementById(`${nextTab}-tab`)?.focus()
  }

  async function exportPlan() {
    if (!planning?.published) return
      const content = renderPlanMarkdown(planning.published.plan)
    const safeTitle = (planning.published.plan.title || t('Play Pair-出行计划')).replace(/[\\/:*?"<>|]/g, '-').slice(0, 60)
    try {
      const saved = await saveTextFile(`${safeTitle}.md`, content)
      if (saved) onToast(t('计划已导出。'))
    } catch (error) {
      onToast(error instanceof Error ? error.message : t('文件没有保存成功，请重试。'))
    }
  }

  if (loading && !planning) return <div className="route-loading"><span className="loader" /><span>{t("正在载入这次出行…")}</span></div>
  if (error && !planning) return <div className="route-error"><TriangleAlert size={20} /><p>{t(error)}</p><button className="button-secondary" onClick={onRefresh}>{t("重新载入")}</button></div>
  if (!trip || !planning) return <div className="route-loading">{t("正在载入…")}</div>

  return (
    <section className={`trip-view ${tab === 'discussion' ? 'discussion-active' : ''}`}>
      <div className="trip-title-block">
        <div className="trip-title-copy">
          <Link className="back-link" to="/"><ArrowLeft size={15} />{t("全部出行")}</Link>
          <h1>{planning.published?.plan.title || trip.idea}</h1>
          <div className="trip-subline"><span>{t("修订 ")}{planning.revision}</span><span className="dot-separator">·</span><span>{planning.published ? t('V1 已发布，只读') : t('点子规划中')}</span></div>
        </div>
      </div>

      {error && <div className="inline-error" role="alert"><TriangleAlert size={17} /><span>{t(error)}</span><button className="inline-retry" onClick={onRefresh}>{t("刷新状态")}</button></div>}

      <div className="workspace-toolbar">
        <div className="workspace-tabs" role="tablist" aria-label={t("出行工作区")}>
          <button id="discussion-tab" type="button" role="tab" aria-controls="discussion-panel" aria-selected={tab === 'discussion'} tabIndex={tab === 'discussion' ? 0 : -1} className={tab === 'discussion' ? 'selected' : ''} onClick={() => setTab('discussion')} onKeyDown={handleWorkspaceTabKeyDown}><MessageCircle size={16} />{t("讨论")}</button>
          <button id="plan-tab" type="button" role="tab" aria-controls="plan-panel" aria-selected={tab === 'plan'} tabIndex={tab === 'plan' ? 0 : -1} className={tab === 'plan' ? 'selected' : ''} onClick={() => setTab('plan')} onKeyDown={handleWorkspaceTabKeyDown}><FileText size={16} />{t("计划 ")}<span className={`tab-count ${problems.length ? 'warning' : ''}`}>{planning.published ? 'V1' : problems.length || t('草稿')}</span></button>
        </div>
        {planning.published && <button className="export-button" onClick={() => void exportPlan()}><ArrowDownToLine size={16} />{t("导出")}</button>}
      </div>

      <div className="workspace-panel" id="discussion-panel" role="tabpanel" aria-labelledby="discussion-tab" tabIndex={0} hidden={tab !== 'discussion'}>
        <div className="discussion-layout">
          <div className="discussion-column">
            <div className="discussion-head"><div><span className="discussion-kicker">{t("群聊 · 出行规划")}</span><h2>{trip.idea}</h2><p>{t("你和 Play Pair 助手一起，把想法聊成可执行的行程。")}</p></div><span className="discussion-status"><i />{t("进行中")}</span></div>
            <div className="idea-origin"><span className="idea-label">{t("群聊主题")}</span><p>{trip.idea}</p><small>{t("创建于 ")}{formatDate(trip.created_at)}{t(" · 当前为你与 AI 的出行讨论")}</small></div>
            <div className="conversation" aria-live="polite">
              {planning.messages.length === 0 ? (
                <div className="conversation-start"><span className="assistant-avatar"><Sparkles size={17} /></span><div><strong>{t("计划从点子开始")}</strong><p>{t("告诉我时间、同行的人、预算或担心的事。还没确定的部分，也可以先留空。")}</p></div></div>
              ) : planning.messages.map((item, index) => (
                <article className={`message ${item.role}`} key={`${planning.revision}-${index}`}>
                  {item.role === 'assistant' && <span className="assistant-avatar"><Sparkles size={15} /></span>}
                  <div className="message-body"><div className="message-role">{item.role === 'assistant' ? 'Play Pair' : t('你')}</div><p>{item.content}</p></div>
                </article>
              ))}
              {loading && !solving && <div className="thinking-row"><span className="typing-dots"><i /><i /><i /></span><span>{t("正在整理这次出行…")}</span></div>}
            </div>
            {aiDisabled && !planning.published && <p className="proof-progress" role="status">{t("AI 讨论已暂停。你仍可查看计划和确认假设；恢复后可再次发送。")}</p>}
            {solving && <div className="proof-progress" role="status"><span className="loader" />{t("安全校验进行中，页面仍可操作。")}<button type="button" className="quiet-link" onClick={onCancelProof}>{t("取消校验")}</button></div>}
            {planning.published && <div className="published-banner"><CheckCircle2 size={17} /><span>{t("V1 已发布，当前计划已锁定为只读。")}</span><button onClick={() => setTab('plan')}>{t("查看计划")}</button></div>}
            {!planning.published && (
              <form className="composer" onSubmit={(event) => { event.preventDefault(); void submitMessage() }}>
                <label className="sr-only" htmlFor="message">{t("继续讨论群聊")}</label>
                <textarea id="message" rows={3} maxLength={4000} value={message} onChange={(event) => setMessage(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); void submitMessage() } }} placeholder={t("在群聊里补充想法…")} />
                <div className="composer-foot"><span>{t("Enter 发送 · Shift + Enter 换行")}</span><button type="submit" className="send-button" aria-label={t("发送消息")} disabled={!message.trim() || loading}><Send size={17} /></button></div>
              </form>
            )}
          </div>
          <TripTools key={trip.id} draft={draft} published={Boolean(planning.published)} problems={problems} summary={{ destination: draft?.destinations.join(getStoredLocale() === 'en' ? ', ' : '、') || t('待讨论'), date: formatDateRange(draft?.start_date, draft?.end_date), budget: draft?.budget ? formatMoney(draft.budget.total_minor, draft.budget.currency) : t('待估算') }} onOpenPlan={() => setTab('plan')} onSuggestPlace={() => { setMessage(t('我想添加一个地点：')); document.getElementById('message')?.focus() }} />
        </div>
      </div>
      <div className="workspace-panel" id="plan-panel" role="tabpanel" aria-labelledby="plan-tab" tabIndex={0} hidden={tab !== 'plan'}>
        <div className="plan-page">
          <div className="plan-page-head"><div><span className="eyebrow">{planning.published ? t(`V${planning.published.number} · 已发布`) : t('当前草稿')}</span><h2>{draft?.title || t('行程计划')}</h2><p>{draft ? [draft.destinations.join(getStoredLocale() === 'en' ? ', ' : '、') || t('目的地待讨论'), formatDateRange(draft.start_date, draft.end_date), draft.timezone].filter(Boolean).join(' · ') : t('先在讨论里聊出大致方向。')}{planning.published ? t(` · 发布于 ${formatDate(planning.published.published_at)}`) : ''}</p></div>{planning.published && <span className="readonly-tag"><CheckCircle2 size={15} />{t("只读计划")}</span>}</div>
          {!draft ? <div className="plan-empty"><FileText size={22} /><p>{t("AI 还没有形成计划草稿。")}</p><button className="text-action" onClick={() => setTab('discussion')}>{t("回到讨论 ")}<ArrowRight size={15} /></button></div> : (
            <PlanDetail
              draft={draft}
              problems={planning.published ? [] : problems}
              confirmed={confirmed}
              readOnly={Boolean(planning.published)}
              busy={loading}
              canPublish={canPublish}
              onConfirm={onConfirm}
              onPublish={onPublish}
            />
          )}
        </div>
      </div>
    </section>
  )
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return <div className="meta-row"><span>{label}</span><strong>{value}</strong></div>
}

function PlanDetail({
  draft,
  problems,
  confirmed,
  readOnly,
  busy,
  canPublish,
  onConfirm,
  onPublish,
}: {
  draft: PlanDraft
  problems: string[]
  confirmed: Set<string>
  readOnly: boolean
  busy: boolean
  canPublish: boolean
  onConfirm: (ids: string[]) => void
  onPublish: () => void
}) {
  const assumptionIds = draft.assumptions?.map((item) => item.id) ?? []
  const additionalUnresolved = draft.unresolved.filter((item) => !problems.includes(item))
  const pendingFacts = (draft.facts ?? []).filter((fact) => fact.pending)
  const verifiedFacts = (draft.facts ?? []).filter((fact) => !fact.pending)
  const moreDetailsCount = Number(Boolean(draft.constraints)) + draft.requirements.length + verifiedFacts.length + (draft.sources?.length ?? 0)

  function toggleAssumption(id: string) {
    const next = new Set(confirmed)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    onConfirm([...next])
  }

  return (
    <div className="plan-detail">
      {problems.length > 0 && (
        <section className="plan-section problems-section">
          <div className="plan-section-title"><span className="section-symbol danger"><TriangleAlert size={16} /></span><div><h3>{t("还需要补充")}</h3><p>{t("这些事项处理后才能发布 V1。")}</p></div></div>
          <ul className="problem-list">{problems.map((problem, index) => <li key={`${index}-${problem}`}>{problem}</li>)}</ul>
        </section>
      )}
      <section className="plan-section">
        <div className="plan-section-title"><span className="section-symbol blue"><Compass size={16} /></span><div><h3>{t("行程安排")}</h3><p>{draft.timezone || t('时区待确定')}{typeof draft.participants === 'number' ? ` · ${draft.participants} 人` : ''}</p></div></div>
        {(draft.activities?.length ?? 0) > 0 ? (
          <div className="activity-list">
            {draft.activities?.map((activity, index) => (
              <article className="activity-row" key={`${activity.start}-${index}`}>
                <div className="activity-time"><strong>{formatClock(activity.start, draft.timezone)}–{formatClock(activity.end, draft.timezone)}</strong><span>{formatActivityDateRange(activity.start, activity.end, draft.timezone)}</span></div>
                <span className="activity-stem" />
                <div className="activity-info"><h4>{activity.location}</h4><p>{activity.description}</p><small>{activity.transport}</small></div>
              </article>
            ))}
          </div>
        ) : <p className="muted-copy">{t("每日安排还没有补齐。")}</p>}
        {draft.lodging_needed === true && <div className="stay-summary"><strong>{t("住宿安排")}</strong>{draft.lodging.length ? draft.lodging.map((stay) => <span key={`${stay.place}-${stay.check_in}`}>{stay.place} · {formatDate(stay.check_in)} – {formatDate(stay.check_out)}</span>) : <span>{t("地点待确定")}</span>}</div>}
      </section>

      <div className="plan-two-col">
        <section className="plan-section">
          <div className="plan-section-title"><span className="section-symbol green"><FileText size={16} /></span><div><h3>{t("预算")}</h3><p>{draft.budget?.currency || t('币种待确认')}</p></div></div>
          <strong className="budget-total">{formatMoney(draft.budget?.total_minor, draft.budget?.currency)}</strong>
          {draft.budget?.items?.map((item, index) => <div className="budget-item" key={`${item.label}-${index}`}><span>{item.label}</span><span>{formatMoney(item.amount_minor, draft.budget?.currency)}</span></div>)}
        </section>
        <section className="plan-section">
          <div className="plan-section-title"><span className="section-symbol lavender"><CircleHelp size={16} /></span><div><h3>{t("尚未确定")}</h3><p>{t("出发前需要确认的信息")}</p></div></div>
          {additionalUnresolved.length > 0 ? <ul className="plain-list">{additionalUnresolved.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul> : <p className="muted-copy">{t("目前没有额外未解决事项。")}</p>}
        </section>
      </div>

      {(draft.assumptions?.length ?? 0) > 0 && (
        <section className="plan-section assumptions-section">
          <div className="plan-section-title"><span className="section-symbol amber"><CircleHelp size={16} /></span><div><h3>{t("需要你确认的假设")}</h3><p>{readOnly ? t('已随 V1 发布') : t('确认后才能发布计划')}</p></div></div>
          <div className="assumptions-list">{draft.assumptions?.map((item) => (
            <label className={`assumption-row ${confirmed.has(item.id) || readOnly ? 'checked' : ''}`} key={item.id}>
              <input type="checkbox" checked={readOnly || confirmed.has(item.id)} disabled={readOnly || busy} onChange={() => toggleAssumption(item.id)} />
              <span className="custom-check"><Check size={13} /></span><span>{item.text}</span>
            </label>
          ))}</div>
        </section>
      )}

      {pendingFacts.length > 0 && <section className="plan-section pending-facts-section"><div className="plan-section-title"><span className="section-symbol amber"><TriangleAlert size={16} /></span><div><h3>{t("需要核实")}</h3><p>{t("出发前复核价格、营业时间等信息")}</p></div></div><div className="fact-list">{pendingFacts.map((fact, index) => <div className="fact-row" key={`${index}-${fact.claim}`}><span><TriangleAlert size={15} /></span><div><strong>{fact.claim}</strong>{fact.note && <p>{fact.note}</p>}{fact.source_urls?.map((url) => <a href={url} target="_blank" rel="noreferrer" key={url}>{url}</a>)}</div><small>{t("待核实")}</small></div>)}</div></section>}

      {moreDetailsCount > 0 && (
        <details className="more-plan-details">
          <summary>{t("更多计划详情 ")}<span>{moreDetailsCount}</span></summary>
          <div className="more-plan-content">
            {draft.constraints && <section className="plan-section"><div className="plan-section-title"><span className="section-symbol blue"><Check size={16} /></span><div><h3>{t("硬性边界")}</h3><p>{t("不可被偏好或推荐结果覆盖的条件")}</p></div></div><div className="constraint-list"><MetaRow label={t("最早日期")} value={draft.constraints.earliest_date || t('未设置')} /><MetaRow label={t("最晚日期")} value={draft.constraints.latest_date || t('未设置')} /><MetaRow label={t("预算上限")} value={draft.constraints.max_budget_minor === null ? t('未设置') : formatMoney(draft.constraints.max_budget_minor, draft.budget.currency)} /><MetaRow label={t("必须包含")} value={draft.constraints.required_destinations.join(getStoredLocale() === 'en' ? ', ' : '、') || t('未设置')} /></div></section>}

            {draft.requirements.length > 0 && <section className="plan-section"><div className="plan-section-title"><span className="section-symbol green"><Check size={16} /></span><div><h3>{t("已记录的需要")}</h3><p>{t("本次讨论中的要求")}</p></div></div><ul className="plain-list">{draft.requirements.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></section>}

            {verifiedFacts.length > 0 && <section className="plan-section"><div className="plan-section-title"><span className="section-symbol blue"><Sparkles size={16} /></span><div><h3>{t("信息依据")}</h3><p>{t("搜索结果可能随时间变化")}</p></div></div><div className="fact-list">{verifiedFacts.map((fact, index) => <div className="fact-row" key={`${index}-${fact.claim}`}><span><CheckCircle2 size={15} /></span><div><strong>{fact.claim}</strong>{fact.note && <p>{fact.note}</p>}{fact.source_urls?.map((url) => <a href={url} target="_blank" rel="noreferrer" key={url}>{url}</a>)}</div><small>{t("有来源")}</small></div>)}</div></section>}

            {(draft.sources?.length ?? 0) > 0 && <section className="plan-section"><div className="plan-section-title"><span className="section-symbol blue"><FileText size={16} /></span><div><h3>{t("参考来源")}</h3><p>{draft.sources.length} {t(" 条资料")}</p></div></div><div>{draft.sources.map((source, index) => <article className="source-row" key={`${index}-${source.url}`}><a href={source.url} target="_blank" rel="noreferrer">{source.title || source.url}</a><p>{source.excerpt}</p><small>{t("检索于 ")}{source.retrieved_at}</small></article>)}</div></section>}
          </div>
        </details>
      )}

      <div className="publish-row">
        <div className="publish-copy">{readOnly ? <><CheckCircle2 size={16} /><span>{t("这是已发布的只读 V1。")}</span></> : problems.length ? <><TriangleAlert size={16} /><span>{t("完成上方事项后可发布。")}</span></> : !allConfirmed(assumptionIds, confirmed) ? <><CircleHelp size={16} /><span>{t("确认全部假设后可发布。")}</span></> : <><CheckCircle2 size={16} /><span>{t("计划可以发布为 V1。")}</span></>}</div>
        {!readOnly && <button className="button-primary" disabled={!canPublish || busy} onClick={onPublish}>{busy ? t('保存中…') : t('发布 V1')} <ArrowRight size={16} /></button>}
      </div>
    </div>
  )
}

function allConfirmed(ids: string[], confirmed: Set<string>) {
  return ids.every((id) => confirmed.has(id))
}

function formatClock(value: string, timeZone?: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value.slice(11, 16) || t('时间待确认')
  try {
    const timeOptions = { timeZone, hour: '2-digit', minute: '2-digit' } as const
    return new Intl.DateTimeFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', getStoredLocale() === 'en' ? timeOptions : { ...timeOptions, hourCycle: 'h23' }).format(date)
  } catch {
    const timeOptions = { hour: '2-digit', minute: '2-digit' } as const
    return new Intl.DateTimeFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', getStoredLocale() === 'en' ? timeOptions : { ...timeOptions, hourCycle: 'h23' }).format(date)
  }
}

function formatDateInTimezone(value: string, timeZone?: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return formatDate(value)
  try {
    return new Intl.DateTimeFormat(getStoredLocale() === 'en' ? 'en-US' : 'zh-CN', { timeZone, month: 'long', day: 'numeric' }).format(date)
  } catch {
    return formatDate(value)
  }
}

function formatActivityDateRange(start: string, end: string, timeZone?: string) {
  const startDate = formatDateInTimezone(start, timeZone)
  const endDate = formatDateInTimezone(end, timeZone)
  return startDate === endDate ? startDate : `${startDate} – ${endDate}`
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
  if (plan.unresolved?.length) lines.push(t('## 尚未确定'), '', ...plan.unresolved.map((item) => `- ${item}`), '')
  if (plan.facts?.length) lines.push(t('## 依据与待核实信息'), '', ...plan.facts.map((fact) => `- ${fact.claim}${fact.pending ? locale === 'en' ? ` (${t('待核实')}: ${fact.note || t('出发前复核')})` : `（待核实：${fact.note || t('出发前复核')}）` : ''}`), '')
  return lines.join('\n')
}

export default App

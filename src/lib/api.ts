import type { components, paths } from '../api/openapi'
import { translate } from '../i18n'
import { platform } from '../platform/runtime'
import { platformFetch } from '../platform/transport'

type User = components['schemas']['User']
type Session = components['schemas']['Session']
type Trip = components['schemas']['Trip']
type TripPage = components['schemas']['TripList']
type PlanningState = components['schemas']['PlanningState']
type PublishedPlan = components['schemas']['PublishedPlan']
type RegisterBody = paths['/users']['post']['requestBody']['content']['application/json']
type LoginBody = paths['/sessions']['post']['requestBody']['content']['application/json']
type CreateTripBody = paths['/trips']['post']['requestBody']['content']['application/json']
type UpdateIdeaBody = paths['/trips/{id}/idea']['put']['requestBody']['content']['application/json']
type DiscussBody = paths['/trips/{id}/messages']['post']['requestBody']['content']['application/json']
type ConfirmBody = paths['/trips/{id}/assumptions']['put']['requestBody']['content']['application/json']
type PublishBody = paths['/trips/{id}/plan']['post']['requestBody']['content']['application/json']
type SharedPlan = components['schemas']['SharedPlan']
type SaveSharedPlanBody = components['schemas']['SaveSharedPlanRequest']
type CreatedInvitation = components['schemas']['CreatedInvitation']
type InvitationPreview = components['schemas']['InvitationPreview']
type AcceptInvitationResponse = components['schemas']['AcceptInvitationResponse']
type NegotiationSnapshot = components['schemas']['NegotiationSnapshot']
type DiscussionMessage = components['schemas']['DiscussionMessage']
type CreateDiscussionMessageBody = components['schemas']['CreateDiscussionMessageRequest']
type DiscussionAIRequest = components['schemas']['DiscussionAIRequest']
type AICall = components['schemas']['AICall']
type MemberRequirement = components['schemas']['MemberRequirement']
type CreateRequirementBody = components['schemas']['CreateRequirementRequest']
type SetPositionBody = components['schemas']['SetPositionRequest']
type PlaceCandidate = components['schemas']['PlaceCandidate']
type CreateCandidateBody = components['schemas']['CreateCandidateRequest']
type ResolveCandidateBody = components['schemas']['ResolveCandidateRequest']
type PlanProposal = components['schemas']['PlanProposal']
type CreatePlanProposalBody = components['schemas']['CreatePlanProposalRequest']
type PlanAssistantBody = components['schemas']['PlanAssistantRequest']
type VersionComparison = components['schemas']['VersionComparison']
type MediaImageList = components['schemas']['MediaImageList']
type GlobalPlaceList = components['schemas']['GlobalPlaceList']
type TripCover = components['schemas']['TripCover']
type SaveTripCoverBody = components['schemas']['SaveTripCoverRequest']
type TripPlace = components['schemas']['TripPlace']
type TripPlaceList = components['schemas']['TripPlaceList']
type ResolveTripPlaceBody = components['schemas']['ResolveTripPlaceRequest']
type TripImage = components['schemas']['TripImage']
type TripImageList = components['schemas']['TripImageList']
type ResolveTripImageBody = components['schemas']['ResolveTripImageRequest']
type WalkingRouteBody = paths['/routes/walking']['post']['requestBody']['content']['application/json']
type WalkingRoute = components['schemas']['WalkingRoute']

export interface ApiErrorData {
  status: number
  code: string
  inputSaved: boolean
  revision?: number
}

export class ApiError extends Error implements ApiErrorData {
  status!: number
  code!: string
  inputSaved!: boolean
  revision?: number

  constructor(data: ApiErrorData) {
    super('')
    this.name = 'ApiError'
    Object.assign(this, data)
    Object.defineProperty(this, 'message', {
      configurable: true,
      enumerable: true,
      get: () => translate(apiErrorMessage(this.code, this.status)),
    })
  }
}

const apiErrorMessage = (code: string, status: number) => {
  const messages: Record<string, string> = {
    request_cancelled: '操作已取消，可以重新尝试。',
    forbidden: '没有管理员权限，请使用有权限的账号。',
    pow_required: '需要安全校验，请完成校验后重试。',
    pow_invalid: '安全校验已失效，请重新校验后重试。',
    quota_exceeded: '今日 AI 额度已用尽，请在上海时间次日零点后再试；你仍可查看计划。',
    ai_disabled: 'AI 讨论已暂停，你仍可查看计划和确认建议。',
    unauthenticated: '登录已过期，请重新登录。',
    not_found: '没有找到这条出行记录。',
    conflict: '记录刚刚发生了变化，请检查最新内容后再试。',
    invalid_input: '内容还需要调整，请检查标出的事项。',
    invalid_json: '服务返回内容无法读取，请稍后重试。',
    invalid_shared_plan_response: '尚未确认计划更新，请刷新核对后再决定是否重试。',
    unsupported_media_type: '请求格式与服务约定不符。',
    request_too_large: '内容过长，请精简后再试。',
    rate_limited: '操作稍微频繁了，请稍后再试。',
    dependency_unavailable: 'AI 服务暂时没有完成这次讨论。',
    internal_server_error: '服务暂时遇到问题，请稍后重试。',
  }
  return messages[code] ?? (status >= 500 ? '服务暂时不可用，请稍后重试。' : '操作没有完成，请检查后重试。')
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

type RequestOptions = {
  method?: string
  token?: string | null
  body?: unknown
  timeoutMs?: number
  signal?: AbortSignal
}

export class ApiClient {
  private readonly fetcher: FetchLike
  private readonly baseUrl: string

  constructor(fetcher: FetchLike = platformFetch, baseUrl = platform.apiBaseUrl) {
    this.fetcher = fetcher
    this.baseUrl = baseUrl
  }

  /** Resolve a same-origin media content path through the configured API origin. */
  assetUrl(path: string) {
    if (/^https?:\/\//.test(path)) return path
    return `${this.baseUrl}${path}`
  }

  private async exchange<T>(
    path: string,
    options: RequestOptions,
    accept: string,
    read: (response: Response) => Promise<T>,
  ): Promise<T> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000)
    const cancel = () => controller.abort()
    options.signal?.addEventListener('abort', cancel, { once: true })
    if (options.signal?.aborted) controller.abort()
    const headers = new Headers({ Accept: accept })
    if (options.body !== undefined) headers.set('Content-Type', 'application/json')
    if (options.token) headers.set('Authorization', `Bearer ${options.token}`)

    try {
      controller.signal.throwIfAborted()
      const response = await this.fetcher(`${this.baseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers,
        signal: controller.signal,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      })

      controller.signal.throwIfAborted()
      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => null)
        const error = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {}
        throw new ApiError({
          status: response.status,
          code: typeof error.error === 'string' ? error.error : 'unknown_error',
          inputSaved: error.input_saved === true,
          ...(typeof error.revision === 'number' ? { revision: error.revision } : {}),
        })
      }
      const value = await read(response)
      controller.signal.throwIfAborted()
      return value
    } catch (error) {
      if (controller.signal.aborted) {
        throw new ApiError({ status: 408, code: options.signal?.aborted ? 'request_cancelled' : 'request_timeout', inputSaved: false })
      }
      if (error instanceof ApiError) throw error
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new ApiError({ status: 408, code: options.signal?.aborted ? 'request_cancelled' : 'request_timeout', inputSaved: false })
      }
      throw new ApiError({ status: 0, code: 'network_error', inputSaved: false })
    } finally {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', cancel)
    }
  }

  private request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    return this.exchange(path, options, 'application/json', async (response) => {
      if (response.status === 204) return undefined as T
      const payload: unknown = await response.json().catch(() => null)
      if (payload === null || typeof payload !== 'object') {
        throw new ApiError({ status: 502, code: 'invalid_json', inputSaved: false })
      }
      return payload as T
    })
  }

  private async requestSharedPlanUpdate(path: string, options: RequestOptions, tripId: string, revision: number): Promise<SharedPlan> {
    const saved = await this.request<SharedPlan>(path, options)
    if (!saved || saved.trip_id !== tripId || !Number.isSafeInteger(saved.revision) || saved.revision < 1 || saved.revision <= revision) {
      throw new ApiError({ status: 502, code: 'invalid_shared_plan_response', inputSaved: false })
    }
    return saved
  }

  createPoWChallenge(purpose: components['schemas']['PoWChallengeRequest']['purpose'], token?: string, signal?: AbortSignal) {
    return this.request<components['schemas']['PoWChallenge']>('/pow/challenges', { method: 'POST', token, body: { purpose }, signal })
  }

  listRegistrationCodes(token: string) {
    return this.request<components['schemas']['RegistrationCodeList']>('/admin/registration-codes', { token })
  }

  createRegistrationCode(token: string) {
    return this.request<components['schemas']['RegistrationCodeCreated']>('/admin/registration-codes', { method: 'POST', token })
  }

  revokeRegistrationCode(token: string, id: string) {
    return this.request<void>(`/admin/registration-codes/${encodeURIComponent(id)}`, { method: 'DELETE', token })
  }

  getAIConfig(token: string) {
    return this.request<components['schemas']['AIConfig']>('/admin/ai-config', { token })
  }

  updateAIConfig(token: string, body: components['schemas']['UpdateAIConfigRequest']) {
    return this.request<components['schemas']['AIConfig']>('/admin/ai-config', { method: 'PUT', token, body })
  }

  listAdminAudit(token: string) {
    return this.request<components['schemas']['AdminAuditList']>('/admin/audit', { token })
  }

  register(body: RegisterBody) {
    return this.request<User>('/users', { method: 'POST', body })
  }

  login(body: LoginBody) {
    return this.request<Session>('/sessions', {
      method: 'POST',
      body,
    })
  }

  me(token: string) {
    return this.request<User>('/users/me', { token })
  }

  logout(token: string) {
    return this.request<void>('/sessions/current', { method: 'DELETE', token })
  }

  listTrips(token: string, offset = 0, limit = 50) {
    return this.request<TripPage>(`/trips?limit=${limit}&offset=${offset}`, { token })
  }

  createTrip(token: string, body: CreateTripBody) {
    return this.request<Trip>('/trips', { method: 'POST', token, body })
  }

  getTrip(token: string, id: string) {
    return this.request<Trip>(`/trips/${encodeURIComponent(id)}`, { token })
  }

  pinTrip(token: string, id: string) {
    return this.request<void>(`/trips/${encodeURIComponent(id)}/pin`, { method: 'PUT', token })
  }

  unpinTrip(token: string, id: string) {
    return this.request<void>(`/trips/${encodeURIComponent(id)}/pin`, { method: 'DELETE', token })
  }

  removeTrip(token: string, id: string) {
    return this.request<{ removed: 'trip' | 'left' }>(`/trips/${encodeURIComponent(id)}`, { method: 'DELETE', token })
  }

  getTripCover(token: string, id: string) {
    return this.request<TripCover>(`/trips/${encodeURIComponent(id)}/cover`, { token })
  }

  saveTripCover(token: string, id: string, body: SaveTripCoverBody) {
    return this.request<TripCover>(`/trips/${encodeURIComponent(id)}/cover`, { method: 'PUT', token, body, timeoutMs: 30_000 })
  }

  deleteTripCover(token: string, id: string) {
    return this.request<void>(`/trips/${encodeURIComponent(id)}/cover`, { method: 'DELETE', token })
  }

  updateIdea(token: string, trip: Trip, body: UpdateIdeaBody) {
    return this.request<Trip>(`/trips/${encodeURIComponent(trip.id)}/idea`, {
      method: 'PUT', token, body,
    })
  }

  listTripPlaces(token: string, tripId: string) {
    return this.request<TripPlaceList>(`/trips/${encodeURIComponent(tripId)}/places`, { token })
  }

  resolveTripPlace(token: string, tripId: string, key: string, body: ResolveTripPlaceBody, signal?: AbortSignal) {
    return this.request<TripPlace>(`/trips/${encodeURIComponent(tripId)}/places/${encodeURIComponent(key)}`, {
      method: 'PUT', token, body, timeoutMs: 70_000, signal,
    })
  }

  listTripImages(token: string, tripId: string) {
    return this.request<TripImageList>(`/trips/${encodeURIComponent(tripId)}/images`, { token })
  }

  resolveTripImage(token: string, tripId: string, key: string, body: ResolveTripImageBody, signal?: AbortSignal) {
    return this.request<TripImage>(`/trips/${encodeURIComponent(tripId)}/images/${encodeURIComponent(key)}`, {
      method: 'PUT', token, body, timeoutMs: 40_000, signal,
    })
  }

  getPlanning(token: string, tripId: string) {
    return this.request<PlanningState>(`/trips/${encodeURIComponent(tripId)}/planning`, { token })
  }

  discuss(token: string, tripId: string, body: DiscussBody) {
    return this.request<PlanningState>(`/trips/${encodeURIComponent(tripId)}/messages`, {
      method: 'POST', token, body, timeoutMs: 330_000,
    })
  }

  confirmAssumptions(token: string, tripId: string, body: ConfirmBody) {
    return this.request<PlanningState>(`/trips/${encodeURIComponent(tripId)}/assumptions`, {
      method: 'PUT', token, body,
    })
  }

  publish(token: string, tripId: string, body: PublishBody) {
    return this.request<PublishedPlan>(`/trips/${encodeURIComponent(tripId)}/plan`, {
      method: 'POST', token, body,
    })
  }

  getPublished(token: string, tripId: string) {
    return this.request<PublishedPlan>(`/trips/${encodeURIComponent(tripId)}/plan`, { token })
  }

  createInvitation(token: string, tripId: string) {
    return this.request<CreatedInvitation>(`/trips/${encodeURIComponent(tripId)}/invitations`, { method: 'POST', token, body: {} })
  }

  revokeInvitation(token: string, tripId: string, invitationId: string) {
    return this.request<void>(`/trips/${encodeURIComponent(tripId)}/invitations/${encodeURIComponent(invitationId)}`, { method: 'DELETE', token })
  }

  // Public preview: the invitation credential is the only authorization.
  previewInvitation(invitationToken: string) {
    return this.request<InvitationPreview>(`/invitations/${encodeURIComponent(invitationToken)}`)
  }

  acceptInvitation(token: string, invitationToken: string) {
    return this.request<AcceptInvitationResponse>(`/invitations/${encodeURIComponent(invitationToken)}/accept`, { method: 'POST', token, body: {} })
  }

  getNegotiation(token: string, tripId: string, afterCursor = 0, signal?: AbortSignal) {
    return this.request<NegotiationSnapshot | undefined>(`/trips/${encodeURIComponent(tripId)}/negotiation?after_cursor=${afterCursor}`, { token, signal })
  }

  listDiscussionMessages(token: string, tripId: string, limit = 30, beforeSequence = 0, signal?: AbortSignal) {
    const query = new URLSearchParams({ limit: String(limit), before_sequence: String(beforeSequence) })
    return this.request<components['schemas']['DiscussionMessageList']>(`/trips/${encodeURIComponent(tripId)}/discussion?${query}`, { token, signal })
  }

  createDiscussionMessage(token: string, tripId: string, body: CreateDiscussionMessageBody, signal?: AbortSignal) {
    return this.request<DiscussionMessage>(`/trips/${encodeURIComponent(tripId)}/discussion/messages`, { method: 'POST', token, body, signal })
  }

  invokeDiscussionAI(token: string, tripId: string, body: DiscussionAIRequest, signal?: AbortSignal) {
    return this.request<AICall>(`/trips/${encodeURIComponent(tripId)}/discussion/ai`, { method: 'POST', token, body, timeoutMs: 330_000, signal })
  }

  createRequirement(token: string, tripId: string, body: CreateRequirementBody) {
    return this.request<MemberRequirement>(`/trips/${encodeURIComponent(tripId)}/requirements`, { method: 'POST', token, body })
  }

  withdrawRequirement(token: string, tripId: string, requirementId: string) {
    return this.request<void>(`/trips/${encodeURIComponent(tripId)}/requirements/${encodeURIComponent(requirementId)}`, { method: 'DELETE', token })
  }

  setPosition(token: string, tripId: string, body: SetPositionBody) {
    return this.request<components['schemas']['MemberPosition']>(`/trips/${encodeURIComponent(tripId)}/positions`, { method: 'PUT', token, body })
  }

  createCandidate(token: string, tripId: string, body: CreateCandidateBody) {
    return this.request<PlaceCandidate>(`/trips/${encodeURIComponent(tripId)}/candidates`, { method: 'POST', token, body })
  }

  resolveCandidate(token: string, tripId: string, candidateId: string, body: ResolveCandidateBody) {
    return this.request<PlaceCandidate>(`/trips/${encodeURIComponent(tripId)}/candidates/${encodeURIComponent(candidateId)}`, { method: 'PUT', token, body })
  }

  searchPlaces(token: string, query: string, city = '', signal?: AbortSignal) {
    const params = new URLSearchParams({ query, ...(city ? { city } : {}) })
    return this.request<components['schemas']['PlaceList']>(`/places?${params}`, { token, signal })
  }

  async getWalkingRoute(token: string, body: WalkingRouteBody, signal?: AbortSignal): Promise<WalkingRoute> {
    const route = await this.request<WalkingRoute>('/routes/walking', { method: 'POST', token, body, signal })
    const samePoint = (left: WalkingRoute['origin'] | undefined, right: WalkingRoute['origin']) =>
      left?.longitude === right.longitude && left.latitude === right.latitude
    if (route.mode !== 'walking' || route.source !== 'amap' ||
      !Number.isSafeInteger(route.distance_meters) || route.distance_meters < 1 ||
      !Number.isSafeInteger(route.duration_seconds) || route.duration_seconds < 1 ||
      !samePoint(route.origin, body.origin) || !samePoint(route.destination, body.destination)) {
      throw new ApiError({ status: 502, code: 'invalid_json', inputSaved: false })
    }
    return route
  }

  searchImages(token: string, params: {
    query: string
    kind?: 'place' | 'destination' | 'activity' | 'lodging'
    limit?: number
    city?: string
    country?: string
    localQuery?: string
    signal?: AbortSignal
  }) {
    const { query, kind = 'place', limit = 3, city, country, localQuery, signal } = params
    const search = new URLSearchParams({ query, kind, limit: String(limit) })
    if (city?.trim()) search.set('city', city.trim())
    if (country?.trim()) search.set('country', country.trim().toUpperCase())
    if (localQuery?.trim()) search.set('local_query', localQuery.trim())
    return this.request<MediaImageList>(`/media/images?${search}`, { token, signal, timeoutMs: 15_000 })
  }

  getWeather(token: string, query: string, days = 10) {
    const params = new URLSearchParams({ query, days: String(days) })
    return this.request<components['schemas']['WeatherForecast']>(`/weather?${params}`, { token, timeoutMs: 15_000 })
  }

  getWeatherHistory(token: string, query: string, startDate: string, endDate: string) {
    const params = new URLSearchParams({ query, start_date: startDate, end_date: endDate })
    return this.request<components['schemas']['WeatherForecast']>(`/weather/history?${params}`, { token, timeoutMs: 15_000 })
  }

  searchGlobalPlaces(token: string, query: string, city = '', country = '', limit = 3) {
    const params = new URLSearchParams({ query, limit: String(limit), ...(city ? { city } : {}), ...(country ? { country } : {}) })
    return this.request<GlobalPlaceList>(`/places/global?${params}`, { token, timeoutMs: 15_000 })
  }

  assistPlan(token: string, tripId: string, body: PlanAssistantBody, signal?: AbortSignal) {
    return this.request<PlanProposal>(`/trips/${encodeURIComponent(tripId)}/assistant/plan`, { method: 'POST', token, body, timeoutMs: 330_000, signal })
  }

  createPlanProposal(token: string, tripId: string, body: CreatePlanProposalBody) {
    return this.request<PlanProposal>(`/trips/${encodeURIComponent(tripId)}/plan-proposals`, { method: 'POST', token, body })
  }

  confirmPlanProposal(token: string, tripId: string, proposalId: string) {
    return this.request<PlanProposal>(`/trips/${encodeURIComponent(tripId)}/plan-proposals/${encodeURIComponent(proposalId)}/confirm`, { method: 'POST', token, body: {} })
  }

  applyPlanProposal(token: string, tripId: string, proposalId: string, revision: number) {
    return this.requestSharedPlanUpdate(`/trips/${encodeURIComponent(tripId)}/plan-proposals/${encodeURIComponent(proposalId)}/apply`, { method: 'POST', token, body: { revision } }, tripId, revision)
  }

  withdrawPlanProposal(token: string, tripId: string, proposalId: string) {
    return this.request<void>(`/trips/${encodeURIComponent(tripId)}/plan-proposals/${encodeURIComponent(proposalId)}/withdraw`, { method: 'POST', token, body: {} })
  }

  getSharedPlan(token: string, tripId: string) {
    return this.request<SharedPlan>(`/trips/${encodeURIComponent(tripId)}/shared-plan`, { token })
  }

  getSharedPlanHistory(token: string, tripId: string, limit = 20, beforeRevision = 0) {
    const query = new URLSearchParams({ limit: String(limit), before_revision: String(beforeRevision) })
    return this.request<components['schemas']['SharedPlanHistory']>(`/trips/${encodeURIComponent(tripId)}/shared-plan/history?${query}`, { token })
  }

  compareSharedPlan(token: string, tripId: string, fromRevision: number, toRevision: number) {
    const query = new URLSearchParams({ from_revision: String(fromRevision), to_revision: String(toRevision) })
    return this.request<VersionComparison>(`/trips/${encodeURIComponent(tripId)}/shared-plan/compare?${query}`, { token })
  }

  revertSharedPlan(token: string, tripId: string, revision: number, targetRevision: number) {
    return this.requestSharedPlanUpdate(`/trips/${encodeURIComponent(tripId)}/shared-plan/revert`, { method: 'POST', token, body: { revision, target_revision: targetRevision } }, tripId, revision)
  }

  saveSharedPlan(token: string, tripId: string, body: SaveSharedPlanBody) {
    return this.requestSharedPlanUpdate(`/trips/${encodeURIComponent(tripId)}/shared-plan`, { method: 'PUT', token, body }, tripId, body.revision)
  }
}

export const api = new ApiClient()

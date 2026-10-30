import type { components, paths } from '../api/openapi'
import { translate } from '../i18n'
import { platform } from '../platform/runtime'
import { platformFetch } from '../platform/transport'

type User = components['schemas']['User']
type Session = components['schemas']['Session']
type Trip = components['schemas']['Trip']
type TripPage = components['schemas']['TripList']
type PlanDraft = components['schemas']['PlanDraft']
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
    ai_disabled: 'AI 讨论已暂停，你仍可查看计划和确认假设。',
    unauthenticated: '登录已过期，请重新登录。',
    not_found: '没有找到这条出行记录。',
    conflict: '记录刚刚发生了变化，请检查最新内容后再试。',
    invalid_input: '内容还需要调整，请检查标出的事项。',
    invalid_json: '服务返回内容无法读取，请稍后重试。',
    unsupported_media_type: '请求格式与服务约定不符。',
    request_too_large: '内容过长，请精简后再试。',
    rate_limited: '操作稍微频繁了，请稍后再试。',
    dependency_unavailable: 'AI 服务暂时没有完成这次讨论。',
    internal_server_error: '服务暂时遇到问题，请稍后重试。',
  }
  return messages[code] ?? (status >= 500 ? '服务暂时不可用，请稍后重试。' : '操作没有完成，请检查后重试。')
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

export class ApiClient {
  private readonly fetcher: FetchLike
  private readonly baseUrl: string

  constructor(fetcher: FetchLike = platformFetch, baseUrl = platform.apiBaseUrl) {
    this.fetcher = fetcher
    this.baseUrl = baseUrl
  }

  private async request<T>(
    path: string,
    options: {
      method?: string
      token?: string | null
      body?: unknown
      timeoutMs?: number
      signal?: AbortSignal
    } = {},
  ): Promise<T> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000)
    const cancel = () => controller.abort()
    options.signal?.addEventListener('abort', cancel, { once: true })
    if (options.signal?.aborted) controller.abort()
    const headers = new Headers({ Accept: 'application/json' })
    if (options.body !== undefined) headers.set('Content-Type', 'application/json')
    if (options.token) headers.set('Authorization', `Bearer ${options.token}`)

    try {
      const response = await this.fetcher(`${this.baseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers,
        signal: controller.signal,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      })

      if (response.status === 204) return undefined as T
      const payload: unknown = await response.json().catch(() => null)
      if (!response.ok) {
        const error = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {}
        throw new ApiError({
          status: response.status,
          code: typeof error.error === 'string' ? error.error : 'unknown_error',
          inputSaved: error.input_saved === true,
          ...(typeof error.revision === 'number' ? { revision: error.revision } : {}),
        })
      }
      if (payload === null || typeof payload !== 'object') {
        throw new ApiError({ status: 502, code: 'invalid_json', inputSaved: false })
      }
      return payload as T
    } catch (error) {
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

  updateIdea(token: string, trip: Trip, body: UpdateIdeaBody) {
    return this.request<Trip>(`/trips/${encodeURIComponent(trip.id)}/idea`, {
      method: 'PUT', token, body,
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

  getSharedPlan(token: string, tripId: string) {
    return this.request<SharedPlan>(`/trips/${encodeURIComponent(tripId)}/shared-plan`, { token })
  }

  saveSharedPlan(token: string, tripId: string, body: SaveSharedPlanBody) {
    return this.request<SharedPlan>(`/trips/${encodeURIComponent(tripId)}/shared-plan`, { method: 'PUT', token, body })
  }
}

export const api = new ApiClient()

export function getAssumptionIds(draft: PlanDraft | null) {
  return draft?.assumptions?.map((assumption) => assumption.id) ?? []
}

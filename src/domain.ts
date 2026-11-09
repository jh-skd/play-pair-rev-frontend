import type { components } from './api/openapi'

export type User = components['schemas']['User']
export type Session = components['schemas']['Session']
export type Trip = components['schemas']['Trip']
export type TripPage = components['schemas']['TripList']
export type PlanningMessage = components['schemas']['PlanningMessage']
export type PlanActivity = components['schemas']['PlanActivity']
export type PlanSource = components['schemas']['PlanSource']
export type PlanDraft = components['schemas']['PlanDraft']
export type PublishedPlan = components['schemas']['PublishedPlan']
export type PlanningState = components['schemas']['PlanningState']
export type SharedPlan = components['schemas']['SharedPlan']
export type CreatedInvitation = components['schemas']['CreatedInvitation']
export type InvitationPreview = components['schemas']['InvitationPreview']

export type PlanTodo = components['schemas']['PlanTodo']

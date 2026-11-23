import { useCallback, useState } from 'react'

const STORAGE_KEY = 'playpair.layout.v1'
const WORKBENCH_KEY = 'playpair.workbench-width.v1'

export const LIST_MIN = 240
export const LIST_MAX = 460
export const LIST_DEFAULT = 280

export type LayoutPrefs = {
  listWidth: number
  listCollapsed: boolean
  toolsCollapsed: boolean
}

export const DEFAULT_LAYOUT: LayoutPrefs = { listWidth: LIST_DEFAULT, listCollapsed: false, toolsCollapsed: false }

export function clampListWidth(value: number) {
  return Math.round(Math.min(LIST_MAX, Math.max(LIST_MIN, value)))
}

export function loadLayoutPrefs(): LayoutPrefs {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return DEFAULT_LAYOUT
    const value = parsed as Partial<LayoutPrefs>
    return {
      listWidth: typeof value.listWidth === 'number' && Number.isFinite(value.listWidth) ? clampListWidth(value.listWidth) : LIST_DEFAULT,
      listCollapsed: value.listCollapsed === true,
      toolsCollapsed: value.toolsCollapsed === true,
    }
  } catch {
    return DEFAULT_LAYOUT
  }
}

export function saveLayoutPrefs(patch: Partial<LayoutPrefs>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...loadLayoutPrefs(), ...patch }))
  } catch {
    // Layout still applies for this session.
  }
}

export function resetLayoutPrefs() {
  try {
    localStorage.removeItem(STORAGE_KEY)
    localStorage.removeItem(WORKBENCH_KEY)
  } catch {
    // Nothing to clear.
  }
}

export function useLayoutPrefs() {
  const [prefs, setPrefs] = useState<LayoutPrefs>(loadLayoutPrefs)
  const update = useCallback((patch: Partial<LayoutPrefs>) => {
    const next = { ...prefs, ...patch }
    if (typeof patch.listWidth === 'number') next.listWidth = clampListWidth(patch.listWidth)
    setPrefs(next)
    saveLayoutPrefs(next)
  }, [prefs])
  return [prefs, update] as const
}

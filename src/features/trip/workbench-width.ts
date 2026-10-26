import { useCallback, useState } from 'react'

const STORAGE_KEY = 'playpair.workbench-width.v1'
export const WORKBENCH_MIN = 260
export const WORKBENCH_MAX = 620
export const WORKBENCH_DEFAULT = 340

function clamp(value: number) {
  return Math.round(Math.min(WORKBENCH_MAX, Math.max(WORKBENCH_MIN, value)))
}

function storedWidth() {
  try {
    const value = Number(localStorage.getItem(STORAGE_KEY))
    return Number.isFinite(value) && value > 0 ? clamp(value) : WORKBENCH_DEFAULT
  } catch {
    return WORKBENCH_DEFAULT
  }
}

/** Width of the chat workbench column, remembered on this device across chats. */
export function useWorkbenchWidth() {
  const [width, setWidth] = useState(storedWidth)
  const update = useCallback((next: number) => {
    const value = clamp(next)
    setWidth(value)
    try { localStorage.setItem(STORAGE_KEY, String(value)) } catch { /* Width still applies for this view. */ }
  }, [])
  return [width, update] as const
}

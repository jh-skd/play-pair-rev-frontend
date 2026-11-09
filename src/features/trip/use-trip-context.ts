import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { components } from '../../api/openapi'
import { ApiError, api } from '../../lib/api'

type Snapshot = components['schemas']['NegotiationSnapshot']

/** A full read is necessary because joining a trip need not advance its discussion cursor. */
export function useTripContext(token: string, tripId: string | undefined, enabled: boolean, onUnauthorized: () => void) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [failed, setFailed] = useState(false)
  const unauthorized = useRef(onUnauthorized)
  useLayoutEffect(() => { unauthorized.current = onUnauthorized }, [onUnauthorized])

  useEffect(() => {
    if (!enabled || !tripId) return
    let stopped = false
    let inFlight = false
    let denied = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | undefined
    async function poll() {
      if (stopped || inFlight || document.hidden || denied || !tripId) return
      clearTimeout(timer)
      inFlight = true
      controller = new AbortController()
      try {
        const next = await api.getNegotiation(token, tripId, 0, controller.signal)
        if (stopped || controller.signal.aborted) return
        if (!next || next.trip_id !== tripId) throw new Error('Invalid trip snapshot')
        setSnapshot(next)
        setFailed(false)
      } catch (error) {
        if (stopped || controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 401) { denied = true; unauthorized.current(); return }
        if (error instanceof ApiError && error.status === 404) denied = true
        setFailed(true)
      } finally {
        inFlight = false
        if (!stopped && !document.hidden && !denied) timer = setTimeout(() => { void poll() }, 15000)
      }
    }
    const visible = () => { clearTimeout(timer); if (document.hidden) controller?.abort(); else void poll() }
    document.addEventListener('visibilitychange', visible)
    void poll()
    return () => { stopped = true; clearTimeout(timer); controller?.abort(); document.removeEventListener('visibilitychange', visible) }
  }, [token, tripId, enabled])

  return { snapshot: snapshot?.trip_id === tripId ? snapshot : null, failed }
}

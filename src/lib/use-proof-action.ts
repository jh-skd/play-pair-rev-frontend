import { useCallback, useEffect, useRef, useState } from 'react'
import type { components } from '../api/openapi'
import { api, ApiError } from './api'
import { PoWError, solvePoW } from './pow'

type Proof = components['schemas']['PoWProof']
type Purpose = components['schemas']['PoWChallengeRequest']['purpose']

export function useProofAction(context: unknown) {
  const controller = useRef<AbortController | null>(null)
  const [solving, setSolving] = useState(false)
  useEffect(() => () => { controller.current?.abort() }, [context])
  const cancel = useCallback(() => controller.current?.abort(), [])
  const run = async <T,>(purpose: Purpose, operation: (proof?: Proof) => Promise<T>, token?: string): Promise<T> => {
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    const check = () => {
      if (current.signal.aborted) throw new PoWError('cancelled')
    }
    try {
      try { return await operation() } catch (error) {
        if (!(error instanceof ApiError) || !['pow_required', 'pow_invalid'].includes(error.code) || error.inputSaved) throw error
      }
      // A proof can expire or be consumed between solving and submission. Retry only
      // explicit proof rejection, never an uncertain network or provider failure.
      for (let attempt = 0; attempt < 2; attempt++) {
        check()
        setSolving(true)
        const challenge = await api.createPoWChallenge(purpose, token, current.signal).catch((error: unknown) => {
          check()
          throw error
        })
        check()
        if (challenge.purpose !== purpose) throw new PoWError('invalid_challenge')
        let proof: Proof
        try { proof = await solvePoW(challenge, { signal: current.signal }) } catch (error) {
          if (error instanceof PoWError && error.code === 'expired' && attempt === 0) continue
          throw error
        }
        check()
        setSolving(false)
        try { return await operation(proof) } catch (error) {
          if (attempt === 0 && error instanceof ApiError && ['pow_required', 'pow_invalid'].includes(error.code) && !error.inputSaved) continue
          throw error
        }
      }
      throw new PoWError('expired')
    } finally {
      if (controller.current === current) { controller.current = null; setSolving(false) }
    }
  }
  return { run, solving, cancel }
}

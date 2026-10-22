import type { components } from '../api/openapi'
import { findProofBatch } from './pow-core'

const worker = globalThis as unknown as {
  onmessage: ((event: MessageEvent<components['schemas']['PoWChallenge']>) => void) | null
  postMessage: (message: { solution: string } | { error: 'expired' | 'failed' }) => void
}

worker.onmessage = (event) => {
  const challenge = event.data
  let next = 0
  const deadline = Math.min(Date.parse(challenge.expires_at), Date.now() + 300_000)
  const batch = () => {
    if (Date.now() >= deadline) {
      worker.postMessage({ error: 'expired' })
      return
    }
    const solution = findProofBatch(challenge.nonce, challenge.difficulty, next, 2048)
    if (solution !== null) {
      worker.postMessage({ solution })
      return
    }
    next += 2048
    if (!Number.isSafeInteger(next + 2048)) {
      worker.postMessage({ error: 'failed' })
      return
    }
    setTimeout(batch, 0)
  }
  batch()
}

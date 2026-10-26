import type { components } from '../api/openapi'
import { translate } from '../i18n'

type Challenge = components['schemas']['PoWChallenge']
type Proof = components['schemas']['PoWProof']
type PoWErrorCode = 'cancelled' | 'expired' | 'unsupported' | 'invalid_challenge' | 'failed'

const messages: Record<PoWErrorCode, string> = {
  cancelled: '校验已取消，可以重新尝试。',
  expired: '校验已过期，请获取新的校验后重试。',
  unsupported: '当前环境无法运行安全校验，请更新浏览器或使用受支持的桌面版本。',
  invalid_challenge: '无法读取安全校验，请稍后重新尝试。',
  failed: '安全校验未能完成，请稍后重试。',
}

export class PoWError extends Error {
  readonly code: PoWErrorCode

  constructor(code: PoWErrorCode) {
    super(translate(messages[code]))
    this.name = 'PoWError'
    this.code = code
  }
}

export function validateChallenge(challenge: Challenge, now = Date.now()): void {
  if (!challenge || typeof challenge.nonce !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(challenge.nonce)
    || !['registration', 'ai_discussion'].includes(challenge.purpose)
    || !Number.isInteger(challenge.difficulty) || challenge.difficulty < 0 || challenge.difficulty > 64
    || typeof challenge.expires_at !== 'string' || !Number.isFinite(Date.parse(challenge.expires_at))) {
    throw new PoWError('invalid_challenge')
  }
  if (Date.parse(challenge.expires_at) <= now) throw new PoWError('expired')
}

export function solvePoW(challenge: Challenge, options: { signal?: AbortSignal } = {}): Promise<Proof> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) { reject(new PoWError('cancelled')); return }
    try { validateChallenge(challenge) } catch (error) { reject(error); return }
    if (typeof Worker === 'undefined') { reject(new PoWError('unsupported')); return }

    let worker: Worker
    try {
      worker = new Worker(new URL('./pow.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      reject(new PoWError('unsupported'))
      return
    }
    let settled = false
    const finish = (result: Proof | PoWError) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', cancel)
      worker.terminate()
      if (result instanceof PoWError) reject(result)
      else resolve(result)
    }
    const cancel = () => finish(new PoWError('cancelled'))
    const timer = setTimeout(() => finish(new PoWError('expired')), Math.min(Date.parse(challenge.expires_at) - Date.now(), 300_000))
    options.signal?.addEventListener('abort', cancel, { once: true })
    worker.onerror = (event) => { event.preventDefault(); finish(new PoWError('failed')) }
    worker.onmessageerror = () => finish(new PoWError('failed'))
    worker.onmessage = (event: MessageEvent<unknown>) => {
      if (Date.now() >= Date.parse(challenge.expires_at)) { finish(new PoWError('expired')); return }
      const payload = event.data as { solution?: unknown; error?: unknown } | null
      if (payload && typeof payload.solution === 'string' && /^\d{1,16}$/.test(payload.solution)) {
        finish({ nonce: challenge.nonce, solution: payload.solution })
      } else {
        finish(new PoWError(payload?.error === 'expired' ? 'expired' : 'failed'))
      }
    }
    try { worker.postMessage(challenge) } catch { finish(new PoWError('failed')) }
  })
}

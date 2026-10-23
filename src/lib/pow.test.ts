import { afterEach, describe, expect, it, vi } from 'vitest'
import { findProofBatch, hasLeadingZeroBits, sha256 } from './pow-core'
import { PoWError, solvePoW, validateChallenge } from './pow'

const encoder = new TextEncoder()
const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
const challenge = () => ({ nonce: 'challenge', purpose: 'registration' as const, difficulty: 12, expires_at: new Date(Date.now() + 60_000).toISOString() })

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('PoW SHA-256 and canonical protocol', () => {
  it.each([
    ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
  ])('matches independent standard digest for %s', (input, digest) => {
    expect(hex(sha256(encoder.encode(input)))).toBe(digest)
  })

  it('matches Node crypto for UTF-8 and multi-block boundary inputs', () => {
    // Independent expected digests generated with Node crypto, not this solver.
    for (const [input, digest] of [
      ['校验🧭', '6f232c84d7e23f4c40e5f6dad1ce999052fda255f1d6643af6c858881a9e2bd2'],
      ['a'.repeat(55), '9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318'],
      ['b'.repeat(64), 'a0fab1377f49a759b57f63318262ebe89fabfc990e8e93ceac2984561482b9d4'],
      ['c'.repeat(256), '1eda457d1cff3703814cb94ab483bc915bc6c1ee0bcf177c2a4e5617a3621392'],
    ]) {
      expect(hex(sha256(encoder.encode(input)))).toBe(digest)
    }
  })

  it('solves a deterministic backend-format vector without inserting a delimiter', () => {
    const solution = findProofBatch('challenge', 12, 0, 2048)
    expect(solution).toBe('1917')
    expect(hex(sha256(encoder.encode('challenge' + solution))))
      .toBe('000349b4549d36249e4e44adc2f409fcf77b060d74950c8f4b9a5df7088e9a3d')
    expect(findProofBatch('challenge', 12, 0, 1917)).toBeNull()
  })

  it('counts zero bits rather than hexadecimal characters', () => {
    expect(hasLeadingZeroBits(new Uint8Array([0, 0x08]), 12)).toBe(true)
    expect(hasLeadingZeroBits(new Uint8Array([0, 0x08]), 13)).toBe(false)
    expect(hasLeadingZeroBits(new Uint8Array([0xff]), 0)).toBe(true)
    expect(hasLeadingZeroBits(new Uint8Array([0]), 9)).toBe(false)
    expect(hasLeadingZeroBits(new Uint8Array([0]), -1)).toBe(false)
  })
})

class FakeWorker {
  static instance: FakeWorker
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  onmessageerror: (() => void) | null = null
  postMessage = vi.fn()
  terminate = vi.fn()
  constructor() { FakeWorker.instance = this }
}

describe('PoW challenge and worker lifecycle', () => {
  it.each([
    { difficulty: -1 }, { difficulty: 65 }, { difficulty: 1.5 },
    { nonce: '' }, { nonce: '<invalid>' }, { expires_at: 'invalid' }, { purpose: 'unknown' },
  ])('rejects invalid challenge before allocating a worker: %j', (change) => {
    expect(() => validateChallenge({ ...challenge(), ...change } as ReturnType<typeof challenge>)).toThrow(PoWError)
  })

  it('distinguishes expiry and unsupported capabilities', async () => {
    try {
      validateChallenge({ ...challenge(), expires_at: new Date(0).toISOString() })
      throw new Error('Expected the challenge to be expired')
    } catch (error) {
      expect(error).toMatchObject({ code: 'expired' })
    }
    vi.stubGlobal('Worker', undefined)
    await expect(solvePoW(challenge())).rejects.toMatchObject({ code: 'unsupported' })
  })

  it('supports cancellation before work without requiring browser APIs', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(solvePoW(challenge(), { signal: controller.signal })).rejects.toMatchObject({ code: 'cancelled' })
  })

  it('terminates worker on cancellation and does not accept its late result', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const controller = new AbortController()
    const result = solvePoW(challenge(), { signal: controller.signal })
    const worker = FakeWorker.instance
    controller.abort()
    worker.onmessage?.({ data: { solution: '1917' } } as MessageEvent)
    await expect(result).rejects.toMatchObject({ code: 'cancelled' })
    expect(worker.terminate).toHaveBeenCalledTimes(1)
  })

  it('returns only the structured proof and releases worker on success', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const value = challenge()
    const result = solvePoW(value)
    const worker = FakeWorker.instance
    expect(worker.postMessage).toHaveBeenCalledWith(value)
    worker.onmessage?.({ data: { solution: '1917' } } as MessageEvent)
    await expect(result).resolves.toEqual({ nonce: value.nonce, solution: '1917' })
    expect(worker.terminate).toHaveBeenCalledTimes(1)
  })

  it('bounds the work by challenge expiry and releases the worker', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('Worker', FakeWorker)
    const result = solvePoW({ ...challenge(), expires_at: new Date(Date.now() + 100).toISOString() })
    const rejection = expect(result).rejects.toMatchObject({ code: 'expired' })
    await vi.advanceTimersByTimeAsync(101)
    await rejection
    expect(FakeWorker.instance.terminate).toHaveBeenCalledOnce()
  })

  it('rejects malformed worker output safely', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const result = solvePoW(challenge())
    FakeWorker.instance.onmessage?.({ data: { solution: {} } } as MessageEvent)
    await expect(result).rejects.toMatchObject({ code: 'failed' })
    expect(FakeWorker.instance.terminate).toHaveBeenCalledOnce()
  })
})

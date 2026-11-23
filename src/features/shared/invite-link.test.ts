import { describe, expect, it } from 'vitest'
import { isLocalInviteHost, parseInviteToken } from './invite-link'

describe('trip invitation sharing', () => {
  const token = 'A'.repeat(42) + 'b'

  it.each(['localhost', 'preview.localhost', '127.0.0.1', '127.2.3.4', '[::1]', '::1', '0.0.0.0'])('identifies %s as a device-local invitation host', (hostname) => {
    expect(isLocalInviteHost(hostname)).toBe(true)
  })

  it.each(['play-pair.iridoporth.top', 'localhost.example.com', 'example.com', '192.168.1.2'])('does not describe %s as loopback-only', (hostname) => {
    expect(isLocalInviteHost(hostname)).toBe(false)
  })

  it('accepts the same full invitation code or share link without shortening the credential', () => {
    expect(parseInviteToken(`  ${token}  `)).toBe(token)
    expect(parseInviteToken(`https://playpair.example/invite/${token}`)).toBe(token)
    expect(parseInviteToken(`https://playpair.example/#/invite/${token}`)).toBe(token)
    expect(parseInviteToken('123456')).toBeNull()
  })

  it.each([token.slice(0, -1), token + 'c', `https://playpair.example/invite/${token}c`, `https://playpair.example/invite/${token.slice(0, -1)}`])('rejects a shortened or extended credential: %s', (input) => {
    expect(parseInviteToken(input)).toBeNull()
  })
})

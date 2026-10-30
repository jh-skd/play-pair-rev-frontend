import { platform } from '../../platform/runtime'

const TOKEN = /^[A-Za-z0-9_-]{43}$/

/** Web shares a link; the desktop app has no public origin, so it shares the credential itself. */
export function inviteShareText(invitationToken: string) {
  return platform.isDesktop ? invitationToken : `${location.origin}/invite/${invitationToken}`
}

/** Accepts a pasted invite link (browser or hash route) or the bare credential. */
export function parseInviteToken(input: string) {
  const text = input.trim()
  if (TOKEN.test(text)) return text
  const match = /\/invite\/([A-Za-z0-9_-]{43})(?:[/?#]|$)/.exec(text)
  return match ? match[1] : null
}

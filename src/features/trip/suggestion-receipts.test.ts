import { describe, expect, it } from 'vitest'
import { parseSuggestionReads, suggestionReadKey, suggestionVersion } from './suggestion-receipts'

describe('personal suggestion receipts', () => {
  it('requires both an account and a trip and cannot alias IDs containing separators', () => {
    expect(suggestionReadKey('owner')).toBeNull()
    expect(suggestionReadKey('', 'trip')).toBeNull()
    expect(suggestionReadKey('a:b', 'c')).not.toBe(suggestionReadKey('a', 'b:c'))
    expect(suggestionReadKey('owner', 'a')).not.toBe(suggestionReadKey('member', 'a'))
  })
  it('keys a receipt by identity and exact text, not order or the revision of the rest of the plan', () => {
    const tip = { id: 'arrival', text: 'Meet at nine.' }
    const version = suggestionVersion(tip)
    expect(suggestionVersion({ ...tip })).toBe(version)
    expect(suggestionVersion({ ...tip, text: 'Meet at ten.' })).not.toBe(version)
    expect(suggestionVersion({ ...tip, id: 'another' })).not.toBe(version)
    expect(version).not.toContain(tip.text)
    expect(parseSuggestionReads(JSON.stringify([version])).has(version)).toBe(true)
  })
  it('ignores missing, damaged or invalid receipts', () => {
    for (const raw of [null, '{bad', 'null', '42', '{}']) expect(parseSuggestionReads(raw).size).toBe(0)
    expect([...parseSuggestionReads('[null,"abc",{},"abc"]')]).toEqual(['abc'])
  })
})

import { describe, expect, it } from 'vitest'
import { normalizePlaceSearch, placeSearchKeyword } from './place-search'

describe('map place search contract limits', () => {
  it('requires an explicit city and keyword and trims the submitted strings', () => {
    expect(normalizePlaceSearch('  Hangzhou  ', '  West Lake  ')).toEqual({ city: 'Hangzhou', query: 'West Lake' })
    expect(normalizePlaceSearch(' ', 'West Lake')).toBeNull()
    expect(normalizePlaceSearch('Hangzhou', ' ')).toBeNull()
  })
  it('accepts exactly 40 city and 80 keyword characters but blocks longer requests', () => {
    expect(normalizePlaceSearch('杭'.repeat(40), '湖'.repeat(80))).not.toBeNull()
    expect(normalizePlaceSearch('杭'.repeat(41), '湖')).toBeNull()
    expect(normalizePlaceSearch('杭', '湖'.repeat(81))).toBeNull()
  })
  it('conservatively bounds astral input without splitting a Unicode character in itinerary suggestions', () => {
    const keyword = placeSearchKeyword('a'.repeat(79) + '🌳' + 'park')
    expect(keyword).toBe('a'.repeat(79))
    expect(placeSearchKeyword('🌳'.repeat(41))).toBe('🌳'.repeat(40))
    expect(normalizePlaceSearch('🌳'.repeat(21), 'park')).toBeNull()
    expect(placeSearchKeyword('lake')).toBe('lake')
  })
})

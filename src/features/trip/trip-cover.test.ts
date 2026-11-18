import { describe, expect, it } from 'vitest'
import { loadTripCover, removeTripCover, saveTripCover, type TripCover } from './trip-cover'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  }
}

const cover: TripCover = {
  dataUrl: 'data:image/jpeg;base64,AAAA',
  sourceType: 'third_party',
  sourceName: '示例来源',
  sourceUrl: 'https://example.test/photo/1',
  author: '示例作者',
}

describe('trip covers', () => {
  it('stores and reloads a cover by trip', () => {
    const storage = memoryStorage()
    expect(saveTripCover('trip-a', cover, storage)).toBe(true)
    expect(loadTripCover('trip-a', storage)).toEqual(cover)
    expect(loadTripCover('trip-b', storage)).toBeNull()
  })

  it('rejects invented or unsafe third-party sources and non-image data', () => {
    const storage = memoryStorage()
    expect(saveTripCover('trip-a', { ...cover, sourceUrl: 'javascript:alert(1)' }, storage)).toBe(false)
    expect(saveTripCover('trip-a', { ...cover, sourceName: '  ' }, storage)).toBe(false)
    expect(saveTripCover('trip-a', { ...cover, dataUrl: 'https://example.test/a.jpg' }, storage)).toBe(false)
    expect(loadTripCover('trip-a', storage)).toBeNull()
  })

  it('allows a self-taken cover without an original URL', () => {
    const storage = memoryStorage()
    const self = { ...cover, sourceType: 'self' as const, sourceName: '本人拍摄', sourceUrl: '' }
    expect(saveTripCover('trip-a', self, storage)).toBe(true)
    expect(loadTripCover('trip-a', storage)).toEqual(self)
  })

  it('removes only the selected trip cover', () => {
    const storage = memoryStorage()
    saveTripCover('trip-a', cover, storage)
    saveTripCover('trip-b', cover, storage)
    removeTripCover('trip-a', storage)
    expect(loadTripCover('trip-a', storage)).toBeNull()
    expect(loadTripCover('trip-b', storage)).toEqual(cover)
  })
})

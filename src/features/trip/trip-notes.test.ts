import { describe, expect, it } from 'vitest'
import { loadTripNote, saveTripNote } from './trip-notes'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    removeItem: (key: string) => { values.delete(key) },
  }
}

describe('trip notes', () => {
  it('isolates notes by trip and keeps line breaks', () => {
    const storage = memoryStorage()
    saveTripNote('trip-a', '带雨伞\n订餐厅', storage)
    saveTripNote('trip-b', '还车', storage)
    expect(loadTripNote('trip-a', storage)).toBe('带雨伞\n订餐厅')
    expect(loadTripNote('trip-b', storage)).toBe('还车')
    expect(loadTripNote('trip-c', storage)).toBe('')
  })

  it('removes the entry when the note becomes empty', () => {
    const storage = memoryStorage()
    saveTripNote('trip-a', '临时记录', storage)
    saveTripNote('trip-a', '   ', storage)
    expect(loadTripNote('trip-a', storage)).toBe('')
  })

  it('falls back to empty notes when stored JSON is corrupt or not an object', () => {
    const corrupt = memoryStorage()
    corrupt.setItem('playpair.trip-notes.v1', '{not json')
    expect(loadTripNote('trip-a', corrupt)).toBe('')

    const array = memoryStorage()
    array.setItem('playpair.trip-notes.v1', '["wrong"]')
    expect(loadTripNote('trip-a', array)).toBe('')

    const mixed = memoryStorage()
    mixed.setItem('playpair.trip-notes.v1', JSON.stringify({ 'trip-a': 3, 'trip-b': 'ok' }))
    expect(loadTripNote('trip-a', mixed)).toBe('')
    expect(loadTripNote('trip-b', mixed)).toBe('ok')
  })
})

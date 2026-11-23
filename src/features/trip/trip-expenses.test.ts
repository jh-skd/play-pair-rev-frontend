import { describe, expect, it } from 'vitest'
import { loadTripExpenses, saveTripExpenses } from './trip-expenses'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  }
}

describe('trip expenses', () => {
  it('keeps expenses isolated by trip and preserves order', () => {
    const storage = memoryStorage()
    saveTripExpenses('trip-a', [{ id: '1', label: '午餐', amount: 80 }, { id: '2', label: '门票', amount: 120 }], storage)
    saveTripExpenses('trip-b', [{ id: '3', label: '打车', amount: 35 }], storage)
    expect(loadTripExpenses('trip-a', storage)).toEqual([{ id: '1', label: '午餐', amount: 80 }, { id: '2', label: '门票', amount: 120 }])
    expect(loadTripExpenses('trip-b', storage)).toHaveLength(1)
    expect(loadTripExpenses('trip-c', storage)).toEqual([])
  })

  it('removes the trip entry when no expenses remain', () => {
    const storage = memoryStorage()
    saveTripExpenses('trip-a', [{ id: '1', label: '午餐', amount: 80 }], storage)
    saveTripExpenses('trip-a', [], storage)
    expect(loadTripExpenses('trip-a', storage)).toEqual([])
  })

  it('drops corrupt entries without failing the whole board', () => {
    const storage = memoryStorage()
    storage.setItem('playpair.trip-expenses.v1', JSON.stringify({
      'trip-a': [{ id: '1', label: 'ok', amount: 20 }, { id: 2, label: 'bad', amount: '20' }],
      'trip-b': 'wrong',
    }))
    expect(loadTripExpenses('trip-a', storage)).toEqual([{ id: '1', label: 'ok', amount: 20 }])
    expect(loadTripExpenses('trip-b', storage)).toEqual([])

    const corrupt = memoryStorage()
    corrupt.setItem('playpair.trip-expenses.v1', '{not json')
    expect(loadTripExpenses('trip-a', corrupt)).toEqual([])
  })
})

export const CITY_SEARCH_LIMIT = 40
export const PLACE_SEARCH_LIMIT = 80

export function normalizePlaceSearch(city: string, query: string): { city: string; query: string } | null {
  const result = { city: city.trim(), query: query.trim() }
  // UTF-16 limits are conservative compared with the service's Unicode rune limits.
  return result.city && result.query && result.city.length <= CITY_SEARCH_LIMIT && result.query.length <= PLACE_SEARCH_LIMIT ? result : null
}

export function placeSearchKeyword(value: string): string {
  let result = ''
  for (const character of value) {
    if (result.length + character.length > PLACE_SEARCH_LIMIT) break
    result += character
  }
  return result
}

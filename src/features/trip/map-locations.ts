import type { PlanActivity } from '../../domain'

const timezoneCountries: Record<string, string> = {
  'Asia/Shanghai': 'CN', 'Asia/Tokyo': 'JP', 'Asia/Seoul': 'KR',
  'Asia/Hong_Kong': 'HK', 'Asia/Macau': 'MO', 'Asia/Taipei': 'TW',
  'Asia/Bangkok': 'TH', 'Asia/Singapore': 'SG', 'Asia/Kuala_Lumpur': 'MY',
  'Asia/Jakarta': 'ID', 'Asia/Manila': 'PH', 'Asia/Ho_Chi_Minh': 'VN',
  'Asia/Kolkata': 'IN', 'Asia/Dubai': 'AE',
  'Europe/London': 'GB', 'Europe/Paris': 'FR', 'Europe/Berlin': 'DE',
  'Europe/Rome': 'IT', 'Europe/Madrid': 'ES', 'Europe/Amsterdam': 'NL',
  'Europe/Zurich': 'CH', 'Europe/Vienna': 'AT', 'Europe/Lisbon': 'PT',
  'Europe/Prague': 'CZ', 'Europe/Warsaw': 'PL', 'Europe/Stockholm': 'SE',
  'Europe/Oslo': 'NO', 'Europe/Copenhagen': 'DK', 'Europe/Helsinki': 'FI',
  'Europe/Athens': 'GR', 'Europe/Istanbul': 'TR',
  'America/New_York': 'US', 'America/Chicago': 'US', 'America/Denver': 'US',
  'America/Los_Angeles': 'US', 'America/Vancouver': 'CA', 'America/Toronto': 'CA',
  'America/Mexico_City': 'MX', 'America/Sao_Paulo': 'BR',
  'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU',
  'Pacific/Auckland': 'NZ', 'Africa/Cairo': 'EG', 'Africa/Johannesburg': 'ZA',
}

const poiTerms: Record<string, string> = {
  公园: 'Park', 公園: 'Park', 市场: 'Market', 市場: 'Market',
  温泉街: 'Onsen Street', 温泉: 'Onsen', 溫泉: 'Onsen',
  啤酒博物馆: 'Beer Museum', 啤酒博物館: 'Beer Museum',
  博物馆: 'Museum', 博物館: 'Museum', 美术馆: 'Art Museum', 美術館: 'Art Museum',
  动物园: 'Zoo', 動物園: 'Zoo', 水族馆: 'Aquarium', 水族館: 'Aquarium',
  牧场: 'Farm', 牧場: 'Farm', 滑雪场: 'Ski Resort', 滑雪場: 'Ski Resort',
  展望台: 'Observation Deck', 缆车: 'Ropeway', 纜車: 'Ropeway',
  机场: 'Airport', 機場: 'Airport', 车站: 'Station', 車站: 'Station',
  神社: 'Shrine', 城堡: 'Castle', 酒店: 'Hotel', 旅馆: 'Ryokan', 旅館: 'Ryokan',
  运河: 'Canal', 運河: 'Canal', 老街: 'Old Street', 瀑布: 'Waterfall',
  森林: 'Forest', 港口: 'Port', 站前: 'Station',
}

const genericParts = new Set([
  '温泉街', '酒店', '旅馆', '旅館', '市区', '一带', '自由活动', '购物',
  '美食', '散步', '散策', '办理入住', '入住', '晚餐', '午餐', '早餐',
  '休息', '返回', '出发', '机场', '车站', '站前',
])

const compoundSeparator = /→|->|—|–|至|到|\/|／|、|,|，|・|·|\+|＋/

export function cleanLocationName(value: string): string {
  return value.replace(/[（(][^）)]*[）)]/g, ' ').replace(/\s+/g, ' ').trim()
}

const transitSeparator = /→|->|—|–|至/
const diningWords = /本地餐馆|餐馆|餐厅|饭馆|菜馆|食店|大排档|农家菜|晚餐|午餐|早餐|早茶|茶楼|私房菜|鱼生馆|小吃|烤肉|会席|料理/
const lodgingWords = /民宿|酒店|旅馆|旅館|住处|入住|休息/
const genericArrangementParts = /本地餐馆|餐馆|餐厅|饭馆|菜馆|食店|大排档|农家菜|晚餐|午餐|早餐|早茶|茶楼|私房菜|鱼生馆|小吃|烤肉|会席|料理|民宿|酒店|旅馆|旅館|住处|入住|休息|集合|自由活动|车站|机场|附近|一带|周边/g
const mappableSuffix = /(园|塔|寺|宫|馆|桥|山|湖|岛|街|路|市场|公园|广场|峡谷|瀑布|温泉)$/

/** "佛山站 → 郴州西站" must be resolved as two endpoints, never as one place. */
export function transitEndpoints(location: string): [string, string] | null {
  const parts = transitSegments(location)
  return parts && parts.length === 2 ? [parts[0], parts[1]] : null
}

/** Multi-leg rows such as "札幌 → 新千岁机场 → 上海" keep every endpoint. */
export function transitSegments(location: string): string[] | null {
  const cleaned = cleanLocationName(location)
  const parts = cleaned.split(transitSeparator).map((part) => part.trim()).filter(Boolean)
  return parts.length >= 2 ? parts : null
}

/** Parts of a compound itinerary row that should not become map markers. */
export function isGenericMapPart(value: string): boolean {
  const cleaned = cleanLocationName(value).trim()
  if (!cleaned) return true
  if (genericParts.has(cleaned)) return true
  if (/(散策|自由活动|购物|休息)$/u.test(cleaned)) return true
  if (/视.*(航班|时间|天气|情况)|可缩减|待定|机动|预约|视情况/u.test(cleaned)) return true
  return isGenericArrangement(cleaned)
}

/**
 * A meal or lodging row without a venue name should stay in the itinerary but
 * must not be pinned to a town centre. Keep rows that still name a street,
 * park, museum or other mappable subject.
 */
export function isGenericArrangement(location: string): boolean {
  const cleaned = cleanLocationName(location)
  if (!diningWords.test(cleaned) && !lodgingWords.test(cleaned)) return false
  const remaining = cleaned.replace(genericArrangementParts, ' ').replace(/[+＋、,，/／·・]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!remaining) return true
  // A named street, park, museum or garden is a mappable subject; a town or
  // village prefix alone is not the restaurant itself.
  return !mappableSuffix.test(remaining)
}

export function isStationName(value: string): boolean {
  return /(国际机场|机场|火车站|高铁站|车站|站)$/u.test(value.trim())
}

export function countryForTimezone(timezone: string): string {
  return timezoneCountries[timezone.trim()] ?? ''
}

/**
 * Prefer the destination named after a departure marker. A title such as
 * 佛山出发·郴州 or 广州—长沙 must not cover the origin city.
 */
const countryDestinations = new Set([
  '日本', '中国', '中國', '韩国', '韓國', '泰国', '泰國', '新加坡', '马来西亚', '馬來西亞',
  '法国', '法國', '英国', '英國', '德国', '德國', '意大利', '西班牙', '美国', '美國',
  '加拿大', '澳大利亚', '澳大利亞', '新西兰', '紐西蘭', '越南', '印度尼西亚', '印度尼西亞',
])

/** A country cover is too generic when the trip names a city or region. */
function mostSpecific(destinations: string[]): string {
  return destinations.find((destination) => !countryDestinations.has(destination)) ?? destinations[0] ?? ''
}

export function coverDestination(destinations: string[], title = ''): string {
  const cleaned = destinations.map(cleanLocationName).filter(Boolean)
  if (!cleaned.length) return ''
  const departure = title.search(/出发/u)
  if (departure >= 0) {
    const suffix = title.slice(departure + 2)
    const named = cleaned.find((destination) => suffix.includes(destination))
    if (named) return mostSpecific([named, ...cleaned.filter((item) => item !== named)])
  }
  const arrow = title.match(/[—–\-→]\s*([^—–\-→]+)/u)
  if (arrow) {
    const named = cleaned.find((destination) => arrow[1].includes(destination))
    if (named) return mostSpecific([named, ...cleaned.filter((item) => item !== named)])
  }
  return mostSpecific(cleaned)
}

export function countryForPlan(timezone: string): string {
  return countryForTimezone(timezone)
}

/** Transit stops such as "上海浦东 → 东京成田（航班待定）" need the arrival side first. */
export function locationParts(location: string): string[] {
  const parenthetical: string[] = []
  const outer = location.replace(/[（(]([^）)]*)[）)]/g, (_, inner: string) => {
    if (/[、・·,，/／]/.test(inner) || inner.trim().length >= 5) parenthetical.push(inner)
    return ' '
  })
  const parts = [outer, ...parenthetical]
    .join('、')
    .split(compoundSeparator)
    .map((part) => part.trim())
    .filter(Boolean)
  return [...new Set(parts)]
}

export function pickCityContext(destinations: string[], activities: PlanActivity[]): string {
  const counts = new Map<string, number>()
  for (const destination of destinations) {
    const name = cleanLocationName(destination)
    if (!name) continue
    let count = 0
    for (const activity of activities) if (activity.location.includes(name)) count++
    counts.set(name, count)
  }
  const ranked = [...counts.entries()].sort((left, right) => right[1] - left[1] || right[0].length - left[0].length)
  return ranked[0]?.[0] ?? cleanLocationName(destinations[0] ?? '')
}

export function cityForLocation(location: string, destinations: string[], fallback: string): string {
  if (fallback && location.includes(fallback)) return fallback
  const matches = destinations
    .map(cleanLocationName)
    .filter((item) => item && location.includes(item))
    .sort((left, right) => right.length - left.length)
  return matches[0] ?? fallback
}

const landmarkSuffix = /(园|塔|寺|宫|馆|桥|山|湖|岛|街|路|市场|公园|广场|峡谷|瀑布|温泉|神社|城堡|运河|港口|堂|城|门|谷)$/u

function specificity(part: string, destinations: string[]): number {
  if (destinations.some((destination) => cleanLocationName(destination) === part)) return 0
  if (genericParts.has(part) || /(?:酒店|旅馆|旅館)$/.test(part)) return 1
  if (Object.keys(poiTerms).some((key) => part.includes(key))) return 3
  if (landmarkSuffix.test(part)) return 3 + (part.length >= 4 ? 1 : 0)
  return 2
}

export type ImageQuery = { text: string; localQuery: string; city: string }

const locationQualifier = /(附近|周边|周邊|一带|一帶|门前|門前|门口|門口)$/

function withoutQualifier(part: string): string {
  const stripped = part.replace(locationQualifier, '').trim()
  return stripped.length >= 2 ? stripped : part
}

/**
 * Attributed images resolve one named place at a time, unlike map lookups that
 * may fall back to a broader area. Rank specific landmarks before cities and
 * transit stops; translation is the server's job, not a city dictionary here.
 */
export function imageQueries(location: string, city: string, destinations: string[]): ImageQuery[] {
  const fallbackCity = cityForLocation(location, destinations, city || cleanLocationName(destinations[0] ?? ''))
  const ranked = locationParts(location)
    .map((part, index) => ({ part, index, score: specificity(part, destinations) }))
    .filter((candidate) => candidate.score >= 2)
    .sort((left, right) => right.score - left.score || right.part.length - left.part.length || right.index - left.index)
  const queries: ImageQuery[] = []
  const seen = new Set<string>()
  for (const { part } of ranked) {
    for (const text of [part, withoutQualifier(part)]) {
      const localQuery = ''
      const queryCity = cityForLocation(text, destinations, fallbackCity)
      const key = `${text}\x00${localQuery}\x00${queryCity}`
      if (seen.has(key)) continue
      seen.add(key)
      queries.push({ text, localQuery, city: queryCity })
      if (queries.length >= 4) return queries
    }
  }
  const fallback = cleanLocationName(location)
  if (!queries.length && fallback) queries.push({ text: fallback, localQuery: '', city: fallbackCity })
  return queries
}


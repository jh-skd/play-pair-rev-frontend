import type { PlanDraft } from '../../domain'
import { getStoredLocale, translate, type Locale } from '../../i18n'

const STORAGE_KEY = 'playpair.trip-inspiration.v1'

export type SavedInspiration = {
  id: string
  title: string
  url: string
  cover_url?: string
  added_at: string
}

export type InspirationSource = {
  key: string
  title: string
  url: string
  platform: string
  excerpt?: string
  cover_url?: string
}

export type SearchIdea = { id: string; label: string; url: string }

export type Season = 'winter' | 'spring' | 'summer' | 'autumn' | 'unknown'

export const seasonLabels: Record<Season, string> = {
  winter: '冬季',
  spring: '春季',
  summer: '夏季',
  autumn: '秋季',
  unknown: '',
}

export function seasonLabel(season: Season, locale: Locale = getStoredLocale()): string {
  const key = seasonLabels[season]
  return key ? translate(key, locale) : ''
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim())
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname)
  } catch {
    return false
  }
}

export function normalizeUrl(value: string): string {
  if (!isHttpUrl(value)) return ''
  const parsed = new URL(value.trim())
  parsed.hash = ''
  return parsed.href
}

const platformRules: Array<[RegExp, string]> = [
  [/(^|\.)xiaohongshu\.com$|(^|\.)xhslink\.com$/, '小红书'],
  [/(^|\.)dianping\.com$/, '大众点评'],
  [/(^|\.)mafengwo\.cn$/, '马蜂窝'],
  [/(^|\.)qyer\.com$/, '穷游'],
  [/(^|\.)ctrip\.com$/, '携程'],
  [/(^|\.)trip\.com$/, 'Trip.com'],
  [/(^|\.)bilibili\.com$/, '哔哩哔哩'],
  [/(^|\.)zhihu\.com$/, '知乎'],
  [/(^|\.)weixin\.qq\.com$/, '微信公众号'],
  [/(^|\.)douyin\.com$/, '抖音'],
  [/(^|\.)wikivoyage\.org$/, 'Wikivoyage'],
  [/(^|\.)wikipedia\.org$/, '维基百科'],
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, 'YouTube'],
]

/** The label users see beside a card; unknown sites fall back to their hostname. */
export function inspirationPlatform(value: string, locale: Locale = getStoredLocale()): string {
  try {
    const host = new URL(value.trim()).hostname.replace(/^www\./, '').toLowerCase()
    for (const [pattern, label] of platformRules) if (pattern.test(host)) return translate(label, locale)
    return host
  } catch {
    return ''
  }
}

export type SourceBrand = {
  key: string
  label: string
  site: string
  background: string
  foreground: string
}

const brandRules: Array<[RegExp, Omit<SourceBrand, 'site'>]> = [
  [/(^|\.)xiaohongshu\.com$|(^|\.)xhslink\.com$/, { key: 'xiaohongshu', label: '小红书', background: '#ff2442', foreground: '#fff7f5' }],
  [/(^|\.)dianping\.com$/, { key: 'dianping', label: '大众点评', background: '#ff6633', foreground: '#fff8f2' }],
  [/(^|\.)mafengwo\.cn$/, { key: 'mafengwo', label: '马蜂窝', background: '#ffd100', foreground: '#463a00' }],
  [/(^|\.)qyer\.com$/, { key: 'qyer', label: '穷游', background: '#1b9e8f', foreground: '#f2fffc' }],
  [/(^|\.)ctrip\.com$/, { key: 'ctrip', label: '携程', background: '#2577e3', foreground: '#f4f8ff' }],
  [/(^|\.)trip\.com$/, { key: 'trip', label: 'Trip.com', background: '#123b8f', foreground: '#f4f8ff' }],
  [/(^|\.)bilibili\.com$/, { key: 'bilibili', label: '哔哩哔哩', background: '#fb7299', foreground: '#fff7fa' }],
  [/(^|\.)zhihu\.com$/, { key: 'zhihu', label: '知乎', background: '#1772f6', foreground: '#f4f8ff' }],
  [/(^|\.)weixin\.qq\.com$/, { key: 'weixin', label: '微信公众号', background: '#07c160', foreground: '#f4fff8' }],
  [/(^|\.)douyin\.com$/, { key: 'douyin', label: '抖音', background: '#161823', foreground: '#f7f7f8' }],
  [/(^|\.)wikivoyage\.org$/, { key: 'wikivoyage', label: 'Wikivoyage', background: '#2f6f5e', foreground: '#f3fffa' }],
  [/(^|\.)wikipedia\.org$/, { key: 'wikipedia', label: '维基百科', background: '#2b2b2b', foreground: '#f7f7f7' }],
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, { key: 'youtube', label: 'YouTube', background: '#ff0033', foreground: '#fff5f6' }],
]

const webPalette = ['#557a4e', '#5f738f', '#8a6f5c', '#6f6285', '#4f7f83', '#8a6a4f']

function hostFor(value: string) {
  try {
    return new URL(value.trim()).hostname.replace(/^www\./, '').toLowerCase()
  } catch {
    return ''
  }
}

/** Source identity for a generated cover when the post has no usable image. */
export function inspirationBrand(value: string, locale: Locale = getStoredLocale()): SourceBrand {
  const host = hostFor(value)
  for (const [pattern, brand] of brandRules) {
    if (pattern.test(host)) return { ...brand, label: translate(brand.label, locale), site: host }
  }
  const weight = [...host].reduce((sum, char) => sum + char.charCodeAt(0), 0)
  const fallback = translate('网页攻略', locale)
  return {
    key: 'web', label: fallback, site: host || fallback,
    background: webPalette[weight % webPalette.length], foreground: '#fffdf8',
  }
}

export function tripSeason(startDate: string): Season {
  const month = Number(startDate.slice(5, 7))
  if (!Number.isInteger(month) || month < 1 || month > 12) return 'unknown'
  if (month === 12 || month <= 2) return 'winter'
  if (month <= 5) return 'spring'
  if (month <= 8) return 'summer'
  return 'autumn'
}

export function tripPlaces(draft: PlanDraft | null): { destinations: string[]; stops: string[] } {
  const destinations = [...new Set((draft?.destinations ?? []).map((value) => value.trim()).filter(Boolean))]
  const destinationNames = new Set(destinations)
  const seen = new Set<string>()
  const stops: string[] = []
  for (const activity of draft?.activities ?? []) {
    const name = activity.location.replace(/[（(][^）)]*[）)]/g, '').trim()
    if (!name || destinationNames.has(name) || seen.has(name) || /→|->|机场/.test(name)) continue
    seen.add(name)
    stops.push(name)
    if (stops.length === 3) break
  }
  return { destinations, stops }
}

function xiaohongshuSearch(query: string) {
  return `https://www.xiaohongshu.com/search_result?keyword=${encodeURIComponent(query)}`
}

/** Context-matched searches; they open the platform's own results page, not copied content. */
export function searchIdeas(draft: PlanDraft | null, locale: Locale = getStoredLocale()): SearchIdea[] {
  const { destinations, stops } = tripPlaces(draft)
  const season = tripSeason(draft?.start_date ?? '')
  const zhSeason = seasonLabels[season]
  const ideas: SearchIdea[] = []
  const add = (label: string, url: string) => {
    if (ideas.some((idea) => idea.url === url)) return
    ideas.push({ id: url, label, url })
  }
  if (locale === 'zh-CN') {
    for (const place of destinations.slice(0, 2)) add(zhSeason ? `${place} ${zhSeason}玩法` : `${place} 玩法`, xiaohongshuSearch(`${place} ${zhSeason}玩法`))
    if (destinations[0]) add(`${destinations[0]} 攻略`, xiaohongshuSearch(`${destinations[0]} 攻略`))
    for (const stop of stops) add(`${stop} 半日路线`, xiaohongshuSearch(`${stop} 半日路线`))
  } else {
    const seasonWord = seasonLabel(season, locale).toLowerCase()
    for (const place of destinations.slice(0, 2)) {
      add(
        seasonWord ? `${place} ${seasonWord} things to do` : `${place} things to do`,
        xiaohongshuSearch(`${place} ${zhSeason}玩法`),
      )
    }
    if (destinations[0]) add(`${destinations[0]} travel guide`, xiaohongshuSearch(`${destinations[0]} 攻略`))
    for (const stop of stops) add(`${stop} half-day route`, xiaohongshuSearch(`${stop} 半日路线`))
  }
  return ideas
}

function cleanExcerpt(value: string) {
  const text = value.replace(/[#>*_`]/g, '').replace(/\s+/g, ' ').trim()
  return text.length > 96 ? `${text.slice(0, 96)}…` : text
}

/** Real sources already cited by this trip; saved links win so a manual cover is not duplicated. */
export function planSourceCards(draft: PlanDraft | null, saved: SavedInspiration[] = [], locale: Locale = getStoredLocale()): InspirationSource[] {
  const savedUrls = new Set(saved.map((item) => normalizeUrl(item.url)).filter(Boolean))
  const seen = new Set<string>()
  const cards: InspirationSource[] = []
  for (const source of draft?.sources ?? []) {
    const url = source.url.trim()
    const normalized = normalizeUrl(url)
    const title = source.title.trim()
    if (!normalized || !title || seen.has(normalized) || savedUrls.has(normalized)) continue
    seen.add(normalized)
    cards.push({
      key: `plan:${normalized}`,
      title,
      url,
      platform: inspirationPlatform(url, locale),
      excerpt: cleanExcerpt(source.excerpt ?? ''),
    })
  }
  return cards
}

export function savedSource(item: SavedInspiration, locale: Locale = getStoredLocale()): InspirationSource {
  return {
    key: `saved:${item.id}`,
    title: item.title,
    url: item.url,
    platform: inspirationPlatform(item.url, locale),
    cover_url: item.cover_url,
  }
}

function readAll(storage: StorageLike): Record<string, SavedInspiration[]> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, SavedInspiration[]> = {}
    for (const [tripId, value] of Object.entries(parsed)) {
      if (!Array.isArray(value)) continue
      const entries = value.flatMap((item): SavedInspiration[] => {
        if (!item || typeof item !== 'object') return []
        const candidate = item as Partial<SavedInspiration>
        if (typeof candidate.id !== 'string' || typeof candidate.title !== 'string' || !candidate.title.trim()) return []
        if (typeof candidate.url !== 'string' || !isHttpUrl(candidate.url)) return []
        const cover = typeof candidate.cover_url === 'string' && isHttpUrl(candidate.cover_url) ? candidate.cover_url : undefined
        return [{
          id: candidate.id,
          title: candidate.title.trim(),
          url: candidate.url.trim(),
          ...(cover ? { cover_url: cover } : {}),
          added_at: typeof candidate.added_at === 'string' ? candidate.added_at : '',
        }]
      })
      if (entries.length) result[tripId] = entries
    }
    return result
  } catch {
    return {}
  }
}

export function loadSavedInspiration(tripId: string, storage: StorageLike | null = defaultStorage()): SavedInspiration[] {
  if (!tripId || !storage) return []
  return readAll(storage)[tripId] ?? []
}

export function saveSavedInspiration(tripId: string, items: SavedInspiration[], storage: StorageLike | null = defaultStorage()): void {
  if (!tripId || !storage) return
  const all = readAll(storage)
  if (items.length) all[tripId] = items
  else delete all[tripId]
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(all))
  } catch {
    // Storage can be unavailable or full; the saved links stay for this session.
  }
}

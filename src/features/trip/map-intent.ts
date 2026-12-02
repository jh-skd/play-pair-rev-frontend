export type MapIntent = { kind: 'open' | 'fit' } | { kind: 'day'; number: number } | { kind: 'place'; name: string }
export type MapRequest = { id: number; intent: MapIntent }

/** Only an explicitly paired origin may receive itinerary pins. Never point a public visitor at localhost. */
export function mapConnectionFor(origin: string) {
  if (origin === 'http://127.0.0.1:5197' || origin === 'http://127.0.0.1:5217') {
    return { origin: 'http://127.0.0.1:5218', route: '/preview-route', settings: 'http://127.0.0.1:5219/' }
  }
  if (origin === 'https://play-pair.iridoporth.top') {
    const map = 'https://play-pair-map.iridoporth.top'
    return { origin: map, route: `${map}/preview-route`, settings: null }
  }
  return null
}
export const mapConnection = typeof window === 'undefined' ? null : mapConnectionFor(window.location.origin)
export const journeyMapEnabled = mapConnection !== null
// Inspect-only commands. Never consume a request to add, remove or reschedule a stop.
export function readMapIntent(raw: string): MapIntent | null {
  const s = raw.trim().replace(/^(?:@(?:ai|playpair)\s*[,，:]?\s*|please\s+|请)+/i, '').replace(/[.!?。！？]+$/, '').trim()
  if (/^(?:(?:open|show|view)(?: me)? (?:the |my |trip )*map|(?:打开|显示|看看?|查看)(?:行程)?地图)$/i.test(s)) return { kind: 'open' }
  if (/^(?:fit (?:all|visible) stops|show (?:me )?(?:all (?:the )?stops|the whole trip)(?: on (?:the )?map)?|(?:显示|查看|看看?)全程)$/i.test(s)) return { kind: 'fit' }
  const d = s.match(/^(?:show|view|map|focus on)(?: me)? day (\d{1,2})(?:['’]s stops| stops)?(?: on (?:the )?map)?$/i) ?? s.match(/^(?:在地图上)?(?:看看?|查看|显示|打开)第([一二两三四五六七八九十]|\d{1,2})天(?:的?(?:地点|安排|地图))?$/)
  if (d) return {kind:'day',number: Number(d[1]) || ('一二三四五六七八九十'.indexOf(d[1].replace('两','二'))+1)}
  const p = s.match(/^(?:show|locate|find)(?: me)? (.{1,100}?) on (?:the )?map$/i) ?? s.match(/^在地图上(?:查看|显示|找到|看看?)(.{1,60})$/)
  if (p && !/[;；]|\b(?:and|then)\b|(?:然后|并且)/i.test(p[1])) return {kind:'place', name:p[1].trim()}
  return null
}

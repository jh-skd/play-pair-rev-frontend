import { cleanLocationName } from './map-locations'

// Names, never coordinates. An alias can identify a POI, not supply or verify its location.
// This initial gazetteer covers central Guangzhou only; all other cities use the normal resolver.
const names: [string, string[], boolean?][] = [
  ['恩宁路', ['Enning Road']], ['沙面岛', ['沙面', 'Shamian Island']],
  ['沿江西路', ['Yanjiang West Road']], ['荔湾湖', ['Liwan Lake']],
  ['永庆坊', ['Yongqing Fang', 'Yongqingfang']], ['粤海关', ['Canton Customs', '粤海关博物馆', '粤海关旧址']],
  ['陈家祠', ['陈氏书院', '广东民间工艺博物馆', 'Chen Clan Academy', 'Chen Clan Ancestral Hall', 'Guangdong Folk Art Museum']],
  ['上下九步行街', ['上下九', 'Shangxia Jiu', 'Shangxiajiu Pedestrian Street']],
  ['广州塔', ['Canton Tower']], ['广东省博物馆', ['Guangdong Museum']],
  ['泮塘', ['Pantang'], true], ['黄沙', ['Huangsha'], true], ['西关', ['Xiguan'], true],
  ['荔湾湖公园一带', ['Liwan Lake Park area'], true], ['沙面岛周边', ['Around Shamian Island'], true],
]
const norm = (s: string) => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
const aliases = new Map(names.flatMap(([name, labels, area]) => [name, ...labels].map(label => [norm(label), { name, area: !!area }] as const)))
const isCity = (s: string) => ['广州', '广州市', 'guangzhou'].includes(norm(cleanLocationName(s)))

export function guangzhouVenue(label: string, destinations: string[]) {
  if (!destinations.some(isCity) || destinations.some(d => !isCity(d) && !aliases.has(norm(cleanLocationName(d))))) return
  return aliases.get(norm(label))
}
export const cityOrVenue = (city: string) => !city || isCity(city) || aliases.has(norm(cleanLocationName(city)))

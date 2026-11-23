import { describe, expect, it } from 'vitest'
import type { PlanActivity } from '../../domain'
import { cityForLocation, countryForPlan, coverDestination, imageQueries, isGenericArrangement, locationParts, pickCityContext, transitEndpoints } from './map-locations'

const activity = (location: string): PlanActivity => ({
  start: '2027-03-22T09:00:00+09:00', end: '2027-03-22T10:00:00+09:00',
  location, description: 'test', transport: 'walking',
})

describe('map location context', () => {
  it('uses the plan timezone as a country hint instead of a city whitelist', () => {
    expect(countryForPlan('Asia/Tokyo')).toBe('JP')
    expect(countryForPlan('Asia/Shanghai')).toBe('CN')
    expect(countryForPlan('Europe/Zurich')).toBe('CH')
    expect(countryForPlan('')).toBe('')
  })

  it('keeps the first named destination as the cover subject', () => {
    expect(coverDestination(['佛山顺德大良'])).toBe('佛山顺德大良')
    expect(coverDestination(['日本', '北海道', '札幌'])).toBe('北海道')
    expect(coverDestination(['日本'])).toBe('日本')
    expect(coverDestination(['郴州', '高椅岭'])).toBe('郴州')
  })

  it('splits transit and compound stops into named candidates', () => {
    expect(locationParts('上海浦东 → 东京成田（航班待定）')).toEqual(['上海浦东', '东京成田'])
    expect(locationParts('札幌・二条市场、大通公园、札幌电视塔')).toEqual(['札幌', '二条市场', '大通公园', '札幌电视塔'])
    expect(locationParts('小樽（运河、堺町通、音乐盒堂）')).toEqual(['小樽', '运河', '堺町通', '音乐盒堂'])
  })

  it('resolves each named stop to its own local image query', () => {
    const queries = imageQueries('札幌・二条市场、大通公园、札幌电视塔', '札幌', ['日本', '北海道', '札幌'])
    expect(queries[0]).toEqual({ text: '札幌电视塔', localQuery: '', city: '札幌' })
    expect(queries).toContainEqual({ text: '二条市场', localQuery: '', city: '札幌' })
    expect(queries).toContainEqual({ text: '大通公园', localQuery: '', city: '札幌' })
  })

  it('keeps the original name when a partial translation would mix scripts', () => {
    expect(imageQueries('广州塔（433米观光层）', '广州', ['广州'])[0]).toEqual({ text: '广州塔', localQuery: '', city: '广州' })
  })

  it('drops a generic proximity qualifier so the named street can resolve', () => {
    expect(imageQueries('北京路附近', '广州', ['广州'])).toContainEqual({ text: '北京路', localQuery: '', city: '广州' })
  })

  it('translates an attraction name that carries a city prefix', () => {
    expect(imageQueries('登别地狱谷、温泉街', '登别', ['日本', '北海道', '登别'])[0]).toEqual({ text: '登别地狱谷', localQuery: '', city: '登别' })
  })

  it('selects the destination city that appears most in the itinerary', () => {
    const activities = [activity('东京晴空塔'), activity('浅草寺'), activity('大阪城'), activity('东京塔')]
    expect(pickCityContext(['日本', '东京', '大阪'], activities)).toBe('东京')
    expect(pickCityContext(['广州'], [activity('广州塔')])).toBe('广州')
  })

  it('uses the city named in a stop before the itinerary fallback', () => {
    expect(cityForLocation('大阪城', ['日本', '东京', '大阪'], '东京')).toBe('大阪')
    expect(cityForLocation('上海浦东 → 东京成田', ['日本', '东京', '大阪'], '东京')).toBe('东京')
    expect(cityForLocation('酒店入住', ['日本', '东京', '大阪'], '东京')).toBe('东京')
  })
})

describe('general transit and generic rows', () => {
  it('splits a cross-city transit row into two endpoints', () => {
    expect(transitEndpoints('佛山站 → 郴州西站')).toEqual(['佛山站', '郴州西站'])
    expect(transitEndpoints('登别 → 洞爷湖温泉')).toEqual(['登别', '洞爷湖温泉'])
    expect(transitEndpoints('札幌・二条市场、大通公园')).toBeNull()
  })

  it('does not pin unnamed meals or lodging to a town centre', () => {
    expect(isGenericArrangement('东江镇本地餐馆')).toBe(true)
    expect(isGenericArrangement('大良晚餐（煲仔饭或鱼皮小吃）')).toBe(true)
    expect(isGenericArrangement('民宿')).toBe(true)
    expect(isGenericArrangement('逢简水乡内农家私房菜')).toBe(true)
    expect(isGenericArrangement('华盖路/金榜上街')).toBe(false)
    expect(isGenericArrangement('金榜上街 + 酒店休息')).toBe(false)
    expect(isGenericArrangement('清晖园（顺德区大良清晖路23号）')).toBe(false)
  })

})

describe('cover destination follows the travel direction', () => {
  it('prefers the destination named after 出发 or an arrow', () => {
    expect(coverDestination(['郴州', '高椅岭'], '佛山出发·郴州高椅岭+雾漫小东江两天一夜')).toBe('郴州')
    expect(coverDestination(['广州', '长沙'], '广州—长沙跨城周末两日')).toBe('长沙')
    expect(coverDestination(['广州'], '广州3日慢游（深圳出发·一人）')).toBe('广州')
  })
})

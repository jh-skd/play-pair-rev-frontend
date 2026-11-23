import { describe, expect, it } from 'vitest'
import type { PlanActivity } from '../../domain'
import { activityCategory } from './activity-category'

const activity = (location: string, transport = '', description = ''): PlanActivity => ({
  start: '2027-05-01T09:00:00+08:00', end: '2027-05-01T10:00:00+08:00',
  location, transport, description,
})

describe('activity illustration category', () => {
  it('uses the museum illustration for a named museum row even when walking', () => {
    expect(activityCategory(activity('苏格兰国家博物馆 + 灰衣修士教堂周边', '步行'))).toBe('museum')
  })

  it('uses the train illustration for a rail journey', () => {
    expect(activityCategory(activity('伦敦国王十字车站—爱丁堡韦弗利车站', '火车'))).toBe('train')
  })

  it('uses the flight illustration for an airport leg', () => {
    expect(activityCategory(activity('上海浦东 → 新千岁机场（CTS）→ 札幌站前酒店', '航班'))).toBe('flight')
  })

  it('uses dining and lodging illustrations for meal and hotel rows', () => {
    expect(activityCategory(activity('荔湾午餐', '步行'))).toBe('dining')
    expect(activityCategory(activity('酒店入住', '步行'))).toBe('lodging')
  })

  it('prefers the venue over the way of walking there', () => {
    expect(activityCategory(activity('浅草寺', '地铁'))).toBe('landmark')
    expect(activityCategory(activity('伦敦 南岸/South Bank', '步行 + 地铁'))).toBe('landmark')
    expect(activityCategory(activity('博罗市场', '步行约15分钟'))).toBe('landmark')
    expect(activityCategory(activity('伦敦西区剧院', '地铁或步行'))).toBe('landmark')
  })

  it('treats the airport as a flight even when the text mentions the metro', () => {
    expect(activityCategory(activity('伦敦希思罗机场—广州/深圳', '伊丽莎白线或地铁至希思罗，约50-60分钟'))).toBe('flight')
  })

  it('uses a transport icon for a journey with a named vehicle', () => {
    expect(activityCategory(activity('高椅岭→东江镇民宿', '网约车'))).toBe('transit')
    expect(activityCategory(activity('民宿→东江湖游客中心', '步行'))).toBe('transit')
  })

  it('falls back to the compass for an unclassifiable row', () => {
    expect(activityCategory(activity('自由活动', ''))).toBe('other')
  })
})

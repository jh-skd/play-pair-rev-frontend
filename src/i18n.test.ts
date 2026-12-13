import { describe, expect, it } from 'vitest'
import { getStoredLocale, translate } from './i18n'

describe('locale messages', () => {
  it('defaults to English when no browser preference is available', () => {
    expect(getStoredLocale()).toBe('en')
    expect(translate('新建出行')).toBe('New trip')
  })

  it('keeps native Simplified Chinese when selected', () => {
    expect(translate('AI 使用设置', 'zh-CN')).toBe('AI 使用设置')
    expect(translate('AI usage settings', 'zh-CN')).toBe('AI 使用设置')
  })

  it('formats dynamic revision labels in both languages', () => {
    expect(translate('修订 12')).toBe('Revision 12')
    expect(translate('Revision 12', 'zh-CN')).toBe('修订 12')
  })
})

describe('plan page messages', () => {
  it('uses the walking card’s exact hint in each locale', () => {
    const hint = '从已定位的地点里选两个，查询步行距离与预计用时。'
    expect(translate(hint, 'en')).toBe('Choose two mapped stops to estimate walking distance and time.')
    expect(translate(hint, 'zh-CN')).toBe(hint)
  })

  it('translates the journey-first labels', () => {
    expect(translate('与 AI 一起修改')).toBe('Edit with AI')
    expect(translate('出发前检查')).toBe('Before you go')
    expect(translate('便签备忘')).toBe('Notes & reminders')
    expect(translate('仅保存在当前浏览器，不会同步给其他成员。')).toContain('this browser only')
  })

  it('formats day, place and publication counts in both languages', () => {
    expect(translate('第 2 天')).toBe('Day 2')
    expect(translate('2 个地点')).toBe('2 places')
    expect(translate('1 个地点')).toBe('1 place')
    expect(translate('3 天')).toBe('3 days')
    expect(translate('发布于 October 24')).toBe('Published on October 24')
    expect(translate('Published on October 24', 'zh-CN')).toBe('发布于 October 24')
  })
})

describe('M2 collaboration messages', () => {
  it('translates dynamic shared-plan strings in both directions', () => {
    expect(translate('已保存为修订 4。')).toBe('Saved as revision 4.')
    expect(translate('Saved as revision 4.', 'zh-CN')).toBe('已保存为修订 4。')
    expect(translate('其他成员刚刚保存了修订 9。')).toBe('Another member just saved revision 9.')
    expect(translate('时间按 Asia/Shanghai 填写；结束时间早于开始时间时视为次日。')).toContain('Asia/Shanghai')
    expect(translate('通过行程邀请加入')).toBe('Join with a trip invite')
  })
})

describe('trip tools, map and cover messages', () => {
  it('translates walking distance and place precision messages', () => {
    expect(translate('先定位至少两个地点，再查询步行路线。')).toBe('Pin at least two places before checking a walking route.')
    expect(translate('步行路线服务尚未配置。')).toBe('Walking route service is not configured.')
    expect(translate('正在补查 1 个地点…')).toBe('Looking up 1 remaining place…')
    expect(translate('正在补查 3 个地点…')).toBe('Looking up 3 remaining places…')
    expect(translate('Looking up 3 remaining places…', 'en')).toBe('Looking up 3 remaining places…')
    expect(translate('正在补查 3 个地点…', 'zh-CN')).toBe('正在补查 3 个地点…')
    expect(translate('本人拍摄')).toBe('Taken by me')
    expect(translate('缺少计划标题')).toBe('Plan title is required')
  })
})

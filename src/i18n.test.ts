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

describe('M2 collaboration messages', () => {
  it('translates dynamic shared-plan strings in both directions', () => {
    expect(translate('已保存为修订 4。')).toBe('Saved as revision 4.')
    expect(translate('Saved as revision 4.', 'zh-CN')).toBe('已保存为修订 4。')
    expect(translate('其他成员刚刚保存了修订 9。')).toBe('Another member just saved revision 9.')
    expect(translate('时间按 Asia/Shanghai 填写；结束时间早于开始时间时视为次日。')).toContain('Asia/Shanghai')
    expect(translate('通过行程邀请加入')).toBe('Join with a trip invite')
  })
})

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

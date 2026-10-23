import { Languages } from 'lucide-react'
import { useLocale } from './LocaleProvider'
import { translate, type Locale } from './i18n'

export function LanguageSelect({ className = '' }: { className?: string }) {
  const { locale, setLocale } = useLocale()

  return (
    <label className={`language-select ${className}`.trim()}>
      <Languages size={16} aria-hidden="true" />
      <span className="sr-only">{translate('语言', locale)}</span>
      <select
        aria-label={translate('语言', locale)}
        value={locale}
        onChange={(event) => setLocale(event.target.value as Locale)}
      >
        <option value="en">English</option>
        <option value="zh-CN">简体中文</option>
      </select>
    </label>
  )
}

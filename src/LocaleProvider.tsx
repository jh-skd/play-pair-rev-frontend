import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { getStoredLocale, type Locale } from './i18n'

type LocaleContextValue = { locale: Locale; setLocale: (locale: Locale) => void }
const LocaleContext = createContext<LocaleContextValue | null>(null)

const metadata = {
  en: { title: 'Play Pair · Trip planning', description: 'Play Pair · AI trip planning' },
  'zh-CN': { title: 'Play Pair · 出行计划', description: 'Play Pair · AI 出行规划' },
} satisfies Record<Locale, { title: string; description: string }>

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(getStoredLocale)
  const setLocale = (next: Locale) => {
    try { localStorage.setItem('playpair.locale.v1', next) } catch { /* The session preference still applies. */ }
    setLocaleState(next)
  }

  useEffect(() => {
    document.documentElement.lang = locale
    document.title = metadata[locale].title
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    if (description) description.content = metadata[locale].description
  }, [locale])

  return <LocaleContext.Provider value={{ locale, setLocale }}>{children}</LocaleContext.Provider>
}

// The provider and its access hook share the same context boundary.
// eslint-disable-next-line react-refresh/only-export-components
export function useLocale() {
  const context = useContext(LocaleContext)
  if (!context) throw new Error('useLocale must be used inside LocaleProvider')
  return context
}

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, HashRouter } from 'react-router-dom'
import { ConciergePreview } from './features/trip/ConciergePreview'
import { JourneyFilm } from './features/trip/JourneyFilm'
import { sampleRows, sampleTitle, sampleTimezone } from './features/trip/journey-sample'
import { journeyMapEnabled } from './features/trip/map-intent'
import App from './App'
import { LocaleProvider } from './LocaleProvider'
import { platform } from './platform/runtime'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LocaleProvider>
      {journeyMapEnabled && location.pathname === '/preview/journey' ? <main className="jf-page"><JourneyFilm title={sampleTitle} timezone={sampleTimezone} rows={sampleRows} edition="sample" /></main>
        : journeyMapEnabled && location.pathname==='/preview/map-concierge' ? <ConciergePreview/> : platform.isDesktop
        ? <HashRouter><App /></HashRouter>
        : <BrowserRouter><App /></BrowserRouter>}
    </LocaleProvider>
  </StrictMode>,
)

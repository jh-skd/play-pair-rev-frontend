import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, HashRouter } from 'react-router-dom'
import App from './App'
import { LocaleProvider } from './LocaleProvider'
import { platform } from './platform/runtime'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LocaleProvider>
      {platform.isDesktop
        ? <HashRouter><App /></HashRouter>
        : <BrowserRouter><App /></BrowserRouter>}
    </LocaleProvider>
  </StrictMode>,
)

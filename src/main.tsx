import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, HashRouter } from 'react-router-dom'
import App from './App'
import { platform } from './platform/runtime'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {platform.isDesktop
      ? <HashRouter><App /></HashRouter>
      : <BrowserRouter><App /></BrowserRouter>}
  </StrictMode>,
)

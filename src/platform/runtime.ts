declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown
  }
}

export const platform = {
  get isDesktop() {
    return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
  },
  get apiBaseUrl() {
    if (this.isDesktop) {
      const desktopUrl = import.meta.env.VITE_TAURI_API_BASE_URL?.trim()
      if (desktopUrl) return desktopUrl.replace(/\/$/, '')
      const sharedUrl = import.meta.env.VITE_API_BASE_URL?.trim()
      return sharedUrl && !sharedUrl.startsWith('/') ? sharedUrl.replace(/\/$/, '') : 'http://127.0.0.1:8080'
    }
    return (import.meta.env.VITE_API_BASE_URL?.trim() || '/api').replace(/\/$/, '')
  },
}

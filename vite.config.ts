import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const backendURL = env.BACKEND_URL || env.PLAYPAIR_BACKEND_ORIGIN || 'http://127.0.0.1:8080'

  return {
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      // /mnt/c is a Windows mount; inotify events are unreliable there.
      watch: { usePolling: true, interval: 300 },
      proxy: {
        '/health': backendURL,
        '/ready': backendURL,
        '/api': {
          target: backendURL,
          changeOrigin: false,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
  }
})

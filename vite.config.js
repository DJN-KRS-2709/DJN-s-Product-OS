import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const BACKEND_PORT = process.env.PORT || 31415
const VITE_PORT = process.env.VITE_PORT || 5847

// Determine base path based on environment
const getBase = () => {
  if (process.env.SNOW_DEPLOY) return '/spa/pm-os/'
  if (process.env.ELECTRON_MODE) return './' // Relative paths for Electron
  return '/'
}

export default defineConfig({
  plugins: [react()],
  base: getBase(),
  server: {
    port: VITE_PORT,
    proxy: {
      '/api': `http://localhost:${BACKEND_PORT}`,
      '/terminal': {
        target: `http://localhost:${BACKEND_PORT}`,
        ws: true,
        changeOrigin: true
      }
    }
  },
  build: {
    chunkSizeWarningLimit: 500,
    // Use relative asset paths for Electron compatibility
    assetsDir: 'assets',
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          dnd: ['@dnd-kit/core', '@dnd-kit/sortable', '@dnd-kit/utilities'],
          terminal: ['@xterm/xterm', '@xterm/addon-fit'],
          markdown: ['react-markdown', 'remark-gfm'],
          icons: ['lucide-react'],
          charts: ['recharts'],
          codemirror: ['@codemirror/basic-setup', '@codemirror/commands', '@codemirror/lang-python', '@codemirror/state', '@codemirror/theme-one-dark', '@codemirror/view']
        }
      }
    }
  },
  // Define global constants available to the app
  define: {
    '__ELECTRON__': JSON.stringify(!!process.env.ELECTRON_MODE)
  }
})

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: process.env.SNOW_DEPLOY ? '/spa/pm-os/' : '/',
  server: {
    port: 5847,
    proxy: {
      '/api': 'http://localhost:3001',
      '/terminal': {
        target: 'http://localhost:3001',
        ws: true,
        changeOrigin: true
      }
    }
  },
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          dnd: ['@dnd-kit/core', '@dnd-kit/sortable', '@dnd-kit/utilities'],
          terminal: ['@xterm/xterm', '@xterm/addon-fit'],
          markdown: ['react-markdown', 'remark-gfm'],
          icons: ['lucide-react']
        }
      }
    }
  }
})

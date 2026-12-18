import path from 'path'
import { fileURLToPath } from 'url'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import seoAssets from './seo-plugin.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const coopHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, 'VITE_')
  return {
  plugins: [react(), tailwindcss(), seoAssets(env)],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    headers: coopHeaders,
  },
  preview: {
    headers: coopHeaders,
  },
  build: {
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (
            id.includes('/node_modules/react/') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('/node_modules/react-router') ||
            id.includes('/node_modules/scheduler/')
          ) {
            return 'vendor-react'
          }
          if (
            id.includes('/node_modules/@reduxjs/toolkit/') ||
            id.includes('/node_modules/react-redux/') ||
            id.includes('/node_modules/redux') ||
            id.includes('/node_modules/immer/') ||
            id.includes('/node_modules/axios/')
          ) {
            return 'vendor-state'
          }
          if (
            id.includes('/node_modules/@base-ui/') ||
            id.includes('/node_modules/@ui-sdk/') ||
            id.includes('/node_modules/sonner/')
          ) {
            return 'vendor-ui'
          }
          return undefined
        },
      },
    },
  },
  }
})

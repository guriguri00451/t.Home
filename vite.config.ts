/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { APP_NAME } from './src/config'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // アイコンは後続タスクで追加する。今は manifest のみ
      manifest: {
        name: APP_NAME,
        short_name: APP_NAME,
        start_url: '/',
        scope: '/',
        display: 'standalone',
        lang: 'ja',
        theme_color: '#ffffff',
        background_color: '#ffffff',
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    globals: true,
  },
})

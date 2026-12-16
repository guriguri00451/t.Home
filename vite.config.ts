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
      // アプリシェル（html/js/css/アイコン）を precache してオフラインでも起動できるようにする。
      // SPA でルーターが無いので、ナビゲーションは index.html にフォールバックする（workbox 既定）
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
      },
      manifest: {
        name: APP_NAME,
        short_name: APP_NAME,
        start_url: '/',
        scope: '/',
        display: 'standalone',
        lang: 'ja',
        theme_color: '#2f855a',
        background_color: '#ffffff',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          // maskable は 'any' と兼用にせず専用ファイルにする（兼用だと切り抜かれて見栄えが崩れる）
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    globals: true,
    // 開発者の .env.local（実 Supabase の接続情報）でテスト結果が変わらないよう、空にして「未設定＝デモモード」に固定する
    env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    include: ['src/**/*.test.{ts,tsx}', 'supabase/functions/**/*.test.ts'],
  },
})

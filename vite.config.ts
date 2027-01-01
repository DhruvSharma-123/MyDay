import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
const base = process.env.BASE_PATH || '/'
export default defineConfig({
  base,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: 'MyDay — Tasks & reminders',
        short_name: 'MyDay',
        description: 'Plan your day, import schedules and get reminders.',
        display: 'standalone',
        theme_color: '#f4f7fd',
        background_color: '#f4f7fd',
        start_url: base,
        scope: base,
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-mask.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        importScripts: ['push.js'],
        skipWaiting: true,
        clientsClaim: true,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,png,webp,woff2,svg,mjs,wasm,gz}'],
        maximumFileSizeToCacheInBytes: 12000000,
      },
    }),
  ],
  test: { exclude: ['node_modules/**', 'dist/**', 'e2e/**', 'tests/e2e/**'] },
  build: {
    rollupOptions: {
      output: {
        assetFileNames: (asset) =>
          asset.names.includes('eng.traineddata.gz')
            ? 'assets/ocr/eng.traineddata.gz'
            : 'assets/[name]-[hash][extname]',
      },
    },
    target: 'es2022',
    chunkSizeWarningLimit: 1100,
  },
})

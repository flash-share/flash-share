import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

const webRoot = dirname(fileURLToPath(import.meta.url))
const apiDevOrigin = 'http://127.0.0.1:4526'

export default defineConfig({
  plugins: [
    vue(),
  ],
  server: {
    host: '0.0.0.0',
    port: 4527,
    proxy: {
      '/api': {
        target: apiDevOrigin,
        changeOrigin: true,
      },
      '/healthz': {
        target: apiDevOrigin,
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      input: {
        index: resolve(webRoot, 'index.html'),
      },
    },
  },
})

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 生态廊道规划全景查看工具
export default defineConfig({
  plugins: [vue()],
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: false,
    cors: true
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: false
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 2000,
    sourcemap: false
  }
})

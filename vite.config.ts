import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      output: {
        manualChunks: {
          playcanvas: ['playcanvas'],
          vendor: ['immer', 'fflate'],
        },
      },
    },
  },
  server: {
    port: 5173,
    open: false,
  },
});

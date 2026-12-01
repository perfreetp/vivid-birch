import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    env: { TZ: 'UTC' },
    environment: 'node',
    include: ['src/**/*.test.ts'],
    exclude: ['src/test/**', 'node_modules/**'],
  },
});

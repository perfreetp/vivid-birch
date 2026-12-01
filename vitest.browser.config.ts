import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'browser',
    environment: 'node',
    include: ['src/test/**/*.test.ts'],
    testTimeout: 60000,
    hookTimeout: 60000,
  },
});

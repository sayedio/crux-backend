import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    globalSetup: ['./test/global-setup.ts'],
    setupFiles: ['./test/setup-env.ts'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    // One DB per test file, files run in parallel workers.
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      COOKIE_SECURE: 'false',
      RATE_LIMIT_MULTIPLIER: '100',
      JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-123456',
      CORS_ORIGINS: 'http://localhost:3000',
      API_DOCS_ENABLED: 'true',
    },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/server.ts', 'src/**/*.test.ts', 'src/docs/**'],
    },
  },
});

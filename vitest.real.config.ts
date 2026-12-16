import { defineConfig } from 'vitest/config'

// The real-engine and real-device tests (tests/*-real.test.ts), one file at a time after the main suite.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*-real.test.ts'],
    fileParallelism: false,
    testTimeout: 20000
  }
})

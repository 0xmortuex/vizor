import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // the tests that drive real engines and devices run in their own quiet pass (vitest.real.config.ts):
    // under full-suite load the real voice engine could not list audio devices in time
    exclude: ['tests/**/*-real.test.ts'],
    testTimeout: 20000
  }
})

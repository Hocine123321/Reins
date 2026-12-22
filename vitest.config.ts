import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    reporters: ['default'],
    // The suite renders real frames, so the slower tests legitimately take a
    // while. Without this, vitest's 5s default fails them before they finish.
    testTimeout: 120_000,
    hookTimeout: 60_000
  }
})

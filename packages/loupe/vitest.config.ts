import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Many tests encode, decode or scan a whole screencap PNG. On the 3-core
    // macOS runner of CI, such tests passed the default 5 s (runs
    // 47337660051, 47520609400, 47529382985).
    testTimeout: 15_000,
  },
})

import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Not at the repository root: the integration consumer app is created there, and both
// Vitest and the Oracles replay runner pick up a vitest config from any parent directory.
export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  plugins: [react()],
  test: {
    include: ['tests/explorer/**/*.test.ts', 'tests/explorer/**/*.test.tsx'],
    environment: 'node',
  },
})

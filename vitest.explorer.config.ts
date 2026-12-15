import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  test: {
    include: ['tests/explorer/**/*.test.ts', 'tests/explorer/**/*.test.tsx'],
    environment: 'node',
  },
})

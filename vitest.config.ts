import { defineConfig } from 'vitest/config'

// Tests for the database and the operations (main process). They run in Node
// on throw-away databases: in memory, or files in a temporary folder.
export default defineConfig({
  test: {
    include: ['src/main/**/*.test.ts', 'src/shared/**/*.test.ts'],
    environment: 'node'
  }
})

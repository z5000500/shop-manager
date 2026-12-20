import { defineConfig } from 'drizzle-kit'

// Generates numbered SQL migrations from src/main/db/schema.ts (`npm run db:generate`).
// The app applies them itself on start (src/main/db/migrate.ts); drizzle-kit never touches the shop's file.
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/main/db/schema.ts',
  out: './src/main/db/migrations'
})

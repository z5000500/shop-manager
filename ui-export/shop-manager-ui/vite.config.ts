// The screens of Shop Manager (مدير المحل) on their own, in the browser, with
// demo data: no Electron and no database. `npm run dev`, then open
// http://localhost:5173
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  root: here('./src/renderer'),
  resolve: { alias: { '@': here('./src/renderer/src') } },
  plugins: [react(), tailwindcss()],
  server: { port: 5173 },
  build: { outDir: here('./dist'), emptyOutDir: true }
})

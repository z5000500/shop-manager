// Browser-only preview of the renderer (no Electron). Used during the
// front-end review phase: `npm run dev:web` then open http://localhost:5173
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  root: here('./src/renderer'),
  resolve: { alias: { '@': here('./src/renderer/src') } },
  plugins: [react(), tailwindcss()],
  server: { port: 5173, strictPort: true }
})

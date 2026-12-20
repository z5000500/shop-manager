import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  main: {
    build: {
      // the encrypted SQLite driver (better-sqlite3-multiple-ciphers, installed as better-sqlite3) is a native module: load it from node_modules, never bundle it
      rollupOptions: { external: ['better-sqlite3'] }
    }
  },
  preload: {},
  renderer: {
    resolve: {
      alias: { '@': resolve('src/renderer/src') }
    },
    plugins: [react(), tailwindcss()]
  }
})

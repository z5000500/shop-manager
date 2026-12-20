// Draws the app icon (build/icon.png, 512 × 512): an engraved rosette, light on the
// side bar's ink blue (--color-rail).
// Run with Electron so the drawing uses the same Chromium as the app:
//   node_modules/electron/dist/electron.exe scripts/make-icon.mjs
import { app, BrowserWindow } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'build', 'icon.png')

// an engraved lathe rosette, the family of the side bar mark and the money plates:
// nine loops around a star, chosen because it stays clear down to 16 pixels
function rosette() {
  const [R, r, k, fit] = [9, 2, 4.2, 11.5]
  const pts = []
  for (let t = 0; t <= Math.PI * 4 + 0.001; t += 0.01) pts.push([(R - r) * Math.cos(t) + k * Math.cos(((R - r) / r) * t), (R - r) * Math.sin(t) - k * Math.sin(((R - r) / r) * t)])
  const max = Math.max(...pts.map(([x, y]) => Math.hypot(x, y)))
  return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${(16 + (x / max) * fit).toFixed(3)} ${(16 + (y / max) * fit).toFixed(3)}`).join('') + 'Z'
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 32 32">
  <rect x="0.5" y="0.5" width="31" height="31" rx="7" fill="#17324d"/>
  <path d="${rosette()}" fill="none" stroke="#e8eff3" stroke-width="0.6" stroke-linejoin="round"/>
  <circle cx="16" cy="16" r="1.4" fill="#e8eff3"/>
</svg>`

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 512, height: 512, show: false, transparent: true, frame: false, webPreferences: { offscreen: true } })
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`)}`)
  await new Promise((r) => setTimeout(r, 300))
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 })
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, image.toPNG())
  console.log(`icon written: ${out} (${image.getSize().width} x ${image.getSize().height})`)
  app.quit()
})

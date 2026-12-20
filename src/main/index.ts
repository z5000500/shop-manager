import { app, BrowserWindow, Menu, shell } from 'electron'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dailyBackup, dbStatus, startDatabase, stopDatabase } from './db/app'
import { registerIpc, startWithWindows } from './ipc'
import { startZatca } from './zatca/runtime'

const here = dirname(fileURLToPath(import.meta.url))

// a separate data folder for checks and trials, so they never touch the shop's real data
if (process.env['SHOP_MANAGER_USER_DATA']) app.setPath('userData', process.env['SHOP_MANAGER_USER_DATA'])

// The main process owns the shop's encrypted database and runs every operation
// the screens ask for (src/main/ipc.ts). Printing, backup and reminders follow
// in later phases (docs/BACKEND_PLAN.md).

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 700,
    show: false,
    title: 'Shop Manager',
    backgroundColor: '#EEF2EC',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(here, '../preload/index.mjs'),
      sandbox: false,
      contextIsolation: true
    }
  })

  win.once('ready-to-show', () => win.show())

  // Never let the app navigate away or open windows; external links go to the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(here, '../renderer/index.html'))
  }
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

app.whenReady().then(async () => {
  // a shop till has no use for File / Edit / View menus; keep them only while developing
  if (app.isPackaged) Menu.setApplicationMenu(null)
  // Right after a sudden close Windows can still hold the database files for a moment
  // (seen once as "disk I/O error"): wait a little and try again before giving up.
  // If it still cannot open, the window explains it and offers «إعادة المحاولة» (features/auth/Boot.tsx).
  let db = startDatabase()
  for (let i = 0; i < 4 && db.status === 'error' && db.code === 'failed'; i++) {
    await pause(700)
    db = startDatabase()
  }
  registerIpc()
  startWithWindows()
  // the link with ZATCA: reads this computer's stamping key, then keeps sending what waits
  if (db.status === 'ready') startZatca()
  createWindow()
  // the automatic copy: a minute after opening, then checked every hour (it is made once every 24 hours)
  const copy = () => {
    try {
      if (dbStatus().status === 'ready') dailyBackup()
    } catch (e) {
      console.error('[daily backup]', e)
    }
  }
  setTimeout(copy, 60_000)
  setInterval(copy, 3_600_000)
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

// fold the write-ahead log into the file and close it cleanly
app.on('will-quit', () => stopDatabase())

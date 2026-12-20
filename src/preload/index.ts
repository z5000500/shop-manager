import { contextBridge, ipcRenderer, webFrame } from 'electron'
import { CHANNEL, type OpInput, type OpName, type OpOutput, type Result } from '../shared/api'

// The renderer talks to the main process only through this bridge: one call
// with an operation name and its input. The database stays in the main process.
const api = {
  runtime: 'electron' as const,
  platform: process.platform,
  versions: { electron: process.versions.electron, chrome: process.versions.chrome },
  call: <K extends OpName>(op: K, input: OpInput<K>): Promise<Result<OpOutput<K>>> => ipcRenderer.invoke(CHANNEL, op, input),
  /** «حجم العرض» (owner, 2026-11-28): the whole window smaller or larger, like a browser's zoom */
  setZoom: (factor: number): void => webFrame.setZoomFactor(factor)
}

contextBridge.exposeInMainWorld('shopManager', api)

export type ShopManagerBridge = typeof api

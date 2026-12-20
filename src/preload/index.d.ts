import type { OpInput, OpName, OpOutput, Result } from '../shared/api'

declare global {
  interface Window {
    /** present only inside the desktop app; the browser preview runs without it (demo data) */
    shopManager?: {
      runtime: 'electron'
      platform: string
      versions: { electron: string; chrome: string }
      call: <K extends OpName>(op: K, input: OpInput<K>) => Promise<Result<OpOutput<K>>>
      /** «حجم العرض»: the window's zoom (1 = 100 %) */
      setZoom?: (factor: number) => void
    }
  }
}

export {}

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css'
import { Boot } from './features/auth/Boot'
import { desktop } from './lib/bridge'
import { useSettings } from './store/settings'

// «حجم العرض» (Settings → Dates and language) applies from the first screen, the sign-in included,
// and follows the setting when it changes
desktop?.setZoom?.(useSettings.getState().zoom)
useSettings.subscribe((s, before) => {
  if (s.zoom !== before.zoom) desktop?.setZoom?.(s.zoom)
})

// The desktop app opens the shop's database, signs someone in and reads the
// shop's records before the screens show (features/auth/Boot.tsx); the browser
// preview has no database and starts at once on demo data.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Boot />
  </StrictMode>
)

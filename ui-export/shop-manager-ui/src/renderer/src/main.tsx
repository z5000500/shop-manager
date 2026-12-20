import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css'
import App from './App'
import { connectShop } from './store/connect'

// In the desktop app the shop's own data is loaded first (Settings for now);
// the browser preview has no database and starts at once on demo data.
connectShop()
  .catch((e) => console.error('The shop’s database could not be read:', e))
  .finally(() =>
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>
    )
  )

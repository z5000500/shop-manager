import { AppShell } from '@/components/shell/AppShell'

// Every open tab carries its own router (components/shell/TabView.tsx): the
// window's address is not used, which works the same from the dev server and
// from file:// in Electron.
export default function App() {
  return <AppShell />
}

import { useCallback, useEffect, useState } from 'react'
import { CircleAlert, RotateCw } from 'lucide-react'
import App from '@/App'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import { call, hasDatabase } from '@/lib/bridge'
import { connectShop } from '@/store/connect'
import { useSession } from '@/store/session'
import { useSettings } from '@/store/settings'
import { Button } from '@/components/ui/Button'
import { SetupWizard } from '@/features/setup/SetupWizard'
import { SignInScreen } from './SignInScreen'
import { AUM } from './messages'

type Problem = { code: 'key-missing' | 'key-unreadable' | 'wrong-key' | 'newer' | 'failed' | 'read'; detail: string; dataDir?: string }
type Stage = { at: 'loading' } | { at: 'problem'; problem: Problem } | { at: 'setup' } | { at: 'signin' } | { at: 'ready' }

/**
 * How the desktop app starts: the shop's database must be open, a brand-new
 * shop is set up first, someone signs in when the shop uses passwords, and
 * only then are the shop's records read and the screens shown. The real app
 * never falls back to demo data: when something cannot be read it says so.
 * The browser preview has no database and opens straight on demo data.
 */
export function Boot() {
  const [stage, setStage] = useState<Stage>(hasDatabase ? { at: 'loading' } : { at: 'ready' })
  const theme = useSettings((s) => s.theme)
  const { lang, dir } = useI18n()

  // the screens before the shell need the language and colours too
  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', theme === 'dark')
    root.style.colorScheme = theme
    root.lang = lang
    root.dir = dir
  }, [theme, lang, dir])

  const load = useCallback(async () => {
    try {
      await connectShop()
      setStage({ at: 'ready' })
    } catch (e) {
      setStage({ at: 'problem', problem: { code: 'read', detail: e instanceof Error ? e.message : String(e) } })
    }
  }, [])

  const start = useCallback(async () => {
    setStage({ at: 'loading' })
    try {
      const info = await call('app.info', undefined)
      if (info.db.status === 'error') return setStage({ at: 'problem', problem: { code: info.db.code, detail: info.db.message, dataDir: info.dataDir } })
      const session = await call('session.get', undefined)
      useSession.getState().setInfo(session)
      if (!session.setupDone) return setStage({ at: 'setup' })
      if (session.signInNeeded && !session.user) return setStage({ at: 'signin' })
      await load()
    } catch (e) {
      setStage({ at: 'problem', problem: { code: 'failed', detail: e instanceof Error ? e.message : String(e) } })
    }
  }, [load])

  useEffect(() => {
    if (hasDatabase) void start()
  }, [start])

  if (stage.at === 'ready') return <App />
  if (stage.at === 'signin') return <SignInScreen onDone={() => void load()} />
  if (stage.at === 'setup') return <SetupWizard onDone={() => void start()} />
  if (stage.at === 'problem') return <StartupProblem problem={stage.problem} onRetry={start} />
  return <div className="h-full bg-paper" />
}

function StartupProblem({ problem, onRetry }: { problem: Problem; onRetry: () => Promise<void> }) {
  const m = useMessages(AUM)
  const { dir } = useI18n()
  const [busy, setBusy] = useState(false)
  const retry = async () => {
    setBusy(true)
    try {
      // the main process tries to open the database again, then the start-up runs from the top
      await call('app.retry', undefined).catch(() => undefined)
      await onRetry()
    } finally {
      setBusy(false)
    }
  }
  return (
    <div dir={dir} className="flex h-full items-center justify-center bg-paper p-6">
      <div className="w-full max-w-[560px] rounded-2xl bg-sheet px-9 py-9 shadow-pop">
        <div className="flex items-start gap-3.5">
          <CircleAlert className="mt-1 size-6 shrink-0 text-owe" />
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-ink">{m('boot.title')}</h1>
            <p className="mt-2 text-[15px] leading-relaxed text-ink">{m(`boot.${problem.code}`)}</p>
            <p className="mt-2 text-[13px] leading-relaxed text-ink-2">{m('boot.body')}</p>
          </div>
        </div>
        <dl className="mt-6 grid gap-3 border-t border-rule-soft pt-5 text-xs">
          {problem.dataDir && (
            <div>
              <dt className="text-ink-3">{m('boot.folder')}</dt>
              <dd dir="ltr" className="mt-0.5 break-all text-start text-ink-2">
                {problem.dataDir}
              </dd>
            </div>
          )}
          <div>
            <dt className="text-ink-3">{m('boot.detail')}</dt>
            <dd dir="ltr" className="mt-0.5 break-words text-start text-ink-2">
              {problem.detail}
            </dd>
          </div>
        </dl>
        <Button variant="primary" size="lg" className="mt-7" icon={<RotateCw className="size-4" />} disabled={busy} onClick={() => void retry()}>
          {m('boot.retry')}
        </Button>
      </div>
    </div>
  )
}

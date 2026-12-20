import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ArrowDownLeft, ArrowUpRight, Bell, BookOpenText, CalendarRange, CircleAlert, NotebookPen, Printer, ReceiptText, Search, TrendingDown, TrendingUp } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { fmtLongDate, fmtShortDate, fmtTime } from '@/lib/format'
import { fmtCount, fmtMoney, fmtWeight } from '@/lib/money'
import { useSettings } from '@/store/settings'
import { useShop } from '@/store/shop'
import type { PaymentMethod } from '@/data/types'
import { Plate, INK_HEX } from '@/components/ui/Plate'
import { Money } from '@/components/ui/Money'
import { Badge, type Tone } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { TopbarSlot } from '@/components/shell/Topbar'
import { DayPartColumns } from '@/components/charts/DayPartColumns'
import { SplitBar } from '@/components/charts/SplitBar'
import { Receipt } from '@/features/receipt/Receipt'
import { contactOf, userName, useDb } from '@/store/db'
import { errorText } from '@/lib/bridge'
import { printReceipt } from '@/lib/print'
import { toast } from '@/components/ui/Toast'
import { useDashboard } from './useDashboard'

/** validated categorical order for touching segments (cash · mada · credit · transfer) */
const METHOD_ORDER: PaymentMethod[] = ['cash', 'mada', 'credit', 'transfer']
const METHOD_KEY = { cash: 'pay.cash', mada: 'pay.mada', credit: 'pay.credit', transfer: 'pay.transfer' } as const
const METHOD_TONE: Record<PaymentMethod, Tone> = { cash: 'cash', mada: 'mada', credit: 'credit', transfer: 'transfer' }

/**
 * One section of the page: a heading, an optional hint and link, then its
 * content straight on the page (no box around it).
 */
function Region({ title, hint, action, children, className }: { title: string; hint?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('flex min-w-0 flex-col', className)}>
      <header className="mb-6 flex items-start justify-between gap-4 short:mb-5">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-ink">{title}</h2>
          {hint && <p className="mt-1 text-sm text-ink-3">{hint}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  )
}

const TextLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to={to} className="shrink-0 rounded-md pt-1 text-sm font-medium text-mada hover:underline">
    {children}
  </Link>
)

/** A fact in the debts summary: its label on top, then the name and the figure, wrapping instead of being cut. */
function Fact({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-ink">{children}</dd>
    </div>
  )
}

export function DashboardPage() {
  const { t, tn, lang, pick } = useI18n()
  const dateMode = useSettings((s) => s.dateMode)
  // the shop's own end of day (Settings), not the demo shop's
  const closingTime = useShop((s) => s.org.closingTime)
  const d = useDashboard()
  const [viewing, setViewing] = useState(false)
  const reprint = useDb((s) => s.reprint)
  const weekday = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { weekday: 'long' }).format(new Date(d.businessDate + 'T12:00:00'))
  const methodTotal = METHOD_ORDER.reduce((a, m) => a + d.byMethod[m], 0)
  const cashier = d.last ? { name: userName(d.last.cashierId) } : undefined
  const lastCustomer = d.last ? useDb.getState().accounts.find((a) => a.id === d.last!.customerAccountId) : undefined

  return (
    <div className="h-full overflow-y-auto">
      <TopbarSlot>
        <span className="text-sm text-ink-3">
          {t('dash.businessDay', { date: fmtLongDate(d.businessDate + 'T12:00:00', lang, 'g') })} · {t('dash.closesAt', { time: fmtTime('2000-01-01T' + closingTime + ':00', lang) })}
        </span>
      </TopbarSlot>

      <div className="mx-auto grid max-w-[1600px] gap-12 px-10 py-8 short:gap-10 short:px-8 short:py-6">
        {d.unclosed && (
          <div role="alert" className="flex flex-wrap items-center gap-x-6 gap-y-3 border-s-4 border-warn bg-warn-soft px-6 py-4 text-warn">
            <CircleAlert className="size-5 shrink-0" />
            <p className="min-w-0 flex-1 text-sm leading-7">
              <strong className="font-semibold">{t('dash.unclosed', { date: fmtLongDate(d.unclosed.businessDate + 'T12:00:00', lang, dateMode, true) })}</strong> {t('dash.unclosedBody')}
            </p>
            <Link to="/closing" className="shrink-0">
              <Button className="border-warn-line text-warn">{t('dash.goClose')}</Button>
            </Link>
          </div>
        )}

        {/* today's sales (the one money plate on this screen) beside the hourly chart */}
        <div className="grid gap-12 short:gap-10 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <section className="flex min-w-0 flex-col gap-5">
            <Plate ink="rail" label={t('dash.salesToday')} amount={d.total}>
              <div className="flex flex-wrap gap-x-5 gap-y-1">
                <span>{tn('invoices', d.count)}</span>
                <span>{t('dash.avg', { amount: fmtMoney(d.avg) })}</span>
                <span>{t('dash.vat', { amount: fmtMoney(d.tax) })}</span>
              </div>
            </Plate>
            {d.deltaPct !== null && (
              <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
                {d.deltaPct >= 0 ? <TrendingUp className="size-[18px] shrink-0 text-cash" /> : <TrendingDown className="size-[18px] shrink-0 text-owe" />}
                <span className={cn('num font-semibold', d.deltaPct >= 0 ? 'text-cash' : 'text-owe')}>
                  {d.deltaPct >= 0 ? '+' : '−'}
                  {Math.abs(d.deltaPct).toFixed(1)}%
                </span>
                <span>{t('dash.vsLastWeek', { day: weekday })}</span>
              </p>
            )}
          </section>

          <Region title={t('dash.byHour')} hint={t('dash.byHourHint')}>
            <DayPartColumns data={d.parts} label={t('dash.byHour')} height={210} />
          </Region>
        </div>

        <div className="grid gap-12 border-t border-rule-soft pt-12 short:gap-10 short:pt-10 lg:grid-cols-2 xl:grid-cols-3">
          {/* payment split + drawer */}
          <Region title={t('dash.methods')} action={<TextLink to="/closing">{t('dash.closing')}</TextLink>}>
            <SplitBar parts={METHOD_ORDER.map((m) => ({ key: m, label: t(METHOD_KEY[m]), value: d.byMethod[m], color: INK_HEX[m] }))} />
            <ul className="mb-8 mt-6 grid gap-4">
              {METHOD_ORDER.map((m) => (
                <li key={m} className="grid grid-cols-[auto_minmax(0,1fr)_auto_44px] items-center gap-3 text-sm">
                  <span className="size-3 rounded-[3px]" style={{ background: INK_HEX[m] }} />
                  <span className="min-w-0 text-ink-2">{t(METHOD_KEY[m])}</span>
                  <Money value={d.byMethod[m]} className="font-semibold text-ink" />
                  <span className="num text-end text-xs text-ink-3">{methodTotal ? Math.round((d.byMethod[m] / methodTotal) * 100) : 0}%</span>
                </li>
              ))}
            </ul>
            <div className="mt-auto border-t border-rule-soft pt-6">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <span className="text-sm text-ink-2">{t('dash.drawer')}</span>
                <Money value={d.expectedCash} className="text-2xl font-bold text-ink" />
              </div>
              <p className="mt-2 text-xs leading-6 text-ink-3">
                {t('dash.drawerCalc', { float: fmtMoney(d.openingFloat), cash: fmtMoney(d.drawerCash), exp: fmtMoney(d.drawerOut) })}
              </p>
            </div>
          </Region>

          {/* last invoice (required) */}
          <Region title={t('dash.lastInvoice')} action={<TextLink to="/invoices">{t('dash.allInvoices')}</TextLink>}>
            {!d.last ? (
              <p className="py-10 text-center text-sm text-ink-3">{t('dash.noInvoice')}</p>
            ) : (
              <>
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="num text-xl font-bold text-ink">#{d.last.number}</div>
                <div className="mt-1 text-xs leading-5 text-ink-3">
                  <span className="num">{fmtShortDate(d.last.issuedAt, lang, 'g')}</span> · {fmtTime(d.last.issuedAt, lang)} · <bdi>{cashier?.name}</bdi>
                  {lastCustomer ? (
                    <>
                      {' · '}
                      <bdi>{contactOf(lastCustomer).name}</bdi>
                    </>
                  ) : null}
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-1.5">
                {d.last.payments.map((p) => (
                  <Badge key={p.method} tone={METHOD_TONE[p.method]}>
                    {t(METHOD_KEY[p.method])}
                  </Badge>
                ))}
              </div>
            </div>
            <ul className="mb-8 mt-6 grid gap-3 border-t border-rule-soft pt-5 text-sm">
              {d.last.lines.slice(0, 4).map((l, i) => (
                <li key={i} className="flex items-baseline justify-between gap-4">
                  <span className="min-w-0 text-ink">
                    {pick(l.name)} <span className="num whitespace-nowrap text-xs text-ink-3">× {l.saleType === 'weight' ? fmtWeight(l.qty) : fmtCount(l.qty)}</span>
                  </span>
                  <span className="num shrink-0 text-ink-2">{fmtMoney(l.gross)}</span>
                </li>
              ))}
              {d.last.lines.length > 4 && <li className="text-xs text-ink-3">{t('dash.moreLines', { n: d.last.lines.length - 4 })}</li>}
            </ul>
            <div className="mt-auto flex flex-wrap items-center justify-between gap-4 border-t border-rule-soft pt-6">
              <Money value={d.last.total} className="text-2xl font-bold text-ink" />
              <Button icon={<ReceiptText className="size-4" />} onClick={() => setViewing(true)}>
                {t('dash.view')}
              </Button>
            </div>
              </>
            )}
          </Region>

          {/* Tijarty summary */}
          <Region className="lg:col-span-2 xl:col-span-1" title={t('dash.debts')} action={<TextLink to="/accounts">{t('dash.allAccounts')}</TextLink>}>
            <div className="grid gap-6">
              {d.perCurrency.map((c) => (
                <div key={c.cur}>
                  <div className="mb-2 text-xs font-medium text-ink-3">{t(`cur.${c.cur}` as 'cur.SAR')}</div>
                  <div className="grid grid-cols-2 gap-6">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-medium text-cash">
                        <ArrowDownLeft className="size-4 shrink-0" />
                        {t('dash.owedToUs')}
                      </div>
                      <Money value={c.owedToUs} currency={c.cur} className="mt-1 text-xl font-bold text-ink" />
                      <div className="text-xs text-ink-3">{t('dash.owedToUsHint')}</div>
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-medium text-owe">
                        <ArrowUpRight className="size-4 shrink-0" />
                        {t('dash.weOwe')}
                      </div>
                      <Money value={c.weOwe} currency={c.cur} className="mt-1 text-xl font-bold text-ink" />
                      <div className="text-xs text-ink-3">{t('dash.weOweHint')}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <dl className="mt-8 grid gap-4 border-t border-rule-soft pt-6 text-sm">
              {d.perCurrency
                .filter((c) => c.largest)
                .map((c) => (
                  <Fact
                    key={c.cur}
                    label={
                      <>
                        {t('dash.largest')} ({t(`cur.${c.cur}` as 'cur.SAR')})
                      </>
                    }
                  >
                    <bdi className="min-w-0 break-words">{c.largest.contact.name}</bdi>
                    <Money value={c.largest.balance} currency={c.cur} className="font-semibold" />
                  </Fact>
                ))}
              {d.longestIdle && (
                <Fact label={t('dash.longestIdle')}>
                  <bdi className="min-w-0 break-words">{d.longestIdle.contact.name}</bdi>
                  <span className="whitespace-nowrap font-semibold">{tn('days', d.longestIdle.days)}</span>
                </Fact>
              )}
              <Fact label={tn('accounts', d.idle30)}>
                <span className="text-ink-2">{t('dash.idle30')}</span>
              </Fact>
            </dl>
            <div className="mt-8 grid grid-cols-2 gap-3">
              {(
                [
                  ['dash.quick.debt', NotebookPen],
                  ['dash.quick.statement', BookOpenText],
                  ['dash.quick.period', CalendarRange],
                  ['dash.quick.search', Search]
                ] as const
              ).map(([key, Icon]) => (
                <Link key={key} to="/accounts" className="min-w-0">
                  <Button block icon={<Icon className="size-4 shrink-0" />} className="justify-start">
                    <span className="min-w-0 truncate">{t(key)}</span>
                  </Button>
                </Link>
              ))}
            </div>
          </Region>
        </div>

        <div className="grid gap-12 border-t border-rule-soft pt-12 short:gap-10 short:pt-10 lg:grid-cols-2">
          {/* stock alerts */}
          <Region title={t('dash.lowStock')} hint={t('dash.lowStockHint')} action={<TextLink to="/inventory">{t('nav.inventory')}</TextLink>}>
            {d.lowStock.length === 0 && <p className="text-sm text-ink-2">{t('dash.allGood')}</p>}
            <ul className="grid gap-5">
              {d.lowStock.slice(0, 5).map((p) => {
                const u = p.units[0]
                const unitName = pick(u.name)
                const show = (m: number) => (u.saleType === 'weight' ? `${fmtWeight(m)} ${t('common.kg')}` : `${fmtCount(m)} ${unitName}`)
                const pct = Math.min(p.stock! / p.reorderAt!, 1)
                return (
                  <li key={p.id}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
                      <span className="min-w-0 font-medium text-ink">{pick(p.name)}</span>
                      <span className="flex items-baseline gap-4 whitespace-nowrap">
                        <span className={cn('font-semibold tabular-nums', pct < 0.5 ? 'text-owe' : 'text-warn')}>{show(p.stock!)}</span>
                        <span className="text-xs tabular-nums text-ink-3">{t('dash.reorderAt', { n: show(p.reorderAt!) })}</span>
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-paper-2">
                      <div className={cn('h-full rounded-full', pct < 0.5 ? 'bg-owe' : 'bg-warn')} style={{ width: `${Math.max(pct * 100, 3)}%` }} />
                    </div>
                  </li>
                )
              })}
            </ul>
          </Region>

          {/* reminders */}
          <Region title={t('dash.reminders')} action={<TextLink to="/accounts">{t('dash.allAccounts')}</TextLink>}>
            {d.remindersToday.length + d.remindersNext.length === 0 && <p className="text-sm text-ink-2">{t('dash.noReminders')}</p>}
            <div className="grid gap-8">
              {(
                [
                  ['dash.today', d.remindersToday],
                  ['dash.upcoming', d.remindersNext]
                ] as const
              ).map(([label, list]) =>
                list.length ? (
                  <div key={label}>
                    <h3 className="mb-4 text-xs font-medium text-ink-3">{t(label)}</h3>
                    <ul className="grid gap-5">
                      {list.map((r) => {
                        const acc = useDb.getState().accounts.find((a) => a.id === r.accountId)!
                        return (
                          <li key={r.id} className="flex items-center gap-4">
                            <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-full', label === 'dash.today' ? 'bg-warn-soft text-warn' : 'bg-paper-2 text-ink-3')}>
                              <Bell className="size-4" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-medium text-ink">{r.note}</div>
                              <div className="text-xs text-ink-3">
                                <bdi>{contactOf(acc).name}</bdi>
                              </div>
                            </div>
                            <span className="shrink-0 text-sm tabular-nums text-ink-2">{label === 'dash.today' ? fmtTime(r.at, lang) : fmtShortDate(r.at, lang, 'g')}</span>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ) : null
              )}
            </div>
          </Region>
        </div>
      </div>

      {d.last && (
      <Dialog open={viewing} onOpenChange={setViewing} title={`${t('dash.lastInvoice')} #${d.last.number}`} description={t('dash.reprintNote')} width="max-w-md"
        footer={
          <>
            <Button onClick={() => setViewing(false)}>{t('common.close')}</Button>
            <Button
              variant="primary"
              icon={<Printer className="size-4" />}
              onClick={() => {
                // a reprint is counted on the invoice and in the audit log; nothing else moves
                reprint(d.last!.id).catch((e) => toast(errorText(e), 'warn'))
                void printReceipt()
              }}
            >
              {t('common.print')}
            </Button>
          </>
        }
      >
        <div className="flex justify-center rounded-xl bg-paper-2 p-4">
          <Receipt invoice={d.last} lang={lang} copy className="print-area shadow-lift" />
        </div>
      </Dialog>
      )}
    </div>
  )
}

import { createPortal } from 'react-dom'
import { cn } from '@/lib/cn'
import { translate, useI18n } from '@/lib/i18n'
import { tr } from '@/lib/i18n/messages'
import { fmtLongDate, fmtTime } from '@/lib/format'
import { fmtMoney } from '@/lib/money'
import type { Lang, Voucher } from '@/data/types'
import { allUsers, useDb } from '@/store/db'
import { useShop } from '@/store/shop'
import { useSettings } from '@/store/settings'
import { accountName } from './VoucherEditor'
import { VM } from './messages'

const METHOD = { cash: 'pay.cash', mada: 'pay.madaShort', transfer: 'pay.transfer' } as const

/**
 * The voucher as a slip for the receipt printer (80 mm, like the receipt):
 * the shop, the kind and number, each account with its amount, the total,
 * how it was paid, and lines to sign. A cancelled voucher prints as such.
 */
export function VoucherSlip({ voucher, lang, className }: { voucher: Voucher; lang: Lang; className?: string }) {
  const org = useShop((s) => s.org)
  const width = useShop((s) => s.receipt.width)
  const dateMode = useSettings((s) => s.dateMode)
  const t = (k: Parameters<typeof translate>[1]) => translate(lang, k)
  const m = (k: keyof typeof VM & string, v?: Record<string, string | number>) => tr(VM, lang, k, v)
  const user = allUsers().find((u) => u.id === voucher.userId)
  const narrow = width === 58
  const payment = voucher.kind === 'payment'
  const cur = t(`cur.${voucher.currency}` as 'cur.SAR')
  const row = 'flex items-baseline justify-between gap-2'
  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      lang={lang}
      className={cn('receipt bg-white text-black', className)}
      style={{ width: `${width}mm`, padding: narrow ? '4mm 3mm 6mm' : '5mm 4mm 7mm', fontSize: narrow ? '7.6pt' : '8.5pt', lineHeight: 1.4, fontFamily: '"Readex Pro Variable", sans-serif' }}
    >
      <div className="text-center">
        <div style={{ fontSize: '11.5pt', fontWeight: 700 }}>{org.name.ar}</div>
        {org.name.en && <div style={{ fontSize: '7.5pt', letterSpacing: '0.04em' }}>{org.name.en.toUpperCase()}</div>}
        {org.phones.length > 0 && <div className="num">{org.phones.join(' · ')}</div>}
        {org.vatNumber && (
          <div>
            {t('receipt.vatNo')} <span className="num">{org.vatNumber}</span>
          </div>
        )}
      </div>
      <div style={{ borderTop: '0.8pt dashed #000', margin: '1.6mm 0' }} />
      <div className="text-center">
        <div style={{ fontSize: '10.5pt', fontWeight: 700 }}>{m(payment ? 'kind.payment' : 'kind.receipt')}</div>
        <div style={{ fontSize: '7.5pt' }}>{m(payment ? 'kind.paymentEn' : 'kind.receiptEn')}</div>
        {voucher.status === 'cancelled' && <div style={{ fontSize: '9pt', fontWeight: 700 }}>— {m('slip.cancelled')} —</div>}
      </div>
      <div style={{ borderTop: '0.8pt dashed #000', margin: '1.6mm 0' }} />
      <div className={row}>
        <span>{m('slip.no')}</span>
        <span className="num">{voucher.number}</span>
      </div>
      <div className={row}>
        <span>{m('slip.date')}</span>
        <span className="num">{fmtLongDate(voucher.date, lang, dateMode)}</span>
      </div>
      <div className={row}>
        <span>{t('receipt.cashier')}</span>
        <span>{user?.name ?? ''}</span>
      </div>
      <div style={{ borderTop: '0.8pt solid #000', margin: '1.6mm 0' }} />
      <div className={row} style={{ fontWeight: 600 }}>
        <span>{m(payment ? 'slip.paidTo' : 'slip.receivedFrom')}</span>
        <span>{m('slip.amount')}</span>
      </div>
      {voucher.lines.map((l, i) => (
        <div key={i} style={{ padding: '1mm 0', borderBottom: i < voucher.lines.length - 1 ? '0.5pt dotted #000' : undefined }}>
          <div className={row}>
            <span style={{ fontWeight: 600 }}>{accountName(l.accountId)}</span>
            <span className="num" style={{ fontWeight: 700 }}>
              {fmtMoney(l.amount)}
            </span>
          </div>
          {l.note && <div style={{ fontSize: '7pt' }}>{l.note}</div>}
        </div>
      ))}
      <div style={{ borderTop: '1.2pt solid #000', borderBottom: '1.2pt solid #000', margin: '1.5mm 0', padding: '1.2mm 0' }} className={row}>
        <span style={{ fontSize: '10pt', fontWeight: 700 }}>{m('slip.total')}</span>
        <span style={{ fontSize: '13pt', fontWeight: 700 }} className="flex items-baseline gap-[1.2mm]">
          <span className="num">{fmtMoney(voucher.total)}</span>
          <span style={{ fontSize: '9pt' }}>{cur}</span>
        </span>
      </div>
      {voucher.paid.map((p) => (
        <div key={p.method} className={row}>
          <span>
            {m('slip.paidBy')}: {t(METHOD[p.method])}
          </span>
          <span className="num">{fmtMoney(p.amount)}</span>
        </div>
      ))}
      {voucher.note && (
        <div style={{ marginTop: '1mm' }}>
          {m('slip.note')}: {voucher.note}
        </div>
      )}
      <div className="grid grid-cols-2 gap-[4mm]" style={{ marginTop: '9mm', fontSize: '7.5pt' }}>
        <div style={{ borderTop: '0.6pt solid #000', paddingTop: '1mm', textAlign: 'center' }}>{m(payment ? 'slip.signRecipient' : 'slip.signPayer')}</div>
        <div style={{ borderTop: '0.6pt solid #000', paddingTop: '1mm', textAlign: 'center' }}>{m('slip.signAccountant')}</div>
      </div>
      <div className="num text-center" style={{ marginTop: '3mm', fontSize: '6.5pt' }}>
        {fmtLongDate(voucher.enteredAt, lang, 'g')} {fmtTime(voucher.enteredAt, lang)}
      </div>
    </div>
  )
}

/** renders a voucher only for the printer (hidden on screen), then the page calls printReceipt() */
export function VoucherPrintSlot({ voucher }: { voucher: Voucher | null }) {
  const { lang } = useI18n()
  // the store is read once so the slip names accounts that were deleted since
  useDb((s) => s.deletedAccounts.length)
  if (!voucher) return null
  return createPortal(
    <div className="print-only">
      <VoucherSlip voucher={voucher} lang={lang} className="print-area" />
    </div>,
    document.body
  )
}

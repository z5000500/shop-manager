import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import QRCode from 'qrcode'
import { cn } from '@/lib/cn'
import { fmtCount, fmtMoney, fmtPercent, fmtWeight, splitGross } from '@/lib/money'
import { translate } from '@/lib/i18n'
import { fmtShortDate, fmtTime } from '@/lib/format'
import { allUsers, anyAccount, useDb } from '@/store/db'
import { useShop, type Align, type ReceiptBlock, type TextSize } from '@/store/shop'
import type { CreditNote, Invoice, Lang } from '@/data/types'
import { qrDrawing } from '@/lib/print'
import { call, hasDatabase } from '@/lib/bridge'
import { zatcaPhase1Payload } from './zatca'

/**
 * Thermal receipt. 80 mm matches the Panda reference roll (~72 mm printable,
 * about 42 characters per line); 58 mm is offered for small printers. Height
 * grows with the number of items. Item blocks follow the reference: quantity ×
 * price line, Arabic name, English name with the line amount. Sizes are
 * physical (mm / pt) so the screen preview and the print match. The order,
 * alignment and size of every section come from Settings → Invoice design.
 */
const KG = { ar: 'كجم', en: 'KG' }
const TEXT_PT: Record<TextSize, number> = { sm: 7, md: 8, lg: 9.5 }
const NAME_PT: Record<TextSize, number> = { sm: 9.5, md: 11.5, lg: 13.5 }
const JUSTIFY: Record<Align, string> = { right: 'flex-end', center: 'center', left: 'flex-start' }

/** a credit note printed as its own slip: what was given back, with the invoice it belongs to and the reason */
export function noteAsInvoice(invoice: Invoice, note: CreditNote): Invoice {
  return {
    ...invoice,
    id: note.id,
    number: note.number,
    issuedAt: note.at,
    cashierId: note.userId,
    lines: note.lines.map((l) => ({ ...invoice.lines[l.index], qty: l.qty, gross: l.gross, discount: 0, net: l.net, tax: l.tax, note: undefined })),
    net: note.net,
    tax: note.tax,
    discount: 0,
    total: note.total,
    payments: note.refund,
    tendered: undefined,
    change: undefined,
    status: 'paid',
    replaces: undefined,
    replacedBy: undefined
  }
}

export function Receipt({ invoice: sale, lang = 'ar', className, copy, note }: { invoice: Invoice; lang?: Lang; className?: string; copy?: boolean; note?: CreditNote }) {
  const invoice = useMemo(() => (note ? noteAsInvoice(sale, note) : sale), [sale, note])
  const kind = note ? 'credit-note' : 'invoice'
  const t = (k: Parameters<typeof translate>[1], v?: Record<string, string | number>) => translate(lang, k, v)
  const org = useShop((s) => s.org)
  const o = useShop((s) => s.receipt)
  const [qr, setQr] = useState('')
  const [stamped, setStamped] = useState(false)
  const rate = invoice.lines[0]?.taxRate ?? org.taxRate
  const cashier = allUsers().find((u) => u.id === invoice.cashierId)
  const account = anyAccount(invoice.customerAccountId)
  const customer = account && useDb.getState().contacts.find((c) => c.id === account.contactId)
  const narrow = o.width === 58
  const small = narrow ? '6.8pt' : '7.5pt'

  useEffect(() => {
    let current = true
    const done = qrDrawing()
    const draw = (payload: string) =>
      QRCode.toString(payload, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } })
        .then((svg) => {
          if (current) setQr(svg)
        })
        .finally(done)
    const basic = () =>
      draw(
        zatcaPhase1Payload({
          seller: org.name.ar,
          vatNumber: org.vatNumber,
          timestamp: invoice.issuedAt,
          total: fmtMoney(invoice.total).replace(/,/g, ''),
          vat: fmtMoney(invoice.tax).replace(/,/g, '')
        })
      )
    // an invoice stamped for ZATCA prints its own code: the hash, the stamp and this device's key are in it
    if (hasDatabase && invoice.id) {
      setQr('')
      call('zatca.qr', { kind, id: invoice.id })
        .then((r) => {
          if (current) setStamped(!!r.qr)
          return r.qr ? draw(r.qr) : basic()
        })
        .catch(basic)
    } else void basic()
    return () => {
      current = false
      done()
    }
  }, [invoice, kind, org.name.ar, org.vatNumber])

  const method = (m: string) => t(`pay.${m === 'mada' ? 'madaShort' : m}` as 'pay.cash')
  // physical alignment: the owner chooses right / centre / left on the paper
  const text = (align: Align, size: TextSize, extra?: CSSProperties): CSSProperties => ({ textAlign: align, fontSize: `${TEXT_PT[size] - (narrow ? 0.6 : 0)}pt`, ...extra })

  const render = ({ id, align, size, text: words }: ReceiptBlock): ReactNode => {
    switch (id) {
      case 'logo':
        return (
          <div className="flex" style={{ justifyContent: JUSTIFY[align], marginBottom: '1.5mm' }}>
            {org.logo ? (
              <img src={org.logo} alt="" className="object-contain" style={{ width: size === 'lg' ? '22mm' : size === 'sm' ? '13mm' : '18mm', height: size === 'lg' ? '22mm' : size === 'sm' ? '13mm' : '18mm', filter: 'grayscale(1)' }} />
            ) : (
              <div className="flex items-center justify-center rounded-full border-[1.2pt] border-black" style={{ width: size === 'lg' ? '17mm' : size === 'sm' ? '11mm' : '14mm', height: size === 'lg' ? '17mm' : size === 'sm' ? '11mm' : '14mm' }}>
                <span style={{ fontSize: size === 'lg' ? '20pt' : size === 'sm' ? '13pt' : '17pt', fontWeight: 700, lineHeight: 1 }}>{org.name.ar.replace(/^تموينات\s+/, '').replace(/^ال/, '').slice(0, 1)}</span>
              </div>
            )}
          </div>
        )
      case 'name':
        return <div style={{ textAlign: align, fontSize: `${NAME_PT[size] - (narrow ? 1.5 : 0)}pt`, fontWeight: 700 }}>{org.name.ar}</div>
      case 'nameEn':
        return <div style={text(align, size, { letterSpacing: '0.04em' })}>{org.name.en.toUpperCase()}</div>
      case 'address':
        return <div style={text(align, size)}>{org.address[lang]}</div>
      case 'phones':
        return (
          <div style={text(align, size)} className="num">
            {org.phones.join(' · ')}
          </div>
        )
      case 'vat':
        return (
          <div style={text(align, size)}>
            {t('receipt.vatNo')} <span className="num">{org.vatNumber}</span>
          </div>
        )
      case 'title':
        return (
          <>
            <Rule dashed />
            <div style={{ textAlign: align }}>
              <div style={{ fontSize: `${TEXT_PT[size] + 1.5}pt`, fontWeight: 700 }}>{t(note ? 'receipt.creditNote' : 'receipt.simplified')}</div>
              <div style={{ fontSize: small }}>{t(note ? 'receipt.creditNoteEn' : 'receipt.simplifiedEn')}</div>
              {copy && <div style={{ fontSize: small, fontWeight: 700 }}>— {t('receipt.copy')} —</div>}
              {invoice.status === 'cancelled' && <div style={{ fontSize: '9pt', fontWeight: 700 }}>— {t('receipt.cancelled')} —</div>}
              {invoice.replacedBy && (
                <div style={{ fontSize: small, fontWeight: 700 }}>
                  — {t('receipt.replacedBy')} <span className="num">{invoice.replacedBy.number}</span> —
                </div>
              )}
            </div>
            <Rule dashed />
          </>
        )
      case 'meta':
        return (
          <>
            <Row label={t(note ? 'receipt.noteNo' : 'receipt.no')} value={<span className="num">{invoice.number}</span>} />
            {note && <Row label={t('receipt.forInvoice')} value={<span className="num">{sale.number}</span>} />}
            {note && <Row label={t('receipt.reason')} value={note.reason} />}
            {invoice.replaces && <Row label={t('receipt.replaces')} value={<span className="num">{invoice.replaces.number}</span>} />}
            <Row
              label={t('receipt.date')}
              value={
                <span className="flex gap-[1.5mm]">
                  <span className="num">{fmtShortDate(invoice.issuedAt, lang, 'g')}</span>
                  <span>{fmtTime(invoice.issuedAt, lang)}</span>
                </span>
              }
            />
            {o.showCashier && cashier && <Row label={t('receipt.cashier')} value={cashier.name} />}
            {o.showCustomer && customer && <Row label={t('receipt.customer')} value={customer.name} />}
            <Rule />
          </>
        )
      case 'items':
        return (
          <>
            <div>
              {invoice.lines.map((l, i) => {
                const unitNet = splitGross(l.unitPrice, l.taxRate).net
                const weighed = l.saleType === 'weight'
                return (
                  <div key={i} style={{ padding: '1.2mm 0', borderBottom: i < invoice.lines.length - 1 ? '0.5pt dotted #000' : undefined }}>
                    <div className="flex justify-between gap-2" style={{ fontSize: small }}>
                      {/* each part isolated so Arabic unit names never reorder the numbers */}
                      <span className="flex items-baseline gap-[1mm]">
                        <span className="num">{weighed ? fmtWeight(l.qty) : fmtCount(l.qty)}</span>
                        <span>{weighed ? (l.symbol ?? KG)[lang] : l.unitName[lang]}</span>
                        <span>{lang === 'ar' ? '×' : '@'}</span>
                        <span className="num">{fmtMoney(l.unitPrice)}</span>
                      </span>
                      {o.showUnitNet && (
                        <span>
                          {t('receipt.priceEx')} <span className="num">{fmtMoney(unitNet)}</span>
                        </span>
                      )}
                    </div>
                    {o.showEnglish ? (
                      <>
                        <div style={{ fontWeight: 600 }}>{l.name.ar}</div>
                        <div className="flex items-baseline justify-between gap-2">
                          <span style={{ fontSize: small, letterSpacing: '0.03em' }}>{l.name.en.toUpperCase()}</span>
                          <span className="num" style={{ fontWeight: 700 }}>
                            {fmtMoney(l.gross)}
                          </span>
                        </div>
                      </>
                    ) : (
                      <div className="flex items-baseline justify-between gap-2">
                        <span style={{ fontWeight: 600 }}>{l.name.ar}</span>
                        <span className="num" style={{ fontWeight: 700 }}>
                          {fmtMoney(l.gross)}
                        </span>
                      </div>
                    )}
                    {l.note && (
                      <div style={{ fontSize: small, marginTop: '0.6mm', paddingInlineStart: '1.6mm', borderInlineStart: '1pt solid #000' }}>
                        {t('receipt.note')}: {l.note}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            <Rule />
          </>
        )
      case 'totals':
        return (
          <>
            {invoice.discount > 0 && <Row label={translate(lang, 'pos.sum.discount')} value={<span className="num">−{fmtMoney(invoice.discount)}</span>} />}
            <Row label={t('receipt.subtotal')} value={<span className="num">{fmtMoney(invoice.net)}</span>} />
            <Row label={t('receipt.vat', { rate: fmtPercent(rate) })} value={<span className="num">{fmtMoney(invoice.tax)}</span>} />
            <div style={{ borderTop: '1.2pt solid #000', borderBottom: '1.2pt solid #000', margin: '1.5mm 0', padding: '1.2mm 0' }} className="flex items-baseline justify-between">
              <span style={{ fontSize: narrow ? '9.5pt' : '10.5pt', fontWeight: 700 }}>{t('receipt.total')}</span>
              <span style={{ fontSize: narrow ? '12pt' : '14pt', fontWeight: 700 }} className="flex items-baseline gap-[1.2mm]">
                <span className="num">{fmtMoney(invoice.total)}</span>
                <span style={{ fontSize: '9pt' }}>{t('cur.SAR')}</span>
              </span>
            </div>
          </>
        )
      case 'payments':
        return (
          <>
            {invoice.payments.map((p) => (
              <Row key={p.method} label={`${t(note ? 'receipt.refundBy' : 'receipt.paidBy')}: ${method(p.method)}`} value={<span className="num">{fmtMoney(p.amount)}</span>} />
            ))}
            {invoice.tendered !== undefined && (
              <>
                <Row label={t('receipt.tendered')} value={<span className="num">{fmtMoney(invoice.tendered)}</span>} />
                <Row label={t('receipt.change')} value={<span className="num">{fmtMoney(invoice.change ?? 0)}</span>} />
              </>
            )}
            <Row label={t('receipt.items')} value={<span className="num">{invoice.lines.length}</span>} />
          </>
        )
      case 'qr': {
        // a stamped code carries the hash, the stamp and the device's key: larger, so every phone reads it
        const mm = (size === 'lg' ? 32 : size === 'sm' ? 22 : 27) - (narrow ? 3 : 0) + (stamped ? 6 : 0)
        return (
          <div className="flex" style={{ justifyContent: JUSTIFY[align], marginTop: '3mm' }}>
            <div style={{ width: `${mm}mm`, height: `${mm}mm` }} dangerouslySetInnerHTML={{ __html: qr }} />
          </div>
        )
      }
      case 'footer':
        return o.footer[lang] ? <div style={{ ...text(align, size), marginTop: '2mm', fontWeight: 600, fontSize: `${TEXT_PT[size] + 0.5}pt` }}>{o.footer[lang]}</div> : null
      default: {
        // a section of the owner's own words; the Arabic stands in when the English is empty
        const line = (words?.[lang] || words?.ar || '').trim()
        return line ? <div style={{ ...text(align, size, { whiteSpace: 'pre-wrap', margin: '1mm 0' }) }}>{line}</div> : null
      }
    }
  }

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      lang={lang}
      className={cn('receipt bg-white text-black', className)}
      style={{ width: `${o.width}mm`, padding: narrow ? '4mm 3mm 6mm' : '5mm 4mm 7mm', fontSize: narrow ? '7.6pt' : '8.5pt', lineHeight: 1.38, fontFamily: '"Readex Pro Variable", sans-serif' }}
    >
      {o.blocks
        .filter((b) => b.visible)
        .map((b) => (
          <div key={b.id}>{render(b)}</div>
        ))}
    </div>
  )
}

function Row({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  )
}

function Rule({ dashed }: { dashed?: boolean }) {
  return <div style={{ borderTop: `0.8pt ${dashed ? 'dashed' : 'solid'} #000`, margin: '1.6mm 0' }} />
}

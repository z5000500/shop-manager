import { useCan } from '@/store/session'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { PencilLine, Plus, Printer, ScanBarcode, Sparkles, Trash2, TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { countOf, useMessages } from '@/lib/i18n/messages'
import { fmtMoney, parseFixed, parseMoney, splitGross, type Halalas } from '@/lib/money'
import { grossOf, netOf } from '@/lib/vatBoxes'
import { generateInternalBarcode } from '@/lib/barcode'
import type { Bilingual, Category, Product, ProductUnit, SaleType, UnitDef } from '@/data/types'
import { allBarcodes, BUILTIN_UNITS, mainOf, subOf, unitSymbol, useCatalog } from '@/store/catalog'
import { Button } from '@/components/ui/Button'
import { BarcodeLabel } from '@/components/ui/BarcodeLabel'
import { Link } from 'react-router'
import { LABEL_MM, useShop } from '@/store/shop'
import { printLabels } from '@/lib/print'
import { useSettings } from '@/store/settings'
import { Dialog } from '@/components/ui/Dialog'
import { Field, NumberInput, TextInput, inputClass } from '@/components/ui/Input'
import { SwitchField } from '@/components/ui/Switch'
import { toast } from '@/components/ui/Toast'
import { PM } from './messages'
import { UnitDialog } from './UnitDialog'
import { CategoryNameDialog } from './CategoriesDialog'
import { RebaseDialog } from './RebaseDialog'
import { DateField } from '@/components/ui/DateField'
import { DEFAULT_WARN_DAYS, EXPIRY_WARN_DAYS } from '../../../../shared/expiry'

/** a day from today, 'YYYY-MM-DD': where a new expiry date starts before the owner picks the one on the pack */
const inDays = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

interface UnitDraft {
  key: string
  id?: string
  defId?: string
  name: Bilingual
  saleType: SaleType
  symbol?: Bilingual
  /** kept from earlier data; not edited here */
  factor: number | null
  barcode: string
  /** sale and minimum prices are typed with VAT, as the customer pays them */
  price: string
  min: string
  /** «التكلفة»: cost before VAT */
  cost: string
  /** «مع الضريبة»: cost with VAT, the figure that is saved */
  costInc: string
  /** the cost box typed last; a change of VAT rate keeps it and works out the other */
  costFrom: 'net' | 'gross'
  generated?: boolean
}

interface Draft {
  id?: string
  nameAr: string
  nameEn: string
  categoryId: string
  plu: string
  taxRate: number
  track: boolean
  stock: string
  reorder: string
  quick: boolean
  active: boolean
  avgCost: boolean
  /** expiry date (owner, 2026-11-28): on or off, the day 'YYYY-MM-DD', and how many days before it to warn */
  hasExpiry: boolean
  expires: string
  warnDays: number
  createdAt?: string
  units: UnitDraft[]
}

const UNIT_FORMS = { ar: ['لا وحدات', 'وحدة واحدة', 'وحدتان', '{n} وحدات', '{n} وحدة', '{n} وحدة'], en: ['{n} unit', '{n} units'] } as const
/** one column template for the header and every unit row, so everything lines up */
const UNIT_GRID = 'grid grid-cols-[minmax(150px,1fr)_minmax(200px,1.25fr)_112px_104px_104px_104px_54px_40px] gap-3'

let keySeq = 0
const k = () => `ud${keySeq++}`
const s2 = (h: Halalas) => (h / 100).toFixed(2)
// a counted unit shows its fraction too (a carton made the base unit, sold by the piece)
const qtyStr = (milli: number, weighed: boolean) => (weighed || milli % 1000 ? (milli / 1000).toFixed(3).replace(/\.?0+$/, '') : String(milli / 1000))
const milliOf = (s: string, weighed: boolean) => (weighed ? parseFixed(s, 3) : (parseFixed(s, 0) ?? 0) * 1000)

function fromProduct(p: Product): Draft {
  const weighed = p.units[0]?.saleType === 'weight'
  return {
    id: p.id,
    nameAr: p.name.ar,
    nameEn: p.name.en,
    categoryId: p.categoryId,
    plu: p.plu ?? '',
    taxRate: p.taxRate,
    track: p.stock !== null,
    stock: p.stock === null ? '' : qtyStr(p.stock, weighed),
    reorder: p.reorderAt === undefined ? '' : qtyStr(p.reorderAt, weighed),
    quick: !!p.quick,
    active: p.active,
    avgCost: p.avgCost ?? true,
    hasExpiry: !!p.expiresOn,
    expires: p.expiresOn ?? '',
    warnDays: p.expiryWarnDays ?? DEFAULT_WARN_DAYS,
    createdAt: p.createdAt,
    units: p.units.map((u) => ({
      key: k(),
      id: u.id,
      defId: u.defId,
      name: u.name,
      saleType: u.saleType,
      symbol: u.symbol,
      factor: u.factor,
      barcode: u.barcode ?? '',
      price: s2(u.price),
      min: s2(u.minPrice),
      cost: s2(splitGross(u.cost, p.taxRate).net),
      costInc: s2(u.cost),
      costFrom: 'gross'
    }))
  }
}

const unitFromDef = (d: UnitDef): UnitDraft => ({ key: k(), defId: d.id, name: d.name, saleType: d.saleType, symbol: d.symbol, factor: null, barcode: '', price: '', min: '', cost: '', costInc: '', costFrom: 'gross' })

function blank(categoryId: string): Draft {
  const org = useShop.getState().org
  return { nameAr: '', nameEn: '', categoryId, plu: '', taxRate: org.taxRate, track: true, stock: '', reorder: '', quick: false, active: true, avgCost: useSettings.getState().avgCostDefault, hasExpiry: false, expires: '', warnDays: DEFAULT_WARN_DAYS, units: [unitFromDef(BUILTIN_UNITS[0])] }
}

type Errors = { nameAr?: string; category?: string; plu?: string; units?: string; unit: Record<string, { price?: string; min?: string; barcode?: string }> }
type Naming = { mode: 'main' } | { mode: 'sub'; parent: Category } | { mode: 'rename'; cat: Category } | null

const editBtn =
  'inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-rule bg-field text-ink-2 hover:border-rule-strong hover:text-rail-ink disabled:pointer-events-none disabled:opacity-40'

export function ProductEditor({ product, onClose }: { product: Product | 'new' | null; onClose: () => void }) {
  const seesCost = useCan('cost')
  const { t, lang, pick } = useI18n()
  const m = useMessages(PM)
  const products = useCatalog((s) => s.products)
  const categories = useCatalog((s) => s.categories)
  const saveProduct = useCatalog((s) => s.saveProduct)
  const [draft, setDraft] = useState<Draft>(() => blank(''))
  const [showErrors, setShowErrors] = useState(false)
  const [unitOpen, setUnitOpen] = useState(false)
  const [naming, setNaming] = useState<Naming>(null)
  const [done, setDone] = useState<{ name: string; labels: { unit: string; code: string; price: Halalas }[] } | null>(null)
  const [rebasing, setRebasing] = useState<ProductUnit | null>(null)
  const open = product !== null
  const labelSize = useShop((s) => s.label.size)
  // a saved product that does not count its stock yet: switching counting on takes the quantity typed
  const startsHere = !!product && product !== 'new' && product.stock === null

  useEffect(() => {
    if (!product) return
    const firstMain = useCatalog.getState().categories.find((c) => !c.parentId)?.id ?? ''
    setDraft(product === 'new' ? blank(firstMain) : fromProduct(product))
    setShowErrors(false)
    setDone(null)
  }, [product])

  const set = <K extends keyof Draft>(key: K, v: Draft[K]) => setDraft((d) => ({ ...d, [key]: v }))
  const setUnit = (key: string, patch: Partial<UnitDraft>) => setDraft((d) => ({ ...d, units: d.units.map((u) => (u.key === key ? { ...u, ...patch } : u)) }))
  const base = draft.units[0]
  const weighed = base?.saleType === 'weight'
  const baseLabel = base ? pick(weighed ? unitSymbol({ saleType: 'weight', name: base.name, symbol: base.symbol }) : base.name) : ''
  const mains = categories.filter((c) => !c.parentId)
  const main = mainOf(categories, draft.categoryId)
  const sub = subOf(categories, draft.categoryId)
  const subs = main ? categories.filter((c) => c.parentId === main.id) : []

  const others = useMemo(() => allBarcodes(products, draft.id), [products, draft.id])

  const errors: Errors = useMemo(() => {
    const e: Errors = { unit: {} }
    if (!draft.nameAr.trim()) e.nameAr = m('err.nameAr')
    if (!draft.categoryId) e.category = m('cat.needMain')
    if (!draft.units.length) e.units = m('err.units')
    const plu = draft.plu.trim()
    if (plu) {
      const clash = products.find((p) => p.id !== draft.id && p.plu === plu)
      if (clash) e.plu = m('err.dupPlu', { code: plu, name: pick(clash.name) })
    }
    const seen = new Map<string, number>()
    for (const u of draft.units) if (u.barcode.trim()) seen.set(u.barcode.trim(), (seen.get(u.barcode.trim()) ?? 0) + 1)
    for (const u of draft.units) {
      const ue: Errors['unit'][string] = {}
      const price = parseMoney(u.price)
      const min = parseMoney(u.min)
      if (!price) ue.price = m('err.price')
      if (price && min && min > price) ue.min = m('err.minAbove')
      const code = u.barcode.trim()
      if (code && !/^[A-Za-z0-9-]+$/.test(code)) ue.barcode = m('err.badBarcode')
      else if (code && (seen.get(code) ?? 0) > 1) ue.barcode = m('err.dupInside')
      else if (code && others.has(code)) ue.barcode = m('err.dupBarcode', { name: pick(others.get(code)!.name) })
      if (Object.keys(ue).length) e.unit[u.key] = ue
    }
    return e
  }, [draft, products, others, m, pick])
  const hasErrors = !!(errors.nameAr || errors.category || errors.plu || errors.units || Object.keys(errors.unit).length)
  const missing = draft.units.filter((u) => !u.barcode.trim())

  const takenCodes = () => new Set([...others.keys(), ...draft.units.map((u) => u.barcode.trim()).filter(Boolean)])
  const generateFor = (keys: string[]) => {
    const taken = takenCodes()
    setDraft((d) => ({
      ...d,
      units: d.units.map((u) => {
        if (!keys.includes(u.key)) return u
        const code = generateInternalBarcode(taken)
        taken.add(code)
        return { ...u, barcode: code, generated: true }
      })
    }))
  }

  /**
   * «اجعلها أساسية» (owner, 2026-11-27). A product not saved yet simply puts the
   * unit first; a saved one asks how many old units make the new one and
   * converts its stock in the database (RebaseDialog), then the form follows.
   */
  const makeBase = (u: UnitDraft) => {
    if (!draft.id) {
      setDraft((d) => ({ ...d, units: [u, ...d.units.filter((x) => x.key !== u.key)] }))
      toast(m('rb.moved', { unit: pick(u.name) }), 'info')
      return
    }
    const unit = products.find((p) => p.id === draft.id)?.units.find((x) => x.id === u.id)
    if (!unit) return toast(m('rb.saveFirst'), 'warn')
    setRebasing(unit)
  }
  const afterRebase = (saved: Product, f: number | null) => {
    setRebasing(null)
    setDraft((d) => {
      const first = d.units.find((x) => x.id === saved.units[0].id)
      if (!first) return fromProduct(saved)
      const wasWeighed = d.units[0]?.saleType === 'weight'
      const nowWeighed = saved.units[0].saleType === 'weight'
      const reorder = d.reorder ? milliOf(d.reorder, wasWeighed) : null
      // a reorder level typed in counted units stays a whole number
      const nextReorder = reorder === null || f === null ? null : nowWeighed ? Math.round(reorder / f) : Math.round(reorder / f / 1000) * 1000
      return {
        ...d,
        units: [first, ...d.units.filter((x) => x.key !== first.key)].map((x) => ({ ...x, factor: saved.units.find((s) => s.id === x.id)?.factor ?? null })),
        stock: saved.stock === null ? d.stock : qtyStr(saved.stock, nowWeighed),
        reorder: nextReorder === null ? d.reorder : qtyStr(nextReorder, nowWeighed)
      }
    })
  }

  /** a new VAT rate keeps the cost box typed last and works out the other one */
  const setRate = (rate: number) =>
    setDraft((d) => ({ ...d, taxRate: rate, units: d.units.map((u) => (u.costFrom === 'net' ? { ...u, costInc: grossOf(u.cost, rate) } : { ...u, cost: netOf(u.costInc, rate) })) }))

  const [saving, setSaving] = useState(false)
  const save = async () => {
    if (saving) return
    if (hasErrors) {
      setShowErrors(true)
      toast(m('err.fix'), 'warn')
      return
    }
    const taken = takenCodes()
    const labels: { unit: string; code: string; price: Halalas }[] = []
    const units: ProductUnit[] = draft.units.map((u, i) => {
      let barcode = u.barcode.trim()
      const priceInc = parseMoney(u.price) ?? 0
      const minTyped = parseMoney(u.min)
      if (!barcode) {
        barcode = generateInternalBarcode(taken)
        taken.add(barcode)
      }
      if (!u.barcode.trim() || u.generated) labels.push({ unit: pick(u.name), code: barcode, price: priceInc })
      return {
        id: u.id ?? `u-${Date.now().toString(36)}${i}`,
        name: u.name,
        defId: u.defId,
        saleType: u.saleType,
        symbol: u.symbol,
        factor: i === 0 ? 1 : u.factor,
        barcode,
        price: priceInc,
        minPrice: minTyped === null ? priceInc : minTyped,
        cost: parseMoney(u.costInc) ?? 0
      }
    })
    const scale = (s: string) => milliOf(s, weighed)
    const p: Product = {
      id: draft.id ?? `p-${Date.now().toString(36)}`,
      name: { ar: draft.nameAr.trim(), en: draft.nameEn.trim() },
      categoryId: draft.categoryId,
      plu: draft.plu.trim() || undefined,
      taxRate: draft.taxRate,
      units,
      stock: draft.track ? scale(draft.stock) ?? 0 : null,
      reorderAt: draft.track && draft.reorder ? scale(draft.reorder) ?? undefined : undefined,
      quick: draft.quick,
      active: draft.active,
      avgCost: draft.avgCost,
      // switched off (or left empty) means the product has no expiry date
      expiresOn: draft.hasExpiry && draft.expires ? draft.expires : undefined,
      expiryWarnDays: draft.warnDays,
      createdAt: draft.createdAt
    }
    setSaving(true)
    try {
      await saveProduct(p)
    } catch (e) {
      // the database refused it (say, a barcode another product took): the editor stays open
      toast(e instanceof Error ? e.message : String(e), 'warn')
      return
    } finally {
      setSaving(false)
    }
    toast(m('ed.saved', { name: p.name.ar }))
    if (labels.length) setDone({ name: pick(p.name), labels })
    else onClose()
  }

  if (done)
    return (
      <Dialog
        open={open}
        onOpenChange={(o) => !o && onClose()}
        title={m('gen.title')}
        description={m('gen.body')}
        width="max-w-xl"
        footer={
          <>
            <Button icon={<Printer className="size-4" />} onClick={() => void printLabels(LABEL_MM[labelSize][0], LABEL_MM[labelSize][1])}>
              {m('gen.print')}
            </Button>
            <Button variant="primary" onClick={onClose}>
              {m('gen.done')}
            </Button>
          </>
        }
      >
        {/* each label prints on its own page at the size chosen in Settings → Barcode labels */}
        <style>{`@media print { @page { size: ${LABEL_MM[labelSize][0]}mm ${LABEL_MM[labelSize][1]}mm; margin: 0 } }`}</style>
        <div className="print-area flex flex-wrap justify-center gap-3 print:block">
          {done.labels.map((l) => (
            <BarcodeLabel key={l.code} name={done.name} unit={l.unit} price={fmtMoney(l.price)} code={l.code} />
          ))}
        </div>
        <Link to="/settings?section=labels" className="mt-4 inline-block text-[13px] font-medium text-mada hover:underline">
          {m('gen.design')}
        </Link>
      </Dialog>
    )

  const err = (key: string) => (showErrors ? errors.unit[key] : undefined)

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={product === 'new' ? m('ed.newTitle') : m('ed.editTitle')}
      description={product !== 'new' && product ? `${pick(product.name)} · ${countOf(lang, product.units.length, UNIT_FORMS)}` : undefined}
      width="max-w-[1080px]"
      footer={
        <>
          <Button onClick={onClose} className="me-auto">
            {t('common.cancel')}
          </Button>
          <Button variant="primary" onClick={save} disabled={saving}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-7">
        <Section title={m('ed.basics')}>
          {/* three equal columns; every row's fields start on the same line */}
          <div className="grid items-start gap-x-5 gap-y-4 md:grid-cols-3">
            <Field label={m('ed.nameAr')} htmlFor="p-ar" error={showErrors ? errors.nameAr : undefined}>
              <TextInput id="p-ar" value={draft.nameAr} onChange={(e) => set('nameAr', e.target.value)} className={cn(showErrors && errors.nameAr && 'border-owe')} autoFocus={product === 'new'} />
            </Field>
            <Field label={m('ed.nameEn')} hint={m('ed.nameEnHint')} htmlFor="p-en">
              <TextInput id="p-en" dir="ltr" value={draft.nameEn} onChange={(e) => set('nameEn', e.target.value)} />
            </Field>
            <Field label={m('ed.plu')} hint={showErrors && errors.plu ? undefined : m('ed.pluHint')} error={showErrors ? errors.plu : undefined} htmlFor="p-plu">
              <TextInput id="p-plu" dir="ltr" inputMode="numeric" value={draft.plu} onChange={(e) => set('plu', e.target.value.replace(/\s/g, ''))} className="num" />
            </Field>

            <Field label={m('cat.main')} htmlFor="p-main" error={showErrors ? errors.category : undefined}>
              <div className="flex gap-1.5">
                <select
                  id="p-main"
                  value={main?.id ?? ''}
                  onChange={(e) => (e.target.value === '__new' ? setNaming({ mode: 'main' }) : set('categoryId', e.target.value))}
                  className={cn(inputClass, 'min-w-0 flex-1', showErrors && errors.category && 'border-owe')}
                >
                  {!main && <option value="">—</option>}
                  {mains.map((c) => (
                    <option key={c.id} value={c.id}>
                      {pick(c.name)}
                    </option>
                  ))}
                  <option value="__new">{m('cat.newMain')}</option>
                </select>
                <button type="button" disabled={!main} onClick={() => main && setNaming({ mode: 'rename', cat: main })} className={editBtn} title={m('cat.rename')} aria-label={m('cat.rename')}>
                  <PencilLine className="size-4" />
                </button>
              </div>
            </Field>
            <Field label={m('cat.sub')} hint={m('cat.subHint')} htmlFor="p-sub">
              <div className="flex gap-1.5">
                <select
                  id="p-sub"
                  value={sub?.id ?? ''}
                  disabled={!main}
                  onChange={(e) => (e.target.value === '__new' ? main && setNaming({ mode: 'sub', parent: main }) : set('categoryId', e.target.value || main?.id || ''))}
                  className={cn(inputClass, 'min-w-0 flex-1')}
                >
                  <option value="">{m('cat.subNone')}</option>
                  {subs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {pick(c.name)}
                    </option>
                  ))}
                  <option value="__new">{m('cat.newSub')}</option>
                </select>
                <button type="button" disabled={!sub} onClick={() => sub && setNaming({ mode: 'rename', cat: sub })} className={editBtn} title={m('cat.rename')} aria-label={m('cat.rename')}>
                  <PencilLine className="size-4" />
                </button>
              </div>
            </Field>
            <Field label={m('ed.rate')} htmlFor="p-rate">
              <select id="p-rate" value={draft.taxRate} onChange={(e) => setRate(Number(e.target.value))} className={inputClass}>
                <option value={1500}>{m('ed.rate15')}</option>
                <option value={0}>{m('ed.rate0')}</option>
              </select>
            </Field>

            <SwitchField label={m('ed.status')} checked={draft.active} onChange={(v) => set('active', v)} on={m('ed.statusOn')} off={m('ed.statusOff')} />
            <SwitchField label={m('ed.quickLabel')} checked={draft.quick} onChange={(v) => set('quick', v)} on={m('ed.quickOn')} off={m('ed.quickOff')} />
            <SwitchField label={m('ed.avgCost')} checked={draft.avgCost} onChange={(v) => set('avgCost', v)} on={m('ed.avgOn')} off={m('ed.avgOff')} />
          </div>
        </Section>

        <Section title={m('ed.stock')}>
          <div className="grid items-start gap-x-5 gap-y-4 md:grid-cols-3">
            <SwitchField label={m('ed.trackLabel')} checked={draft.track} onChange={(v) => set('track', v)} on={m('ed.trackOn')} off={m('ed.trackOff')} hint={m('ed.trackHint')} />
            {draft.track && (
              <>
                {/* a new product, or a saved one that did not count its stock until now, starts from the quantity typed here (owner, 2026-11-28) */}
                <Field label={m('ed.openingQty')} hint={product === 'new' ? undefined : startsHere ? m('ed.startQtyHint') : m('ed.openingQtyHint')} htmlFor="p-stock">
                  <NumberInput id="p-stock" value={draft.stock} onValueChange={(v) => set('stock', v)} decimals={weighed ? 3 : 0} suffix={baseLabel} disabled={product !== 'new' && !startsHere} placeholder="0" />
                </Field>
                <Field label={m('ed.reorder')} hint={m('ed.reorderHint')} htmlFor="p-reorder">
                  <NumberInput id="p-reorder" value={draft.reorder} onValueChange={(v) => set('reorder', v)} decimals={weighed ? 3 : 0} suffix={baseLabel} placeholder="0" />
                </Field>
              </>
            )}
          </div>
          {/* expiry date (owner, 2026-11-28): the nearest one on the shelf and how early to be warned */}
          <div className="grid items-start gap-x-5 gap-y-4 md:grid-cols-3">
            <SwitchField
              label={m('ed.expiry')}
              checked={draft.hasExpiry}
              onChange={(v) => setDraft((d) => ({ ...d, hasExpiry: v, expires: v && !d.expires ? inDays(60) : d.expires }))}
              on={m('ed.expiryOn')}
              off={m('ed.expiryOff')}
              hint={m('ed.expiryHint')}
            />
            {draft.hasExpiry && (
              <>
                <Field label={m('ed.expiresOn')} htmlFor="p-expires">
                  <DateField id="p-expires" value={draft.expires || inDays(60)} onChange={(v) => set('expires', v)} aria-label={m('ed.expiresOn')} />
                </Field>
                <Field label={m('ed.warnBefore')} htmlFor="p-warn">
                  <select id="p-warn" value={draft.warnDays} onChange={(e) => set('warnDays', Number(e.target.value))} className={inputClass}>
                    {EXPIRY_WARN_DAYS.map((d) => (
                      <option key={d} value={d}>
                        {m(`ed.p${d}`)}
                      </option>
                    ))}
                  </select>
                </Field>
              </>
            )}
          </div>
        </Section>

        <Section
          title={m('ed.units')}
          hint={m('ed.unitsHint')}
          action={
            <Button icon={<Plus className="size-4" />} onClick={() => setUnitOpen(true)}>
              {m('ed.addUnit')}
            </Button>
          }
        >
          <div className="overflow-x-auto">
            <div className="min-w-[960px]">
              <div className={cn(UNIT_GRID, 'items-center border-b border-rule pb-2 text-xs font-medium text-ink-2')}>
                <span>{m('ed.units')}</span>
                <span>{m('ed.barcode')}</span>
                <span>{m('ed.price')}</span>
                <span>{m('ed.min')}</span>
                <span className={cn(!seesCost && 'invisible')}>{m('ed.cost')}</span>
                <span className={cn(!seesCost && 'invisible')}>{m('ed.costInc')}</span>
                <span className={cn('text-end', !seesCost && 'invisible')}>{m('ed.margin')}</span>
                <span />
              </div>

              {draft.units.map((u, i) => {
                const e = err(u.key)
                const priceInc = parseMoney(u.price)
                const net = priceInc === null ? null : splitGross(priceInc, draft.taxRate).net
                const cost = parseMoney(u.costInc)
                // both with VAT, so the margin compares like with like
                const margin = priceInc && cost !== null ? Math.round(((priceInc - cost) / priceInc) * 100) : null
                return (
                  <div key={u.key} className={cn(UNIT_GRID, 'items-start border-b border-rule-soft py-3')}>
                    <div className="flex min-h-10 min-w-0 flex-wrap items-center gap-1.5">
                      <span className="font-medium text-ink">{pick(u.name)}</span>
                      <span className={cn('rounded-full border px-1.5 text-2xs leading-[18px]', u.saleType === 'weight' ? 'border-credit-line text-credit' : 'border-rule text-ink-2')}>
                        {m(u.saleType === 'weight' ? 'unit.weight' : 'unit.count')}
                      </span>
                      {i === 0 ? (
                        <span className="rounded bg-rail px-1.5 text-2xs leading-[18px] text-on-rail">{m('ed.base')}</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => makeBase(u)}
                          title={m('ed.makeBaseHint')}
                          className="rounded border border-rule-strong bg-field px-1.5 text-2xs leading-[18px] text-ink-2 hover:border-rail hover:bg-rail hover:text-on-rail focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mada-line"
                        >
                          {m('ed.makeBase')}
                        </button>
                      )}
                    </div>

                    <div>
                      <div className="flex gap-1.5">
                        <input
                          dir="ltr"
                          value={u.barcode}
                          onChange={(ev) => setUnit(u.key, { barcode: ev.target.value.trim(), generated: false })}
                          placeholder="—"
                          className={cn(inputClass, 'num min-w-0 flex-1', e?.barcode && 'border-owe')}
                          aria-label={m('ed.barcode')}
                        />
                        <button
                          type="button"
                          onClick={() => generateFor([u.key])}
                          className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-rule bg-field text-ink-2 hover:border-rule-strong hover:text-rail-ink"
                          title={m('ed.generate')}
                          aria-label={m('ed.generate')}
                        >
                          <Sparkles className="size-4" />
                        </button>
                      </div>
                      {e?.barcode ? <p className="mt-1 text-xs text-owe">{e.barcode}</p> : u.generated ? <p className="mt-1 text-xs text-cash">{m('ed.generated')}</p> : null}
                    </div>

                    <div>
                      <NumberInput value={u.price} onValueChange={(v) => setUnit(u.key, { price: v })} placeholder="0.00" className={cn(e?.price && 'border-owe')} aria-label={m('ed.price')} />
                      {priceInc !== null && priceInc > 0 && <p className="mt-1 text-2xs text-ink-3">{m('ed.exc', { v: fmtMoney(net ?? 0) })}</p>}
                      {e?.price && <p className="mt-1 text-xs text-owe">{e.price}</p>}
                    </div>

                    <div>
                      <NumberInput value={u.min} onValueChange={(v) => setUnit(u.key, { min: v })} placeholder={u.price || '0.00'} className={cn(e?.min && 'border-owe')} aria-label={m('ed.min')} />
                      {e?.min && <p className="mt-1 text-xs text-owe">{e.min}</p>}
                    </div>

                    {/* cost and margin are the owner's to see; for others the columns stay empty and the saved cost is kept */}
                    <div className={cn(!seesCost && 'invisible')}>
                      <NumberInput value={u.cost} onValueChange={(v) => setUnit(u.key, { cost: v, costInc: grossOf(v, draft.taxRate), costFrom: 'net' })} placeholder="0.00" aria-label={m('ed.cost')} tabIndex={seesCost ? undefined : -1} />
                    </div>
                    <div className={cn(!seesCost && 'invisible')}>
                      <NumberInput value={u.costInc} onValueChange={(v) => setUnit(u.key, { costInc: v, cost: netOf(v, draft.taxRate), costFrom: 'gross' })} placeholder="0.00" aria-label={m('ed.costInc')} tabIndex={seesCost ? undefined : -1} />
                    </div>

                    <span className={cn('num flex h-10 items-center justify-end text-sm', margin !== null && margin < 0 ? 'font-semibold text-owe' : 'text-ink-2', !seesCost && 'invisible')}>{margin === null ? '—' : `${margin}%`}</span>

                    <button
                      type="button"
                      disabled={draft.units.length === 1}
                      onClick={() => setDraft((d) => ({ ...d, units: d.units.filter((x) => x.key !== u.key) }))}
                      className="inline-flex size-10 items-center justify-center rounded-md text-ink-3 hover:bg-owe-soft hover:text-owe disabled:opacity-30"
                      aria-label={m('ed.removeUnit')}
                      title={m('ed.removeUnit')}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
          {showErrors && errors.units && <p className="text-sm text-owe">{errors.units}</p>}

          {missing.length > 0 && (
            <div className="flex items-start gap-3 border-s-4 border-warn-line bg-warn-soft px-4 py-3">
              <ScanBarcode className="mt-0.5 size-5 shrink-0 text-warn" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-warn">{m('ed.noBarcodeTitle', { count: countOf(lang, missing.length, UNIT_FORMS) })}</div>
                <p className="mt-0.5 text-[13px] leading-relaxed text-ink-2">{m('ed.noBarcodeBody')}</p>
              </div>
              <Button size="sm" icon={<Sparkles className="size-4" />} onClick={() => generateFor(missing.map((u) => u.key))}>
                {m('ed.generateNow')}
              </Button>
            </div>
          )}
          {showErrors && hasErrors && (
            <p className="flex items-center gap-2 text-sm text-owe">
              <TriangleAlert className="size-4" />
              {m('err.fix')}
            </p>
          )}
        </Section>
      </div>

      <UnitDialog
        open={unitOpen}
        used={draft.units.map((u) => u.defId ?? '')}
        onClose={() => setUnitOpen(false)}
        onPick={(def) => {
          setDraft((d) => ({ ...d, units: [...d.units, unitFromDef(def)] }))
          setUnitOpen(false)
        }}
      />
      <CategoryNameDialog naming={naming} onClose={() => setNaming(null)} onDone={(c) => set('categoryId', c.id)} />
      <RebaseDialog product={rebasing && draft.id ? (products.find((p) => p.id === draft.id) ?? null) : null} unit={rebasing} onClose={() => setRebasing(null)} onDone={afterRebase} />
    </Dialog>
  )
}

function Section({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid content-start gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-rule-soft pb-3">
        <div>
          <h3 className="text-base font-semibold text-ink">{title}</h3>
          {hint && <p className="mt-1 text-xs text-ink-3">{hint}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  )
}

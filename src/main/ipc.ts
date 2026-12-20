import { app, BrowserWindow, dialog, ipcMain, session, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { CHANNEL, type ApiErrorCode, type OpInput, type OpName, type OpOutput, type Result } from '../shared/api'
import type { Cap } from '../shared/permissions'
import { SELLER_ID_SCHEMES } from '../shared/zatca'
import type { Product, Role } from '../shared/types'
import { backupFolder, createBackup, dailyBackup, database, dbStatus, describeBackup, eraseShop, listBackups, paths, restoreBackupFile, restoreLocalCopy, startDatabase } from './db/app'
import { fileStamp } from './db/files'
import { exportTable } from './export'
import { listPrinters, printerChoice, printPage } from './print'
import * as t from './db/schema'
import { OpError, type Ctx } from './services/context'
import { addUser, auditList, can, isSetUp, listUserAccounts, managerApproves, sessionInfo, signIn, updateUser, workingUser } from './services/auth'
import { getShop, saveSetting, saveShopCard } from './services/shop'
import { addAccount, addAccountCategory, addContact, addReminder, addTx, contactById, deleteAccount, deleteTx, getAccounts, updateAccount, updateContact, updateReminder, updateTx } from './services/accounts'
import { addExpense, addExpenseCategory, expenseEntries, getExpenses } from './services/expenses'
import { addEmployee, addPayroll, ensureAccruals, entriesOf, getPayroll, updateEmployee } from './services/payroll'
import { addPurchase, addPurchaseReturn, cancelPurchase, getPurchases, purchaseEffects } from './services/purchases'
import { addVoucher, cancelVoucher, getVouchers, voucherEntries } from './services/vouchers'
import { accountSales, cancelInvoice, getSales, invoiceById, replaceInvoice, replacementNote, reprint, returnItems, saleEffects, salesSpan, sell } from './services/sales'
import { closeShift, correctClosing, getShiftFigures, getShifts, openShift } from './services/shifts'
import { getNoticeState, markNoticesRead } from './services/notices'
import { finishSetup } from './services/setup'
import { importProducts, parseProductSheet } from './services/importProducts'
import { readCsv, readXlsx } from './services/xlsx'
import { organizationOf } from './services/context'
import { getUsers } from './services/users'
import { afterDocuments, connectZatca, disconnectZatca, eraseAllowed, forgetZatca, sendZatca, stamper, startZatca, writeXml, writeXmlArchive, zatcaState } from './zatca/runtime'
import { listDocuments, qrOf, statusesOf } from './zatca/service'
import { addCategory, addUnitDef, adjustStockMany, deleteCategory, getCatalog, listStockMoves, productById, rebaseProduct, renameCategory, saveProduct, setExpiry, stockHistory } from './services/catalog'

/**
 * The only door from the screens into the database. Every operation has a
 * name, a schema its input must pass, and one function that runs it. Anything
 * else is refused. Operations are added here section by section as each
 * screen is connected (docs/BACKEND_PLAN.md phase 4).
 */
interface Handler<K extends OpName> {
  input: z.ZodType<OpInput<K>>
  run: (input: OpInput<K>, sender: WebContents) => OpOutput<K> | Promise<OpOutput<K>>
}

/**
 * The app starts with Windows (owner's decision 9: on unless switched off in
 * Settings), so reminders and the daily copy do not wait for someone to open
 * it. Only the installed app registers itself, never a development run.
 */
export function applyAutoStart(on: boolean): void {
  // a trial run on a separate data folder (checks) never registers itself with Windows
  if (app.isPackaged && !process.env['SHOP_MANAGER_USER_DATA']) app.setLoginItemSettings({ openAtLogin: on })
}

/** called once the database is open: the saved choice, on when nothing was chosen yet */
export function startWithWindows(): void {
  try {
    const row = database().db.select().from(t.settings).where(eq(t.settings.key, 'autoStart')).get()
    applyAutoStart(row?.value !== false)
  } catch {
    // a shop whose database could not open keeps whatever Windows already holds
  }
}

/** who signed in on this computer; kept only while the app runs, so every start asks again */
let sessionUserId: string | null = null

/** who is working: the signed-in user, or the owner while the shop has no password at all */
function working(): { id: string; role: Role } {
  return workingUser(database().db, sessionUserId)
}

function ctx(): Ctx {
  const { db } = database()
  return { db, userId: working().id, now: () => new Date(), stamp: stamper() }
}

/**
 * What an operation needs: 'open' runs before anyone signed in (the sign-in
 * screen itself), 'any' needs someone signed in, and a permission (or one of
 * several) needs a role that has it (src/shared/permissions.ts).
 */
type Need = 'open' | 'any' | Cap | Cap[]
const NEEDS: { [K in OpName]: Need } = {
  'app.info': 'open',
  'app.retry': 'open',
  'setup.finish': 'open',
  'session.get': 'open',
  'session.signIn': 'open',
  'session.lock': 'open',
  'auth.approve': 'any',
  'user.list': 'users',
  'user.add': 'users',
  'user.update': 'users',
  'audit.list': 'users',
  // a screen exports what it already shows to whoever is working
  'export.table': 'any',
  'products.pickImport': 'products',
  'products.import': 'products',
  'printers.list': 'settings',
  'print.page': 'any',
  'backup.list': 'users',
  'backup.daily': 'users',
  'backup.create': 'users',
  'backup.pick': 'users',
  'backup.restore': 'users',
  'shop.erase': 'users',
  'shop.get': 'any',
  'shop.saveCard': 'settings',
  'settings.save': 'settings',
  'catalog.get': 'any',
  'product.save': 'products',
  'product.rebase': 'products',
  // whoever keeps the stock looks after the shelf's expiry dates
  'product.expiry': 'stock',
  'category.add': 'products',
  'category.rename': 'products',
  'category.delete': 'products',
  'unit.add': 'products',
  'stock.adjust': 'stock',
  'stock.moves': 'stock',
  'stock.history': 'stock',
  'accounts.get': 'any',
  // a new customer at the till, a new supplier on a purchase
  'contact.add': ['accounts', 'sell', 'purchases'],
  'account.add': ['accounts', 'sell', 'purchases'],
  'contact.update': 'accounts',
  'accountCategory.add': 'accounts',
  'account.update': 'accounts',
  'account.delete': 'accounts',
  'account.sales': 'accounts',
  'tx.add': 'accounts',
  'tx.update': 'accounts',
  'tx.delete': 'accounts',
  'reminder.add': 'accounts',
  'reminder.update': 'accounts',
  'sales.get': ['sell', 'reports'],
  'sales.span': ['sell', 'reports'],
  'users.get': 'any',
  'sale.sell': 'sell',
  'sale.reprint': 'sell',
  'sale.return': 'returns',
  'sale.cancel': 'editInvoice',
  'sale.replace': 'editInvoice',
  'shifts.get': 'any',
  'shift.figures': ['closing', 'sell'],
  'shift.open': 'closing',
  'shift.close': 'closing',
  'shift.correct': 'correctClosing',
  'purchases.get': 'purchases',
  'purchase.add': 'purchases',
  'purchase.cancel': 'purchases',
  'purchase.return': 'purchases',
  'vouchers.get': 'accounts',
  'voucher.add': 'accounts',
  'voucher.cancel': 'accounts',
  'expenses.get': 'expenses',
  'expense.add': 'expenses',
  'expenseCategory.add': 'expenses',
  'payroll.get': 'payroll',
  'employee.add': 'payroll',
  'employee.update': 'payroll',
  'payroll.add': 'payroll',
  // salaries are recorded by the calendar, whoever is at the till
  'payroll.accrue': 'any',
  'notices.get': 'any',
  'zatca.get': 'any',
  'zatca.connect': 'users',
  'zatca.disconnect': 'users',
  'zatca.send': 'users',
  'zatca.docs': 'users',
  'zatca.statuses': 'any',
  'zatca.qr': 'any',
  'zatca.saveXml': ['editInvoice', 'reports'],
  'zatca.exportXml': 'users',
  'notices.read': 'any'
}

/** a brand-new shop may be started from a backup before it has an owner to sign in */
const BEFORE_SETUP: OpName[] = ['backup.pick', 'backup.restore']

function allowed(op: OpName): void {
  const need = NEEDS[op]
  if (need === 'open') return
  if (BEFORE_SETUP.includes(op) && !isSetUp(database().db)) return
  const { role } = working()
  if (need === 'any') return
  const caps = Array.isArray(need) ? need : [need]
  if (!caps.some((c) => can(role, c))) throw new OpError('not-allowed', 'Your account is not allowed to do this')
}

/** one approval the manager gave at the till: used once, within a few minutes */
const approvals = new Map<string, number>()
function approvedBelowMin(lines: { approvedBelowMin?: boolean }[], token: string | undefined): void {
  if (!lines.some((l) => l.approvedBelowMin) || can(working().role, 'belowMin')) return
  const until = token ? approvals.get(token) : undefined
  if (!token || !until || until < Date.now()) throw new OpError('not-allowed', 'Selling below the lowest price needs the manager’s approval')
  approvals.delete(token)
}

/** cost and margin are the owner's to see: other roles get the products without their costs */
const withoutCosts = (products: Product[]): Product[] => (can(working().role, 'cost') ? products : products.map((p) => ({ ...p, units: p.units.map((u) => ({ ...u, cost: 0 })) })))

const text = (max: number) => z.string().max(max)
const bilingual = (max: number) => z.object({ ar: text(max), en: text(max) })
const currency = z.enum(['SAR', 'USD', 'AED', 'EGP', 'KWD', 'BHD', 'QAR', 'OMR', 'JOD', 'EUR', 'INR', 'PKR'])

const shopCardPatch = z
  .object({
    name: bilingual(120),
    vatNumber: text(15),
    crNumber: text(20).nullable(),
    phones: z.array(text(30)).max(10),
    address: bilingual(300),
    defaultCurrency: currency,
    taxRate: z.number().int(),
    pricesIncludeTax: z.boolean(),
    closingTime: text(5),
    // a data URL of a small image
    logo: text(400_000).nullable()
  })
  .partial()
  .strict()

const setting = z.discriminatedUnion('key', [
  z.object({ key: z.literal('receipt'), value: z.record(z.string(), z.unknown()) }),
  z.object({ key: z.literal('label'), value: z.record(z.string(), z.unknown()) }),
  z.object({ key: z.literal('belowMinPolicy'), value: z.enum(['approval', 'block']) }),
  z.object({ key: z.literal('avgCostDefault'), value: z.boolean() }),
  z.object({ key: z.literal('dateMode'), value: z.enum(['gh', 'hg', 'g', 'h']) }),
  z.object({ key: z.literal('autoStart'), value: z.boolean() }),
  z.object({ key: z.literal('printers'), value: z.object({ receipt: text(300), label: text(300) }) }),
  // the shop's tax address and device details for ZATCA (src/shared/zatca.ts)
  z.object({
    key: z.literal('zatca'),
    value: z.object({
      idScheme: z.enum(SELLER_ID_SCHEMES),
      idNumber: text(30),
      street: text(120),
      building: text(4),
      district: text(120),
      city: text(120),
      postalCode: text(5),
      additionalNumber: text(4),
      branchName: text(120),
      industry: text(120),
      location: text(120),
      zeroRate: z.object({ id: z.enum(['Z', 'E', 'O']), reasonCode: text(30), reason: text(200) })
    })
  })
])

/* ------------------------------ products ------------------------------ */

const id = text(80).min(1)
const money = z.number().int().min(0)
const milli = z.number().int()
const saleType = z.enum(['piece', 'weight'])
const unitSchema = z.object({
  id: id.optional(),
  name: bilingual(60),
  saleType,
  defId: id.optional(),
  symbol: bilingual(20).optional(),
  factor: z.number().positive().nullable(),
  barcode: text(40).optional(),
  price: money,
  minPrice: money,
  cost: money
})
const productFields = {
  name: bilingual(200),
  categoryId: id,
  plu: text(10).optional(),
  taxRate: z.number().int().min(0).max(10_000),
  stock: milli.nullable(),
  reorderAt: milli.optional(),
  quick: z.boolean().optional(),
  active: z.boolean(),
  avgCost: z.boolean().optional(),
  priceEntry: z.enum(['inclusive', 'exclusive']).optional(),
  note: text(1000).optional(),
  // null takes the date off; left out keeps the one on record
  expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  expiryWarnDays: z.number().int().optional()
}
const productDraft = z.object({ ...productFields, id: id.optional(), units: z.array(unitSchema).min(1).max(20), opKey: text(80).optional() })
/* ------------------------------ accounts ------------------------------ */

const instant = text(40).min(1)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const int = z.number().int()
const payIn = z.enum(['cash', 'mada', 'transfer'])
const saleMethod = z.enum(['cash', 'mada', 'transfer', 'credit'])
const contactFields = {
  name: text(200),
  kind: z.enum(t.CONTACT_KINDS),
  phone: text(30).optional(),
  email: text(200).optional(),
  vatNumber: text(20).optional(),
  categoryId: id,
  note: text(1000).optional()
}
const opening = z.object({ amount: int, date: day })
/* ------------------------- sales and shifts ------------------------- */

const saleDraft = z.object({
  lines: z
    .array(z.object({ productId: id, unitId: id, qty: int.positive(), unitPrice: money, note: text(300).optional(), approvedBelowMin: z.boolean().optional() }))
    .min(1)
    .max(500),
  discount: money,
  customerAccountId: id.optional(),
  payments: z.array(z.object({ method: saleMethod, amount: int })).min(1).max(4),
  tendered: money.optional(),
  approvalToken: text(64).optional()
})
const entered = z.object({ cash: money.nullable(), mada: money.nullable(), transfer: money.nullable() })

/* ------------------------------ employees ------------------------------ */

const pauses = z.array(z.object({ from: day, to: day.optional(), reason: text(300).optional() })).max(200)
const employeeFields = {
  name: text(200),
  phone: text(30).optional(),
  jobTitle: text(100).optional(),
  idNumber: text(30).optional(),
  salary: money,
  startDate: day,
  firstPayDate: day,
  status: z.enum(['active', 'suspended', 'archived']).optional(),
  pauses: pauses.optional(),
  userId: id.nullable().optional(),
  note: text(1000).optional()
}

/* ------------------------------ purchases ------------------------------ */

const purchaseLines = z
  .array(z.object({ productId: id, unitId: id, qty: int.positive(), cost: int.positive(), gross: int.positive().optional(), factor: z.number().positive().optional() }))
  .min(1)
  .max(500)
const counted = z.object({ cash: money, mada: money, transfer: money })

const handlers: { [K in OpName]: Handler<K> } = {
  'app.info': {
    input: z.undefined(),
    run: () => ({ db: dbStatus(), appVersion: app.getVersion(), dataDir: paths().root })
  },
  'app.retry': {
    input: z.undefined(),
    run: () => {
      if (dbStatus().status === 'ready') return dbStatus()
      const status = startDatabase()
      if (status.status === 'ready') startZatca()
      return status
    }
  },
  'setup.finish': {
    input: z.object({
      name: bilingual(120),
      vatNumber: text(15),
      crNumber: text(20).optional(),
      phones: z.array(text(30)).max(10),
      address: bilingual(300),
      taxRate: z.number().int().min(0).max(10_000),
      closingTime: text(5),
      logo: text(400_000).optional(),
      ownerName: text(120),
      password: text(100).optional()
    }),
    run: (input) => {
      const { db } = database()
      const { ownerId } = finishSetup(db, () => new Date(), input)
      // the owner who just set the shop up is the one working
      sessionUserId = ownerId
      return sessionInfo(db, sessionUserId)
    }
  },
  'session.get': {
    input: z.undefined(),
    run: () => sessionInfo(database().db, sessionUserId)
  },
  'session.signIn': {
    input: z.object({ userId: id, secret: text(100) }),
    run: (input) => {
      const { db } = database()
      sessionUserId = signIn({ db, now: () => new Date() }, input).id
      return sessionInfo(db, sessionUserId)
    }
  },
  'session.lock': {
    input: z.undefined(),
    run: () => {
      sessionUserId = null
      return null
    }
  },
  'auth.approve': {
    input: z.object({ secret: text(100) }),
    run: (input) => {
      const by = managerApproves({ db: database().db, now: () => new Date() }, input.secret)
      const token = randomBytes(16).toString('hex')
      approvals.set(token, Date.now() + 5 * 60_000)
      return { token, by: by.name }
    }
  },
  'user.list': {
    input: z.undefined(),
    run: () => listUserAccounts(database().db)
  },
  'user.add': {
    input: z.object({ name: text(120), role: z.enum(t.ROLES), pin: text(6).optional(), password: text(100).optional() }),
    run: (input) => addUser(ctx(), input)
  },
  'user.update': {
    input: z.object({ id, patch: z.object({ name: text(120), role: z.enum(t.ROLES), active: z.boolean(), pin: text(6).nullable(), password: text(100).nullable() }).partial() }),
    run: (input) => updateUser(ctx(), input)
  },
  'audit.list': {
    input: z.object({ before: instant.optional(), limit: z.number().int().min(1).max(500).optional() }),
    run: (input) => auditList(ctx(), input)
  },
  'products.pickImport': {
    input: z.object({ file: text(1000).optional() }).optional(),
    run: async (input, sender) => {
      const c = ctx()
      let file = input?.file
      if (!file) {
        const win = BrowserWindow.fromWebContents(sender)
        const pick = { title: 'مدير المحل · ملف المنتجات', properties: ['openFile' as const], filters: [{ name: 'Excel / CSV', extensions: ['xlsx', 'csv'] }] }
        const r = win ? await dialog.showOpenDialog(win, pick) : await dialog.showOpenDialog(pick)
        if (r.canceled || !r.filePaths[0]) return null
        file = r.filePaths[0]
      }
      const bytes = readFileSync(file)
      let cells: string[][]
      try {
        cells = extname(file).toLowerCase() === '.csv' ? readCsv(bytes.toString('utf8')) : readXlsx(bytes)
      } catch {
        throw new OpError('conflict', 'The file could not be read. Save it as an Excel workbook (.xlsx) or as CSV, then choose it again')
      }
      const parsed = parseProductSheet(cells, organizationOf(c.db).taxRate)
      // someone who may not see costs cannot set them either
      const rows = can(working().role, 'cost') ? parsed.rows : parsed.rows.map((r) => ({ ...r, cost: 0 }))
      return { file, rows, problems: parsed.problems }
    }
  },
  'products.import': {
    input: z.object({
      rows: z
        .array(
          z.object({
            row: int,
            nameAr: text(200),
            nameEn: text(200),
            category: text(80),
            sub: text(80),
            unit: text(60),
            barcode: text(40),
            price: money,
            minPrice: money,
            cost: money,
            stock: milli.min(0).nullable(),
            reorderAt: milli.min(0).nullable(),
            plu: text(10),
            taxRate: z.number().int().min(0).max(10_000)
          })
        )
        .min(1)
        .max(20_000),
      general: text(80),
      piece: text(60),
      avgCost: z.boolean()
    }),
    run: (input) => {
      const c = ctx()
      const rows = can(working().role, 'cost') ? input.rows : input.rows.map((r) => ({ ...r, cost: 0 }))
      const { added } = importProducts(c, { ...input, rows })
      const data = getCatalog(c)
      return { added, catalog: { ...data, products: withoutCosts(data.products) } }
    }
  },
  'printers.list': {
    input: z.undefined(),
    run: async (_input, sender) => ({ printers: await listPrinters(sender), choice: printerChoice(database().db) })
  },
  'print.page': {
    input: z.object({ kind: z.enum(['receipt', 'label']), copies: z.number().int().min(1).max(5).optional(), widthMm: z.number().min(10).max(300).optional(), heightMm: z.number().min(10).max(300).optional() }),
    run: (input, sender) => printPage(sender, database().db, input)
  },
  'export.table': {
    input: z.object({
      format: z.enum(['pdf', 'xlsx']),
      fileName: text(200),
      title: text(200),
      subtitle: text(400).optional(),
      shop: text(200).optional(),
      rtl: z.boolean(),
      columns: z.array(z.object({ label: text(100), money: z.boolean().optional() })).min(1).max(40),
      rows: z.array(z.array(z.union([z.string().max(2000), z.number(), z.null()])).max(40)).max(200_000),
      footer: z.array(z.union([z.string().max(2000), z.number(), z.null()])).max(40).optional(),
      file: text(1000).optional()
    }),
    run: (input, sender) => exportTable(input, sender)
  },
  'backup.list': {
    input: z.undefined(),
    run: () => ({ rows: listBackups(), folder: backupFolder() })
  },
  'backup.daily': {
    input: z.undefined(),
    run: () => ({ ok: dailyBackup(true).ok })
  },
  'backup.create': {
    input: z.object({ password: text(200).min(4), file: text(1000).optional() }),
    run: async (input, sender) => {
      database()
      let file = input.file
      if (!file) {
        const win = BrowserWindow.fromWebContents(sender)
        const pick = { title: 'مدير المحل · حفظ النسخة الاحتياطية', defaultPath: join(app.getPath('documents'), `shop-backup-${fileStamp().slice(0, 10)}.smbackup`), filters: [{ name: 'Shop Manager backup', extensions: ['smbackup'] }] }
        const r = win ? await dialog.showSaveDialog(win, pick) : await dialog.showSaveDialog(pick)
        if (r.canceled || !r.filePath) return null
        file = r.filePath
      }
      return createBackup(file, input.password, app.getVersion())
    }
  },
  'backup.pick': {
    input: z.object({ file: text(1000).optional() }).optional(),
    run: async (input, sender) => {
      let file = input?.file
      if (!file) {
        const win = BrowserWindow.fromWebContents(sender)
        const pick = { title: 'مدير المحل · اختيار النسخة الاحتياطية', properties: ['openFile' as const], filters: [{ name: 'Shop Manager backup', extensions: ['smbackup'] }] }
        const r = win ? await dialog.showOpenDialog(win, pick) : await dialog.showOpenDialog(pick)
        if (r.canceled || !r.filePaths[0]) return null
        file = r.filePaths[0]
      }
      const d = describeBackup(file)
      return { file: d.file, createdAt: d.createdAt, shop: d.shop, size: d.size, newer: d.newer }
    }
  },
  'backup.restore': {
    input: z.object({ file: text(1000).optional(), password: text(200).optional(), localId: id.optional() }),
    run: async (input, sender) => {
      database()
      if (input.localId) restoreLocalCopy(input.localId)
      else if (input.file && input.password) restoreBackupFile(input.file, input.password)
      else throw new OpError('bad-input', 'Choose a backup and type its password')
      // the restored shop has its own users and passwords: whoever is at the till signs in again
      sessionUserId = null
      startZatca()
      await session.defaultSession.clearStorageData({ storages: ['indexdb', 'cachestorage'] })
      setTimeout(() => sender.reload(), 300)
      return null
    }
  },
  'shop.erase': {
    input: z.object({ confirm: z.literal('erase'), backup: z.boolean() }),
    run: async (input, sender) => {
      database()
      eraseAllowed()
      const result = eraseShop(input.backup)
      forgetZatca()
      // the new, empty shop has no passwords: whoever is at the till starts it
      sessionUserId = null
      // the screens keep the shop card, designs and preferences on this computer too: start them fresh
      await session.defaultSession.clearStorageData({ storages: ['localstorage', 'indexdb', 'cachestorage'] })
      setTimeout(() => sender.reload(), 300)
      return result
    }
  },
  'shop.get': {
    input: z.undefined(),
    run: () => getShop(ctx())
  },
  'shop.saveCard': {
    input: shopCardPatch as unknown as z.ZodType<OpInput<'shop.saveCard'>>,
    run: (patch) => saveShopCard(ctx(), patch)
  },
  'settings.save': {
    input: setting,
    run: (input) => {
      saveSetting(ctx(), input)
      if (input.key === 'autoStart') applyAutoStart(input.value !== false)
      return null
    }
  },
  'catalog.get': {
    input: z.undefined(),
    run: () => {
      const data = getCatalog(ctx())
      return { ...data, products: withoutCosts(data.products) }
    }
  },
  'product.save': {
    input: productDraft as unknown as z.ZodType<OpInput<'product.save'>>,
    run: (input) => {
      const c = ctx()
      // someone who may not see costs cannot change them either: units keep the cost they had
      if (!can(working().role, 'cost')) {
        const old = input.id ? productById(c.db, input.id) : undefined
        input = { ...input, units: input.units.map((u) => ({ ...u, cost: old?.units.find((o) => o.id === u.id)?.cost ?? 0 })) }
      }
      const r = saveProduct(c, input)
      return { ...r, product: withoutCosts([r.product])[0] }
    }
  },
  'product.rebase': {
    input: z.object({ productId: id, unitId: id, perOld: z.number().positive().max(1_000_000).optional(), opKey: text(80).optional() }),
    run: (input) => withoutCosts([rebaseProduct(ctx(), input)])[0]
  },
  'product.expiry': {
    input: z.object({ productId: id, expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), warnDays: z.number().int(), opKey: text(80).optional() }),
    run: (input) => withoutCosts([setExpiry(ctx(), input)])[0]
  },
  'category.add': {
    input: z.object({ name: bilingual(80), parentId: id.optional() }),
    run: (input) => addCategory(ctx(), input)
  },
  'category.rename': {
    input: z.object({ id, name: bilingual(80) }),
    run: (input) => {
      renameCategory(ctx(), input)
      return null
    }
  },
  'category.delete': {
    input: z.object({ id }),
    run: (input) => {
      deleteCategory(ctx(), input)
      return null
    }
  },
  'unit.add': {
    input: z.object({ name: bilingual(60), saleType, symbol: bilingual(20).optional() }),
    run: (input) => addUnitDef(ctx(), input)
  },
  'stock.adjust': {
    input: z.object({
      items: z.array(z.object({ productId: id, qty: milli, kind: z.enum(['count', 'damaged', 'expired', 'other']), reason: text(200) })).min(1).max(5000),
      opKey: text(80).optional()
    }),
    run: (input) => adjustStockMany(ctx(), input)
  },
  'accounts.get': {
    input: z.undefined(),
    run: () => getAccounts(ctx())
  },
  'contact.add': {
    input: z.object({ ...contactFields, opKey: text(80).optional() }) as unknown as z.ZodType<OpInput<'contact.add'>>,
    run: (input) => addContact(ctx(), input)
  },
  'contact.update': {
    input: z.object({ id, patch: z.object(contactFields).partial() }) as unknown as z.ZodType<OpInput<'contact.update'>>,
    run: (input) => updateContact(ctx(), input)
  },
  'accountCategory.add': {
    input: z.object({ name: bilingual(80) }),
    run: (input) => addAccountCategory(ctx(), input)
  },
  'account.add': {
    input: z.object({
      account: z.object({ contactId: id.optional(), type: z.enum(['creditor', 'debtor']), currency, creditLimit: money.optional(), openingBalance: opening.optional() }),
      newContact: z.object(contactFields).optional(),
      opKey: text(80).optional()
    }) as unknown as z.ZodType<OpInput<'account.add'>>,
    run: (input) => {
      const c = ctx()
      const account = addAccount(c, input)
      return { account, contact: contactById(c, account.contactId) }
    }
  },
  'account.update': {
    input: z.object({ id, patch: z.object({ creditLimit: money.nullable(), openingBalance: opening.nullable(), type: z.enum(['creditor', 'debtor']), currency }).partial() }),
    // null clears: the operation reads a key that is present as "change it"
    run: (input) => updateAccount(ctx(), input as unknown as Parameters<typeof updateAccount>[1])
  },
  'account.delete': {
    input: z.object({ id }),
    run: (input) => {
      deleteAccount(ctx(), input)
      return null
    }
  },
  'tx.add': {
    input: z.object({ accountId: id, kind: z.enum(['debt', 'payment']), amount: int.positive(), date: instant, method: payIn.optional(), note: text(1000).optional(), opKey: text(80).optional() }),
    run: (input) => addTx(ctx(), input)
  },
  'tx.update': {
    input: z.object({ id, patch: z.object({ kind: z.enum(['debt', 'payment']), amount: int.positive(), date: instant, method: payIn, note: text(1000) }).partial() }),
    run: (input) => updateTx(ctx(), input)
  },
  'tx.delete': {
    input: z.object({ id }),
    run: (input) => {
      deleteTx(ctx(), input)
      return null
    }
  },
  'reminder.add': {
    input: z.object({ accountId: id, at: instant, note: text(500) }),
    run: (input) => addReminder(ctx(), input)
  },
  'reminder.update': {
    input: z.object({ id, patch: z.object({ at: instant, note: text(500), done: z.boolean() }).partial() }),
    run: (input) => updateReminder(ctx(), input)
  },
  'sales.get': {
    input: z.object({ since: instant.optional(), before: instant.optional(), number: text(40).optional(), exact: z.boolean().optional() }).optional(),
    run: (input) => getSales(ctx(), input ?? {})
  },
  'sales.span': {
    input: z.undefined(),
    run: () => salesSpan(ctx())
  },
  'account.sales': {
    input: z.object({ accountIds: z.array(id).max(200) }),
    run: (input) => accountSales(ctx(), input)
  },
  'users.get': {
    input: z.undefined(),
    run: () => getUsers(ctx())
  },
  'sale.sell': {
    input: saleDraft.extend({ opKey: text(80).optional() }),
    run: (input) => {
      const c = ctx()
      approvedBelowMin(input.lines, input.approvalToken)
      const invoice = sell(c, input)
      afterDocuments()
      return { invoice, ...saleEffects(c.db, { invoiceIds: [invoice.id], noteIds: [] }) }
    }
  },
  'sale.reprint': {
    input: z.object({ invoiceId: id }),
    run: (input) => reprint(ctx(), input)
  },
  'sale.return': {
    input: z.object({
      invoiceId: id,
      picks: z.array(z.object({ index: int.min(0), qty: int.min(0), restock: z.enum(['sellable', 'damaged', 'none']) })).min(1).max(500),
      refund: z.array(z.object({ method: saleMethod, amount: int })).max(4),
      reason: text(500),
      opKey: text(80).optional()
    }),
    run: (input) => {
      const c = ctx()
      const note = returnItems(c, input)
      afterDocuments()
      return { note, invoice: invoiceById(c.db, note.invoiceId), ...saleEffects(c.db, { invoiceIds: [], noteIds: [note.id] }) }
    }
  },
  'sale.cancel': {
    input: z.object({ invoiceId: id, reason: text(500), opKey: text(80).optional() }),
    run: (input) => {
      const c = ctx()
      const note = cancelInvoice(c, input)
      afterDocuments()
      return { note, invoice: invoiceById(c.db, note.invoiceId), ...saleEffects(c.db, { invoiceIds: [], noteIds: [note.id] }) }
    }
  },
  'sale.replace': {
    input: z.object({ originalId: id, draft: saleDraft, reason: text(500), opKey: text(80).optional() }),
    run: (input) => {
      const c = ctx()
      approvedBelowMin(input.draft.lines, input.draft.approvalToken)
      const invoice = replaceInvoice(c, input)
      afterDocuments()
      const note = replacementNote(c.db, input.originalId)
      return { invoice, original: invoiceById(c.db, input.originalId), note, ...saleEffects(c.db, { invoiceIds: [invoice.id], noteIds: [note.id] }) }
    }
  },
  'shifts.get': {
    input: z.undefined(),
    run: () => getShifts(ctx())
  },
  'shift.figures': {
    input: z.object({ shiftId: id }),
    run: (input) => getShiftFigures(ctx(), input)
  },
  'shift.open': {
    input: z.object({ openingFloat: money, opKey: text(80).optional() }),
    run: (input) => {
      const c = ctx()
      openShift(c, input)
      return getShifts(c)
    }
  },
  'shift.close': {
    input: z.object({ shiftId: id, entered, note: text(500).optional(), opKey: text(80).optional() }),
    run: (input) => closeShift(ctx(), input)
  },
  'shift.correct': {
    input: z.object({ shiftId: id, counted, reason: text(500), opKey: text(80).optional() }),
    run: (input) => correctClosing(ctx(), input)
  },
  'purchases.get': {
    input: z.undefined(),
    run: () => getPurchases(ctx())
  },
  'purchase.add': {
    input: z.object({
      supplierAccountId: id,
      supplierRef: text(60).optional(),
      date: instant,
      lines: purchaseLines,
      paid: z.array(z.object({ method: payIn, amount: money })).max(3),
      note: text(1000).optional(),
      opKey: text(80).optional()
    }),
    run: (input) => {
      const c = ctx()
      const purchase = addPurchase(c, input)
      const fx = purchaseEffects(c.db, { purchaseIds: [purchase.id], returnIds: [] })
      return { purchase, entries: fx.entries, products: withoutCosts(fx.products) }
    }
  },
  'purchase.cancel': {
    input: z.object({ id, reason: text(500), opKey: text(80).optional() }),
    run: (input) => {
      const c = ctx()
      const purchase = cancelPurchase(c, input)
      const fx = purchaseEffects(c.db, { purchaseIds: [purchase.id], returnIds: [] })
      return { purchase, entries: fx.entries, products: withoutCosts(fx.products) }
    }
  },
  'purchase.return': {
    input: z.object({ supplierAccountId: id, purchaseId: id.optional(), date: instant, lines: purchaseLines, reason: text(500), opKey: text(80).optional() }),
    run: (input) => {
      const c = ctx()
      const purchaseReturn = addPurchaseReturn(c, input)
      const fx = purchaseEffects(c.db, { purchaseIds: [], returnIds: [purchaseReturn.id] })
      return { purchaseReturn, entries: fx.entries, products: withoutCosts(fx.products) }
    }
  },
  'vouchers.get': {
    input: z.undefined(),
    run: () => getVouchers(ctx())
  },
  'voucher.add': {
    input: z.object({
      kind: z.enum(['payment', 'receipt']),
      date: instant,
      lines: z.array(z.object({ accountId: id, amount: int.positive(), note: text(200).optional() })).min(1).max(200),
      paid: z.array(z.object({ method: payIn, amount: money })).max(3),
      note: text(1000).optional(),
      opKey: text(80).optional()
    }),
    run: (input) => {
      const c = ctx()
      const voucher = addVoucher(c, input)
      return { voucher, entries: voucherEntries(c.db, [voucher.id]) }
    }
  },
  'voucher.cancel': {
    input: z.object({ id, reason: text(500), opKey: text(80).optional() }),
    run: (input) => {
      const c = ctx()
      const voucher = cancelVoucher(c, input)
      return { voucher, entries: voucherEntries(c.db, [voucher.id]) }
    }
  },
  'expenses.get': {
    input: z.undefined(),
    run: () => getExpenses(ctx())
  },
  'expense.add': {
    input: z.object({ categoryId: id, amount: int.positive(), method: saleMethod, accountId: id.optional(), date: instant, note: text(1000).optional(), opKey: text(80).optional() }),
    run: (input) => {
      const c = ctx()
      const expense = addExpense(c, input)
      return { expense, entries: expenseEntries(c.db, expense.id) }
    }
  },
  'expenseCategory.add': {
    input: z.object({ name: bilingual(80) }),
    run: (input) => addExpenseCategory(ctx(), input)
  },
  'payroll.get': {
    input: z.undefined(),
    run: () => getPayroll(ctx())
  },
  'employee.add': {
    input: z.object({ ...employeeFields, opKey: text(80).optional() }) as unknown as z.ZodType<OpInput<'employee.add'>>,
    run: (input) => {
      const c = ctx()
      const employee = addEmployee(c, input)
      return { employee, entries: entriesOf(c, employee.id) }
    }
  },
  'employee.update': {
    input: z.object({ id, patch: z.object(employeeFields).partial() }) as unknown as z.ZodType<OpInput<'employee.update'>>,
    run: (input) => updateEmployee(ctx(), input)
  },
  'payroll.add': {
    input: z.object({ employeeId: id, kind: z.enum(['bonus', 'payment', 'advance', 'deduction']), amount: int.positive(), date: instant, method: z.enum(['cash', 'transfer']).optional(), note: text(1000).optional(), opKey: text(80).optional() }),
    run: (input) => addPayroll(ctx(), input)
  },
  'payroll.accrue': {
    input: z.undefined(),
    run: () => {
      const c = ctx()
      const added = ensureAccruals(c)
      return added ? { added, payroll: getPayroll(c).payroll } : { added }
    }
  },
  'stock.moves': {
    input: z.undefined(),
    run: () => listStockMoves(ctx(), {})
  },
  'notices.get': {
    input: z.undefined(),
    run: () => getNoticeState(ctx())
  },
  'notices.read': {
    input: z.object({ keys: z.array(text(4000)).max(500) }),
    run: (input) => {
      markNoticesRead(ctx(), input)
      return null
    }
  },
  'stock.history': {
    input: z.object({ productId: id, limit: z.number().int().min(1).max(2000).optional() }),
    run: (input) => stockHistory(ctx(), input)
  },
  'zatca.get': {
    input: z.undefined(),
    run: () => zatcaState()
  },
  'zatca.connect': {
    input: z.object({ env: z.enum(t.ZATCA_ENVS), otp: text(10) }),
    run: (input) => connectZatca(ctx(), input)
  },
  'zatca.disconnect': {
    input: z.object({ confirm: z.literal('disconnect') }),
    run: () => disconnectZatca(ctx())
  },
  'zatca.send': {
    input: z.object({ retry: text(80).optional() }).optional(),
    run: (input) => sendZatca(ctx(), input)
  },
  'zatca.docs': {
    input: z.object({ status: z.enum(t.ZATCA_STATUSES).optional(), limit: z.number().int().min(1).max(500).optional() }),
    run: (input) => listDocuments(ctx(), input)
  },
  'zatca.statuses': {
    input: z.object({ ids: z.array(id).max(50_000) }),
    run: (input) => statusesOf(database().db, input.ids)
  },
  'zatca.qr': {
    input: z.object({ kind: z.enum(['invoice', 'credit-note']), id }),
    run: (input) => ({ qr: qrOf(database().db, input) })
  },
  'zatca.saveXml': {
    input: z.object({ kind: z.enum(['invoice', 'credit-note']), id, file: text(1000).optional() }),
    run: (input, sender) =>
      writeXml(input, async (number) => {
        if (input.file) return input.file
        const win = BrowserWindow.fromWebContents(sender)
        const pick = { title: 'مدير المحل · حفظ ملف الفاتورة XML', defaultPath: join(app.getPath('documents'), `${number}.xml`), filters: [{ name: 'XML', extensions: ['xml'] }] }
        const r = win ? await dialog.showSaveDialog(win, pick) : await dialog.showSaveDialog(pick)
        return r.canceled || !r.filePath ? null : r.filePath
      })
  },
  'zatca.exportXml': {
    input: z.object({ from: text(30), to: text(30), file: text(1000).optional() }),
    run: (input, sender) =>
      writeXmlArchive(input, async () => {
        if (input.file) return input.file
        const win = BrowserWindow.fromWebContents(sender)
        const pick = { title: 'مدير المحل · حفظ فواتير XML', defaultPath: join(app.getPath('documents'), `zatca-xml-${input.from.slice(0, 10)}.zip`), filters: [{ name: 'ZIP', extensions: ['zip'] }] }
        const r = win ? await dialog.showSaveDialog(win, pick) : await dialog.showSaveDialog(pick)
        return r.canceled || !r.filePath ? null : r.filePath
      })
  }
}

/** only our own window may call: the dev server while developing, the packaged files otherwise */
function trusted(e: IpcMainInvokeEvent): boolean {
  const url = e.senderFrame?.url ?? ''
  const dev = process.env['ELECTRON_RENDERER_URL']
  return url.startsWith('file://') || (!!dev && url.startsWith(dev))
}

const fail = (code: ApiErrorCode, message: string): Result<never> => ({ ok: false, error: { code, message } })

export function registerIpc(): void {
  ipcMain.handle(CHANNEL, async (e, op: unknown, input: unknown): Promise<Result<unknown>> => {
    if (!trusted(e)) return fail('not-allowed', 'Calls are accepted from the app window only.')
    if (typeof op !== 'string' || !(op in handlers)) return fail('unknown-op', `Unknown operation: ${String(op)}`)
    const h = handlers[op as OpName] as unknown as Handler<OpName>
    const parsed = h.input.safeParse(input)
    if (!parsed.success) return fail('bad-input', parsed.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; '))
    try {
      allowed(op as OpName)
      return { ok: true, value: await h.run(parsed.data, e.sender) }
    } catch (err) {
      const code = (err as { code?: unknown }).code
      if (err instanceof OpError) return fail(err.code, err.message)
      if (code === 'not-ready') return fail('not-ready', (err as Error).message)
      console.error(`[${op}]`, err)
      return fail('failed', err instanceof Error ? err.message : String(err))
    }
  })
}

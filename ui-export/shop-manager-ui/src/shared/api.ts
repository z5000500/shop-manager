import type { Organization } from './types'

/**
 * The contract between the screens and the database. The screens never touch
 * the database: they ask the main process to run one named operation, the
 * main process checks the input, runs the whole operation in one transaction
 * and answers with a Result. Nothing else crosses the bridge.
 */

export type DbStatus =
  | { status: 'ready'; version: number; created: boolean }
  | { status: 'error'; code: 'key-missing' | 'key-unreadable' | 'wrong-key' | 'newer' | 'failed'; message: string }

export interface AppInfo {
  db: DbStatus
  appVersion: string
  /** where this shop's data, key and backups live */
  dataDir: string
}

/** the shop card as the screens use it: identity, VAT, end of day, logo (the receipt's last line lives in the receipt design) */
export type ShopCard = Omit<Organization, 'receiptFooter'> & { logo?: string }

/** part of the shop card; null clears the registration number or the logo */
export type ShopCardPatch = Partial<Omit<ShopCard, 'crNumber' | 'logo'>> & { crNumber?: string | null; logo?: string | null }

/** settings kept as one value each; the screens own their shapes (receipt and label designs, policies) */
export const SETTING_KEYS = ['receipt', 'label', 'belowMinPolicy', 'avgCostDefault', 'dateMode', 'autoStart'] as const
export type SettingKey = (typeof SETTING_KEYS)[number]

export interface ApiOps {
  'app.info': { input: undefined; output: AppInfo }
  /**
   * Erases the whole shop from this computer (owner only, Settings → «بيانات المحل»):
   * a full copy is kept in the backups folder first, then the app starts as new.
   */
  /** backup: the owner's answer to «هل تريد حفظ نسخة احتياطية قبل الحذف؟» */
  'shop.erase': { input: { confirm: 'erase'; backup: boolean }; output: { backupFile: string | null } }
  /** Settings: the shop card and the saved settings */
  'shop.get': { input: undefined; output: { card: ShopCard; settings: Partial<Record<SettingKey, unknown>> } }
  /** changes part of the shop card; only what really changed is saved and logged */
  'shop.saveCard': { input: ShopCardPatch; output: ShopCard }
  'settings.save': { input: { key: SettingKey; value: unknown }; output: null }
}

export type OpName = keyof ApiOps
export type OpInput<K extends OpName> = ApiOps[K]['input']
export type OpOutput<K extends OpName> = ApiOps[K]['output']

export type ApiErrorCode = 'unknown-op' | 'bad-input' | 'not-ready' | 'not-allowed' | 'conflict' | 'not-found' | 'failed'
export type Result<T> = { ok: true; value: T } | { ok: false; error: { code: ApiErrorCode; message: string } }

export const CHANNEL = 'shop:call'

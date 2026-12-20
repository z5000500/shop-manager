import type { Role } from './types'

/**
 * What each role can do: the table the owner approved in Settings →
 * «المستخدمون والصلاحيات». The screens use it to show or hide pages and
 * buttons, and the main process checks it again before running an operation,
 * so a hidden button is never the only protection.
 */
export const CAPS = [
  'sell',
  'discount',
  'belowMin',
  'cost',
  'editInvoice',
  'returns',
  'products',
  'stock',
  'purchases',
  'accounts',
  'expenses',
  'closing',
  'reports',
  'settings',
  // not in the table because only the owner ever has them
  'payroll',
  'users',
  'correctClosing'
] as const
export type Cap = (typeof CAPS)[number]

export const ROLE_CAPS: Record<Role, readonly Cap[]> = {
  owner: CAPS,
  cashier: ['sell', 'discount', 'returns', 'expenses', 'closing'],
  inventory: ['products', 'stock', 'purchases']
}

export const roleCan = (role: Role, cap: Cap): boolean => ROLE_CAPS[role].includes(cap)

/** the page each side-bar link needs; a page not listed is open to everyone who signed in */
export const PAGE_CAP: Record<string, Cap> = {
  '/': 'reports',
  '/pos': 'sell',
  '/invoices': 'sell',
  '/products': 'products',
  '/inventory': 'stock',
  '/purchases': 'purchases',
  '/accounts': 'accounts',
  '/vouchers': 'accounts',
  '/expenses': 'expenses',
  '/closing': 'closing',
  '/contacts': 'accounts',
  '/employees': 'payroll',
  '/reports': 'reports'
}

/** where someone lands after signing in: the first page their role may open */
export function homeOf(role: Role): string {
  if (roleCan(role, 'reports')) return '/'
  if (roleCan(role, 'sell')) return '/pos'
  if (roleCan(role, 'products')) return '/products'
  return '/settings'
}

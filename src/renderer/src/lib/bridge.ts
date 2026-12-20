import type { ApiErrorCode, OpInput, OpName, OpOutput } from '../../../shared/api'
import { useSettings } from '@/store/settings'
import { arabicError } from './errors'

/**
 * The screens' way to the database. Only the desktop app has it; the browser
 * preview (localhost:5173) runs on demo data and has no database.
 */
export const desktop = typeof window !== 'undefined' ? window.shopManager : undefined
export const hasDatabase = !!desktop?.call

export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string
  ) {
    super(message)
  }
}

/** the message a refused or failed operation shows the user, in the language of the screens */
export function errorText(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e)
  if (useSettings.getState().lang !== 'ar') return message
  return arabicError(message, e instanceof ApiError ? e.code : undefined)
}

/** runs one operation in the main process; throws ApiError when it is refused or fails */
export async function call<K extends OpName>(op: K, input: OpInput<K>): Promise<OpOutput<K>> {
  if (!desktop?.call) throw new ApiError('not-ready', 'No database in the browser preview')
  const r = await desktop.call(op, input)
  if (!r.ok) throw new ApiError(r.error.code, r.error.message)
  return r.value
}

import type { Halalas } from '@/lib/money'
import { accountBalance, contactOf, useDb } from '@/store/db'
import { useCart } from './cart'

export interface CreditCheck {
  name: string
  amount: Halalas
  after: Halalas
  limit?: Halalas
  state: 'ok' | 'near' | 'over'
}

/** What a sale on account does to the chosen customer's balance (alert at 80% and above the limit). */
export function useCreditCheck(amount: Halalas): CreditCheck | null {
  const customerId = useCart((s) => s.customerAccountId)
  const txs = useDb((s) => s.transactions)
  const acc = useDb((s) => s.accounts.find((a) => a.id === customerId))
  if (!acc) return null
  const after = accountBalance(acc, txs) + amount
  const limit = acc.creditLimit
  const state = limit === undefined ? 'ok' : after > limit ? 'over' : after >= limit * 0.8 ? 'near' : 'ok'
  return { name: contactOf(acc).name, amount, after, limit, state }
}

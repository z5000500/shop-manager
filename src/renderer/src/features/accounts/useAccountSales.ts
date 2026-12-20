import { useEffect, useMemo, useState } from 'react'
import type { SaleDoc } from '../../../../shared/api'
import { call } from '@/lib/bridge'
import { useDb } from '@/store/db'
import { live } from '@/store/live'

/**
 * Every sale on these customer accounts, whatever its date, without lines:
 * what a statement and the customer's page list. The desktop app asks the
 * database (the screens hold recent invoices only); the browser preview reads
 * the demo invoices.
 */
export function useAccountSales(accountIds: string[]): SaleDoc[] {
  const key = accountIds.join(',')
  const invoices = useDb((s) => s.invoices)
  const version = useDb((s) => s.salesVersion)
  const [docs, setDocs] = useState<SaleDoc[]>([])

  useEffect(() => {
    if (!live.sales) return
    if (!key) return setDocs([])
    let alive = true
    call('account.sales', { accountIds: key.split(',') })
      .then((r) => alive && setDocs(r))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [key, version])

  return useMemo(() => {
    if (live.sales) return docs
    const ids = new Set(key ? key.split(',') : [])
    return invoices
      .filter((i) => i.customerAccountId && ids.has(i.customerAccountId))
      .map((i) => ({ id: i.id, number: i.number, issuedAt: i.issuedAt, customerAccountId: i.customerAccountId!, total: i.total, status: i.status, paidBy: i.payments.filter((p) => p.method !== 'credit').map((p) => p.method) }))
  }, [docs, invoices, key])
}

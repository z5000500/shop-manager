import {
  ChartColumn,
  IdCard,
  LayoutDashboard,
  Lock,
  NotebookPen,
  Package,
  ReceiptText,
  ScanBarcode,
  ScrollText,
  Settings,
  Truck,
  UsersRound,
  Wallet,
  Warehouse,
  type LucideIcon
} from 'lucide-react'
import type { MessageKey } from '@/lib/i18n'

export interface NavItem {
  to: string
  label: MessageKey
  icon: LucideIcon
  kbd?: string
}
export interface NavGroup {
  label?: MessageKey
  items: NavItem[]
}

export const NAV: NavGroup[] = [
  { items: [{ to: '/', label: 'nav.dashboard', icon: LayoutDashboard }] },
  {
    label: 'nav.group.sell',
    items: [
      { to: '/pos', label: 'nav.pos', icon: ScanBarcode },
      { to: '/invoices', label: 'nav.invoices', icon: ReceiptText }
    ]
  },
  {
    label: 'nav.group.stock',
    items: [
      { to: '/products', label: 'nav.products', icon: Package },
      { to: '/inventory', label: 'nav.inventory', icon: Warehouse },
      { to: '/purchases', label: 'nav.purchases', icon: Truck }
    ]
  },
  {
    label: 'nav.group.money',
    items: [
      { to: '/accounts', label: 'nav.accounts', icon: NotebookPen },
      { to: '/vouchers', label: 'nav.vouchers', icon: ScrollText },
      { to: '/expenses', label: 'nav.expenses', icon: Wallet },
      { to: '/closing', label: 'nav.closing', icon: Lock }
    ]
  },
  {
    label: 'nav.group.people',
    items: [
      { to: '/contacts', label: 'nav.contacts', icon: UsersRound },
      { to: '/employees', label: 'nav.employees', icon: IdCard }
    ]
  },
  {
    label: 'nav.group.more',
    items: [
      { to: '/reports', label: 'nav.reports', icon: ChartColumn },
      { to: '/settings', label: 'nav.settings', icon: Settings }
    ]
  }
]

const EXTRA_TITLES: Record<string, MessageKey> = { '/notifications': 'nav.notifications' }

export const titleFor = (path: string): MessageKey => {
  if (EXTRA_TITLES[path]) return EXTRA_TITLES[path]
  for (const g of NAV) for (const it of g.items) if (it.to === path) return it.label
  return 'app.name'
}

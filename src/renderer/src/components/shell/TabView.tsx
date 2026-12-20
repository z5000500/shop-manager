import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { createMemoryRouter, Navigate, Outlet, RouterProvider, useLocation, useNavigate, type RouteObject } from 'react-router'
import { cn } from '@/lib/cn'
import { useRole } from '@/store/session'
import { useTabs, type Tab } from '@/store/tabs'
import { PAGE_CAP, homeOf, roleCan } from '../../../../shared/permissions'
import { PosPage } from '@/features/pos/PosPage'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { ComingSoon } from '@/features/soon/ComingSoon'
import { ReceiptPreviewPage } from '@/features/receipt/ReceiptPreviewPage'
import { NotificationsPage } from '@/features/notifications/NotificationsPage'
import { ProductsPage } from '@/features/products/ProductsPage'
import { InvoicesPage } from '@/features/invoices/InvoicesPage'
import { AccountsPage } from '@/features/accounts/AccountsPage'
import { PurchasesPage } from '@/features/purchases/PurchasesPage'
import { InventoryPage } from '@/features/inventory/InventoryPage'
import { ExpensesPage } from '@/features/expenses/ExpensesPage'
import { ClosingPage } from '@/features/closing/ClosingPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { ContactsPage } from '@/features/contacts/ContactsPage'
import { EmployeesPage } from '@/features/employees/EmployeesPage'
import { ReportsPage } from '@/features/reports/ReportsPage'
import { VouchersPage } from '@/features/vouchers/VouchersPage'

/**
 * One tab: its own router (so every page keeps its place and its state while
 * another tab is in front) inside a box that is simply hidden when the tab is
 * not the one in front. Pages learn which tab they are in, and whether it is
 * in front, from `useTab`.
 */

const TabContext = createContext<{ id: string; active: boolean }>({ id: '', active: true })
export const useTab = () => useContext(TabContext)

/** the page's place is mirrored into the tabs store, and the store can move the page (side bar, a notice) */
function TabRoot() {
  const { id } = useTab()
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const role = useRole()
  const wanted = useTabs((s) => s.tabs.find((t) => t.id === id)?.path)
  const setPath = useTabs((s) => s.setPath)
  const here = pathname + search
  useEffect(() => setPath(id, here), [id, here, setPath])
  // only when the store moves this tab; a page moving by itself is mirrored above, never bounced back
  useEffect(() => {
    if (wanted && wanted !== here) navigate(wanted)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted])
  // a page this role may not open (an old link, a typed address): back to the role's own first page
  const needs = PAGE_CAP[pathname]
  if (needs && !roleCan(role, needs)) return <Navigate to={homeOf(role)} replace />
  return <Outlet />
}

const routes: RouteObject[] = [
  {
    path: '/',
    element: <TabRoot />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'pos', element: <PosPage /> },
      { path: 'dev/receipt', element: <ReceiptPreviewPage /> },
      { path: 'notifications', element: <NotificationsPage /> },
      { path: 'products', element: <ProductsPage /> },
      { path: 'invoices', element: <InvoicesPage /> },
      { path: 'accounts', element: <AccountsPage /> },
      { path: 'vouchers', element: <VouchersPage /> },
      { path: 'purchases', element: <PurchasesPage /> },
      { path: 'inventory', element: <InventoryPage /> },
      { path: 'expenses', element: <ExpensesPage /> },
      { path: 'closing', element: <ClosingPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'contacts', element: <ContactsPage /> },
      { path: 'employees', element: <EmployeesPage /> },
      { path: 'reports', element: <ReportsPage /> },
      { path: '*', element: <ComingSoon /> }
    ]
  }
]

export function TabView({ tab, active }: { tab: Tab; active: boolean }) {
  // a memory router: the window's address stays out of it, so every tab can be somewhere else
  const [router] = useState(() => createMemoryRouter(routes, { initialEntries: [tab.path] }))
  useEffect(() => () => router.dispose(), [router])
  const value = useMemo(() => ({ id: tab.id, active }), [tab.id, active])
  return (
    <TabContext.Provider value={value}>
      <div className={cn('h-full', !active && 'hidden')}>
        <RouterProvider router={router} />
      </div>
    </TabContext.Provider>
  )
}

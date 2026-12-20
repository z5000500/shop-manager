import { createHashRouter, RouterProvider } from 'react-router'
import { AppShell } from '@/components/shell/AppShell'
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

// Hash routing works the same from the dev server and from file:// in Electron.
const router = createHashRouter([
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'pos', element: <PosPage /> },
      { path: 'dev/receipt', element: <ReceiptPreviewPage /> },
      { path: 'notifications', element: <NotificationsPage /> },
      { path: 'products', element: <ProductsPage /> },
      { path: 'invoices', element: <InvoicesPage /> },
      { path: 'accounts', element: <AccountsPage /> },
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
])

export default function App() {
  return <RouterProvider router={router} />
}

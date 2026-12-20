/**
 * Which sections already read and save through the shop's database (desktop
 * app only). A section is switched on by store/connect.ts once its data has
 * loaded; until then its screens keep working on the demo data in memory.
 */
export const live = {
  /** «الحسابات والديون» and «العملاء والموردون» (phase 4.3) */
  accounts: false,
  /** Point of sale, invoices, shifts and the daily closing (phase 4.4) */
  sales: false,
  /** Purchases and Inventory (phase 4.5) */
  purchases: false,
  /** Expenses (phase 4.6) */
  expenses: false,
  /** Employees and salaries (phase 4.7) */
  payroll: false
}

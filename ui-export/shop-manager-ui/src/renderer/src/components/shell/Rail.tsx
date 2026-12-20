import { NavLink } from 'react-router'
import { PanelRightClose, PanelRightOpen } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'
import { useSettings } from '@/store/settings'
import { users, currentShift } from '@/data/demo'
import { useShop } from '@/store/shop'
import { Mark } from './Mark'
import { NAV } from './nav'

export function Rail() {
  const organization = useShop((s) => s.org)
  const { t, pick, dir, lang } = useI18n()
  const collapsed = useSettings((s) => s.railCollapsed)
  const toggle = useSettings((s) => s.toggleRail)
  const user = users.find((u) => u.id === currentShift.userId)!
  // the panel icon points toward the content in both directions
  const ToggleIcon = (dir === 'rtl') !== collapsed ? PanelRightClose : PanelRightOpen
  // the shop's own logo and name take the place of «مدير المحل» once saved in Settings (owner, 2026-11-13)
  const shopName = pick(organization.name).trim()
  const otherName = (lang === 'ar' ? organization.name.en : organization.name.ar).trim()
  const name = shopName || t('app.name')
  const subtitle = shopName ? (otherName !== shopName ? otherName : '') : dir === 'rtl' ? 'Shop Manager' : 'مدير المحل'

  return (
    <aside
      className={cn(
        'relative z-10 flex h-full select-none flex-col bg-shell text-rail-fg transition-[width] duration-200',
        collapsed ? 'w-[76px]' : 'w-[240px]'
      )}
    >
      <div className={cn('flex items-center gap-3 pb-5 pt-6 short:pb-3 short:pt-4', collapsed ? 'justify-center px-0' : 'px-5')} title={collapsed ? name : undefined}>
        {organization.logo ? (
          <img src={organization.logo} alt="" className="size-9 shrink-0 rounded-lg bg-white object-contain p-0.5" />
        ) : (
          <Mark className="size-8 shrink-0 text-rail-fg" />
        )}
        {!collapsed && (
          <div className="min-w-0" title={name}>
            <div className={cn('line-clamp-2 break-words font-semibold leading-tight tracking-[-0.01em]', name.length > 18 ? 'text-[15px]' : 'text-[18px]')}>{name}</div>
            {subtitle && <div className="truncate text-2xs text-rail-muted">{subtitle}</div>}
          </div>
        )}
      </div>

      <nav className="rail-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-4 short:pb-3" aria-label={t('app.name')}>
        {NAV.map((group, gi) => (
          <div key={gi} className={cn(gi > 0 && 'mt-5 short:mt-2')}>
            {group.label && !collapsed && <div className="mb-1.5 px-3 text-xs text-rail-muted short:mb-1">{t(group.label)}</div>}
            {group.label && collapsed && <div className="mx-auto my-3 h-px w-8 bg-white/15 short:my-2" />}
            <ul className="grid gap-1 short:gap-0.5">
              {group.items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.to === '/'}
                    title={collapsed ? t(item.label) : undefined}
                    className={({ isActive }) =>
                      cn(
                        'flex h-10 short:h-9 items-center gap-3 rounded-lg text-[15px] short:text-[14px] transition-colors duration-150',
                        collapsed ? 'justify-center' : 'px-3',
                        isActive ? 'bg-rail-active font-semibold text-rail-active-fg' : 'text-rail-link hover:bg-shell-2 hover:text-white'
                      )
                    }
                  >
                    <item.icon className="size-[18px] shrink-0" strokeWidth={1.75} />
                    {!collapsed && <span className="truncate">{t(item.label)}</span>}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className={cn('flex items-center gap-3 border-t border-white/12 py-4 short:py-2.5', collapsed ? 'flex-col px-2' : 'px-4')}>
        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/12 text-sm font-semibold short:size-9">{user.name.slice(0, 1)}</div>
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{user.name}</div>
            <div className="truncate text-xs text-rail-muted">{t(`role.${user.role}`)}</div>
          </div>
        )}
        <button
          type="button"
          onClick={toggle}
          className="inline-flex size-8 items-center justify-center rounded-md text-rail-muted hover:bg-shell-2 hover:text-white"
          aria-label={t(collapsed ? 'nav.expand' : 'nav.collapse')}
          title={t(collapsed ? 'nav.expand' : 'nav.collapse')}
        >
          <ToggleIcon className="size-[18px]" strokeWidth={1.75} />
        </button>
      </div>
    </aside>
  )
}

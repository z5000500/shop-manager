import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { Kbd } from './Kbd'

type Variant = 'primary' | 'cash' | 'secondary' | 'ghost' | 'danger' | 'rail'
type Size = 'sm' | 'md' | 'lg' | 'xl'

const variants: Record<Variant, string> = {
  primary: 'bg-rail text-on-rail hover:bg-rail-2 active:bg-rail-3 disabled:bg-rail/45',
  cash: 'bg-cash-fill text-white hover:bg-cash-2 disabled:bg-cash-fill/45',
  secondary: 'bg-field text-ink border border-rule hover:bg-paper-2 hover:border-rule-strong active:bg-paper-2 disabled:text-ink-3',
  ghost: 'text-ink-2 hover:bg-paper-2 hover:text-ink active:bg-rule-soft disabled:text-ink-3',
  danger: 'bg-field text-owe border border-owe-line hover:bg-owe-soft disabled:opacity-50',
  rail: 'text-rail-fg hover:bg-shell-2 active:bg-shell-3'
}

const sizes: Record<Size, string> = {
  sm: 'h-9 px-3.5 text-[13px] gap-1.5 rounded-lg',
  md: 'h-10 px-4 text-sm gap-2 rounded-lg',
  lg: 'h-12 px-5 text-[15px] gap-2 rounded-lg',
  xl: 'h-16 px-6 text-lg gap-3 rounded-xl'
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  icon?: ReactNode
  kbd?: string
  block?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, kbd, block, className, children, type = 'button', ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        'inline-flex select-none items-center justify-center whitespace-nowrap font-medium transition-colors duration-150 disabled:pointer-events-none',
        variants[variant],
        sizes[size],
        block && 'w-full',
        className
      )}
      {...rest}
    >
      {icon}
      {children}
      {kbd && <Kbd tone={variant === 'primary' || variant === 'cash' ? 'dark' : 'light'}>{kbd}</Kbd>}
    </button>
  )
})

export const IconButton = forwardRef<HTMLButtonElement, ButtonProps & { label: string }>(function IconButton(
  { label, size = 'md', className, children, variant = 'ghost', ...rest },
  ref
) {
  const box = { sm: 'size-8', md: 'size-10', lg: 'size-12', xl: 'size-16' }[size]
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      className={cn('inline-flex shrink-0 select-none items-center justify-center rounded-lg transition-colors duration-150', variants[variant], box, className)}
      {...rest}
    >
      {children}
    </button>
  )
})

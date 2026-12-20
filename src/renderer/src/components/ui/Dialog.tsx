import type { ReactNode } from 'react'
import { Dialog as D } from 'radix-ui'
import { X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useI18n } from '@/lib/i18n'

interface DialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  width?: string
  /** keep focus on a specific element when opening */
  onOpenAutoFocus?: (e: Event) => void
  className?: string
}

export function Dialog({ open, onOpenChange, title, description, children, footer, width = 'max-w-lg', onOpenAutoFocus, className }: DialogProps) {
  const { t, dir } = useI18n()
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-overlay data-[state=open]:animate-fade-in" />
        <D.Content
          dir={dir}
          onOpenAutoFocus={onOpenAutoFocus}
          className={cn(
            'fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100vh-48px)] w-[calc(100vw-48px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl bg-sheet shadow-pop outline-none data-[state=open]:animate-pop-in',
            width,
            className
          )}
        >
          <div className="flex items-start gap-4 px-7 pb-2 pt-6">
            <div className="min-w-0 flex-1">
              <D.Title className="text-lg font-semibold text-ink">{title}</D.Title>
              {description ? <D.Description className="mt-1.5 text-sm leading-relaxed text-ink-2">{description}</D.Description> : <D.Description className="sr-only">{typeof title === 'string' ? title : ''}</D.Description>}
            </div>
            <D.Close className="-me-2 -mt-1 inline-flex size-9 items-center justify-center rounded-lg text-ink-3 hover:bg-paper-2 hover:text-ink" aria-label={t('common.close')}>
              <X className="size-5" />
            </D.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-7 py-5">{children}</div>
          {footer && <div className="flex items-center justify-end gap-3 border-t border-rule-soft px-7 py-5">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}

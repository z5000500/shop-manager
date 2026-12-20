import { create } from 'zustand'
import { CircleAlert, CircleCheck, Info } from 'lucide-react'
import { cn } from '@/lib/cn'

type ToastTone = 'ok' | 'warn' | 'info'
interface ToastItem {
  id: number
  text: string
  tone: ToastTone
}

const useToasts = create<{ items: ToastItem[]; push: (text: string, tone?: ToastTone) => void; drop: (id: number) => void }>((set) => ({
  items: [],
  push: (text, tone = 'ok') => {
    const id = Date.now() + Math.random()
    set((s) => ({ items: [...s.items.slice(-2), { id, text, tone }] }))
    setTimeout(() => set((s) => ({ items: s.items.filter((x) => x.id !== id) })), tone === 'warn' ? 4200 : 2400)
  },
  drop: (id) => set((s) => ({ items: s.items.filter((x) => x.id !== id) }))
}))

export const toast = (text: string, tone?: ToastTone) => useToasts.getState().push(text, tone)

export function Toaster() {
  const items = useToasts((s) => s.items)
  return (
    <div className="pointer-events-none fixed bottom-6 start-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-3 rtl:translate-x-1/2" role="status" aria-live="polite">
      {items.map((it) => (
        <div
          key={it.id}
          className={cn(
            'pointer-events-auto flex items-center gap-2.5 rounded-xl border px-5 py-3 text-sm font-medium shadow-pop animate-slide-up',
            it.tone === 'ok' && 'border-cash-line bg-sheet text-ink',
            it.tone === 'warn' && 'border-warn-line bg-warn-soft text-warn',
            it.tone === 'info' && 'border-rule bg-sheet text-ink'
          )}
        >
          {it.tone === 'ok' && <CircleCheck className="size-4 text-cash" />}
          {it.tone === 'warn' && <CircleAlert className="size-4" />}
          {it.tone === 'info' && <Info className="size-4 text-mada" />}
          {it.text}
        </div>
      ))}
    </div>
  )
}

import { Delete } from 'lucide-react'
import { cn } from '@/lib/cn'

/** On-screen keypad for touch monitors. Keys type into the controlled value. */
export function NumberPad({ value, onChange, decimals = 3, className }: { value: string; onChange: (v: string) => void; decimals?: number; className?: string }) {
  const press = (k: string) => {
    if (k === 'del') return onChange(value.slice(0, -1))
    if (k === 'clr') return onChange('')
    if (k === '.') {
      if (decimals === 0 || value.includes('.')) return
      return onChange((value || '0') + '.')
    }
    const [, frac] = value.split('.')
    if (frac !== undefined && frac.length >= decimals) return
    onChange(value === '0' ? k : value + k)
  }
  const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', 'del']
  return (
    <div dir="ltr" className={cn('grid grid-cols-3 gap-2', className)}>
      {keys.map((k) => (
        <button
          key={k}
          type="button"
          onClick={() => press(k)}
          className="num flex h-14 select-none items-center justify-center rounded-lg border border-rule bg-field text-xl font-medium text-ink transition-colors hover:bg-paper active:bg-paper-2"
          aria-label={k === 'del' ? 'Backspace' : k}
        >
          {k === 'del' ? <Delete className="size-5" /> : k}
        </button>
      ))}
    </div>
  )
}

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { parseFixed, westernDigits } from '@/lib/money'

/**
 * A figure in the cart that turns into an input on click (or Enter).
 * Commits on Enter / blur, Escape cancels. Value is an integer with `decimals`.
 */
export function EditableAmount({
  value,
  decimals,
  display,
  onCommit,
  label,
  className
}: {
  value: number
  decimals: number
  display: ReactNode
  onCommit: (v: number) => void
  label: string
  className?: string
}) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editing) {
      ref.current?.focus()
      ref.current?.select()
    }
  }, [editing])

  const commit = () => {
    const v = parseFixed(text, decimals)
    setEditing(false)
    if (v !== null && v > 0 && v !== value) onCommit(v)
  }

  if (editing)
    return (
      <input
        ref={ref}
        dir="ltr"
        inputMode="decimal"
        aria-label={label}
        value={text}
        onChange={(e) => setText(westernDigits(e.target.value).replace(/[^\d.]/g, ''))}
        onBlur={commit}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape') setEditing(false)
        }}
        className="num h-9 w-full rounded-md border border-mada bg-field px-2 text-end text-[15px] font-medium outline-none ring-2 ring-mada-line"
      />
    )

  return (
    <button
      type="button"
      title={label}
      onClick={(e) => {
        e.stopPropagation()
        setText((value / 10 ** decimals).toFixed(decimals))
        setEditing(true)
      }}
      className={cn('num -mx-2 rounded-md px-2 py-1 text-end transition-colors hover:bg-field hover:ring-1 hover:ring-rule', className)}
    >
      {display}
    </button>
  )
}

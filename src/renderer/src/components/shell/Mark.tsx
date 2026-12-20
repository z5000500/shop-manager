import { useMemo } from 'react'

/** The app mark: a small engraved rosette, the same lathe figure as the money plates. */
export function Mark({ className }: { className?: string }) {
  const d = useMemo(() => {
    const R = 7
    const r = 3
    const k = 5.4
    let p = ''
    for (let t = 0; t <= Math.PI * 2 * r + 0.001; t += 0.03) {
      const x = 16 + 1.45 * ((R - r) * Math.cos(t) + k * Math.cos(((R - r) / r) * t))
      const y = 16 + 1.45 * ((R - r) * Math.sin(t) - k * Math.sin(((R - r) / r) * t))
      p += `${p ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`
    }
    return p + 'Z'
  }, [])
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="8" fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.5" />
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  )
}

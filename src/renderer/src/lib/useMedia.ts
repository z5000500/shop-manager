import { useSyncExternalStore } from 'react'

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const m = window.matchMedia(query)
      m.addEventListener('change', onChange)
      return () => m.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches
  )
}

/** laptops at 125–150 % scaling leave ~700 px of height: tighten the money column */
export const useShortScreen = () => useMedia('(max-height: 820px)')

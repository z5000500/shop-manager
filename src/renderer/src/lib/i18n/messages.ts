import { useCallback } from 'react'
import { useSettings } from '@/store/settings'
import type { Lang } from '@/data/types'

/**
 * Feature dictionaries keep each page's Arabic and English side by side:
 *   const M = defineMessages({ title: ['المنتجات', 'Products'] })
 *   const m = useMessages(M); m('title')
 * Shared shell strings stay in ar.ts / en.ts and are read with t().
 */
export type Pair = readonly [ar: string, en: string]
export const defineMessages = <T extends Record<string, Pair>>(m: T): T => m

export function fill(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`))
}

export const tr = <T extends Record<string, Pair>>(m: T, lang: Lang, key: keyof T & string, vars?: Record<string, string | number>) =>
  fill(m[key][lang === 'ar' ? 0 : 1], vars)

export type MFn<T> = (key: keyof T & string, vars?: Record<string, string | number>) => string

export function useMessages<T extends Record<string, Pair>>(m: T): MFn<T> {
  const lang = useSettings((s) => s.lang)
  return useCallback((key: keyof T & string, vars?: Record<string, string | number>) => tr(m, lang, key, vars), [lang, m])
}

const rules: Record<Lang, Intl.PluralRules> = { ar: new Intl.PluralRules('ar'), en: new Intl.PluralRules('en') }
const AR_ORDER = ['zero', 'one', 'two', 'few', 'many', 'other'] as const

/**
 * Arabic counts need six forms (لا منتجات، منتج واحد، منتجان، 3 منتجات، 11 منتجًا، 100 منتج).
 * forms.ar = [zero, one, two, few, many, other]; forms.en = [one, other]. {n} is replaced.
 */
export function countOf(lang: Lang, n: number, forms: { ar: readonly [string, string, string, string, string, string]; en: readonly [string, string] }): string {
  const cat = rules[lang].select(n)
  const s = lang === 'ar' ? forms.ar[AR_ORDER.indexOf(cat as (typeof AR_ORDER)[number])] ?? forms.ar[5] : cat === 'one' ? forms.en[0] : forms.en[1]
  return s.replace('{n}', String(n))
}

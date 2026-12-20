import { useCallback } from 'react'
import { useSettings } from '@/store/settings'
import type { Bilingual, Lang } from '@/data/types'
import { ar, type MessageKey } from './ar'
import { en } from './en'

const dictionaries: Record<Lang, Record<MessageKey, string>> = { ar, en }

export type TFn = (key: MessageKey, vars?: Record<string, string | number>) => string

export function translate(lang: Lang, key: MessageKey, vars?: Record<string, string | number>): string {
  const template = dictionaries[lang][key] ?? key
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? `{${name}}`))
}

const pluralRules: Record<Lang, Intl.PluralRules> = { ar: new Intl.PluralRules('ar'), en: new Intl.PluralRules('en') }
export type PluralBase = 'items' | 'days' | 'invoices' | 'accounts'

/** Arabic has six plural forms (صنف واحد، صنفان، 3 أصناف، 11 صنفًا …) */
export function plural(lang: Lang, base: PluralBase, n: number): string {
  const cat = pluralRules[lang].select(n)
  return translate(lang, `plural.${base}.${cat}` as MessageKey, { n })
}

export function useI18n() {
  const lang = useSettings((s) => s.lang)
  const t: TFn = useCallback((key, vars) => translate(lang, key, vars), [lang])
  const tn = useCallback((base: PluralBase, n: number) => plural(lang, base, n), [lang])
  /** picks the right half of a bilingual name */
  const pick = useCallback((b: Bilingual) => b[lang] || b.ar, [lang])
  return { t, tn, lang, dir: lang === 'ar' ? ('rtl' as const) : ('ltr' as const), pick }
}

export type { MessageKey }

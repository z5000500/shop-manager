import { westernDigits } from './money'

const DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g

/**
 * Search normalisation (as in Tijarty): ignores harakat and tatweel and
 * treats hamza/alef/yaa/taa-marbuta variants as the same letter.
 */
export function normalizeArabic(input: string): string {
  return westernDigits(input)
    .toLowerCase()
    .replace(DIACRITICS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
}

/** true when every word of the query appears in one of the haystacks */
export function matches(query: string, ...haystacks: (string | undefined)[]): boolean {
  const q = normalizeArabic(query)
  if (!q) return true
  const hay = normalizeArabic(haystacks.filter(Boolean).join(' '))
  return q.split(' ').every((word) => hay.includes(word))
}

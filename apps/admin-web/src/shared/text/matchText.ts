/**
 * Search matching that forgives how a name was typed. Staff type Arabic names
 * with or without harakat, with any of the alef forms, and with ى/ي and ة/ه
 * used interchangeably; Latin names in any case and with or without accents.
 * Both sides are folded the same way (features/search/normalize.ts is the one
 * folding), so "احمد" finds "أحمد" and "fatma" finds "Fâtma". A query that
 * looks like a phone number is compared by its digits.
 */
import { digitsOf, isNumeric, normalize } from '@/features/search/normalize'

/** Folds a string for comparison: no marks, one alef, ي for ى, ه for ة, lower case, Western digits. */
export function foldForSearch(text: string): string {
  return normalize(text)
}

/**
 * True when every word of the query appears somewhere in one of the texts, in
 * any order: "ali ahmed" finds "Ahmed Ali", and an e-mail or a role counts as
 * well as the name. A numeric query also matches a phone by its digits, ignoring
 * spaces, + and dashes. An empty query matches everything.
 */
export function matchesQuery(query: string, ...texts: Array<string | null | undefined>): boolean {
  const words = foldForSearch(query).split(' ').filter(Boolean)
  if (words.length === 0) return true
  const present = texts.filter((t): t is string => !!t)
  if (isNumeric(query)) {
    const d = digitsOf(query)
    if (d && present.some((t) => digitsOf(t).includes(d))) return true
  }
  const haystack = foldForSearch(present.join(' '))
  return words.every((w) => haystack.includes(w))
}

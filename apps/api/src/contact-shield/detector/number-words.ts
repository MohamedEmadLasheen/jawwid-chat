import { foldArabic } from './normalize';

/**
 * Step (b): number words -> one digit each. Arabic (MSA and Egyptian, with the ة/ه
 * and hamza variants), English, and English written in Arabic letters.
 * Matched on the normalized text (lower case, Arabic folded), whole words only.
 */
const RAW: Record<string, string[]> = {
  '0': ['صفر', 'زيرو', 'zero', 'oh', 'o'],
  '1': ['واحد', 'واحده', 'وحده', 'one', 'وان'],
  '2': ['اتنين', 'اثنين', 'اثنان', 'اتنان', 'اثنتين', 'two', 'تو'],
  '3': ['تلاته', 'ثلاثه', 'تلات', 'ثلاث', 'three', 'ثري', 'تري'],
  '4': ['اربعه', 'اربع', 'four', 'فور'],
  '5': ['خمسه', 'خمس', 'five', 'فايف'],
  '6': ['سته', 'ست', 'six', 'سكس'],
  '7': ['سبعه', 'سبع', 'seven', 'سفن'],
  '8': ['تمانيه', 'ثمانيه', 'تماني', 'ثماني', 'تمن', 'eight', 'ايت'],
  '9': ['تسعه', 'تسع', 'nine', 'ناين'],
};

const WORD_TO_DIGIT = new Map<string, string>();
for (const [digit, words] of Object.entries(RAW)) {
  for (const w of words) WORD_TO_DIGIT.set(foldArabic(w.toLowerCase()), digit);
}

/**
 * The digit a (normalized) word stands for, or null. A leading و ("and") is allowed
 * on a word that is not itself a number word, so "وتلاتة" counts and "والتلات"
 * (Tuesday: "and the Tuesday") does not.
 */
export function numberWordDigit(word: string): string | null {
  const direct = WORD_TO_DIGIT.get(word);
  if (direct !== undefined) return direct;
  if (word.length > 2 && word[0] === 'و') return WORD_TO_DIGIT.get(word.slice(1)) ?? null;
  return null;
}

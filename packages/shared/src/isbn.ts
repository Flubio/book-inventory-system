/** ISBN handling. The canonical form everywhere in this project is the 13-digit EAN. */

export function isbn13CheckDigit(first12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 ? 3 : 1);
  return String((10 - (sum % 10)) % 10);
}

export function isValidIsbn10(value: string): boolean {
  if (!/^\d{9}[\dX]$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (value[i] === 'X' ? 10 : Number(value[i])) * (10 - i);
  return sum % 11 === 0;
}

export function isValidIsbn13(value: string): boolean {
  return /^97[89]\d{10}$/.test(value) && isbn13CheckDigit(value.slice(0, 12)) === value[12];
}

/**
 * Turns whatever a scanner or a human produced into an ISBN-13, or null.
 * Accepts hyphens, spaces, an "ISBN" prefix, ISBN-10, and EAN-13 followed by a 2 or 5 digit price add-on.
 */
export function normalizeIsbn(input: string): string | null {
  let value = input
    .toUpperCase()
    .replace(/^\s*ISBN(-1[03])?:?/, '')
    .replace(/[\s-]/g, '');
  if (/^97[89]\d{10}(\d{2}|\d{5})$/.test(value)) value = value.slice(0, 13);
  if (isValidIsbn13(value)) return value;
  if (!isValidIsbn10(value)) return null;
  const stem = `978${value.slice(0, 9)}`;
  return stem + isbn13CheckDigit(stem);
}

/** Splits scanned or pasted text (one code per line, or separated by commas, semicolons or tabs). */
export function parseIsbnList(text: string): { code: string; isbn: string | null }[] {
  return text
    .split(/[\n\r,;\t]+/)
    .map((code) => code.trim())
    .filter(Boolean)
    .map((code) => ({ code, isbn: normalizeIsbn(code) }));
}

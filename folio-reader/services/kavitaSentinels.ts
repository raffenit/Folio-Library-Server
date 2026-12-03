// Kavita placeholder numbers: -100000 marks loose files / an unnumbered
// chapter, 100000 marks the Specials volume. Neither is a real number.
export const KAVITA_LOOSE_LEAF = -100000;
export const KAVITA_SPECIAL_VOLUME = 100000;

/** True for Kavita's ±100000 placeholders (number or numeric string). */
export function isKavitaSentinel(value: unknown): boolean {
  if (value == null) return false;
  const text = String(value).trim();
  if (!/^-?\d+(\.\d+)?$/.test(text)) return false;
  return Math.abs(Number(text)) >= KAVITA_SPECIAL_VOLUME;
}

/** A displayable positive number, or null for blanks, zero, negatives and sentinels. */
export function realNumber(value: unknown): number | null {
  if (value == null || String(value).trim() === '' || isKavitaSentinel(value)) return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

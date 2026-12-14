// S44: every quantity is an integer in the smallest unit (pieces, g, ml).
// The UI shows and accepts kg / L with up to 3 decimals. Browser-safe: no node:* import.

export type Unit = 'piece' | 'g' | 'ml';

const PIECE_RE = /^[0-9]+$/;
const THOUSANDTHS_RE = /^([0-9]+)(?:\.([0-9]{1,3}))?$/;

export function parseQuantity(text: string, unit: Unit): { ok: true; value: number } | { ok: false } {
  const t = text.trim();
  if (unit === 'piece') {
    if (!PIECE_RE.test(t)) return { ok: false };
    const value = Number(t);
    return Number.isSafeInteger(value) ? { ok: true, value } : { ok: false };
  }
  const m = THOUSANDTHS_RE.exec(t);
  if (m === null) return { ok: false };
  const whole = m[1] as string;
  const frac = (m[2] ?? '').padEnd(3, '0');
  const value = Number(whole + frac);
  return Number.isSafeInteger(value) ? { ok: true, value } : { ok: false };
}

export function formatQuantity(n: number, unit: Unit): string {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('formatQuantity: quantity must be a non-negative integer');
  if (unit === 'piece') return String(n);
  const whole = Math.trunc(n / 1000);
  const frac = String(n % 1000).padStart(3, '0').replace(/0+$/, '');
  const label = unit === 'g' ? 'kg' : 'L';
  return `${frac === '' ? whole : `${whole}.${frac}`} ${label}`;
}

/**
 * ⚠️ 02b v1.0.64 DN-B91 (07 QA4: a 0.7 kg line showed "700×"): THE quantity text of an order line on every ticket and
 * screen — a piece line "{units}×"; a weighed line its weight ("0.7 kg", "1.25 kg", "0.5 L"; the screens pass their own
 * words for kg / L); a weight not set yet → null (the caller's "weigh first"). Pure.
 */
export function lineQtyText(
  line: { sale_unit: Unit | null | undefined; quantity: number | null | undefined; units: number },
  words: { kg: string; l: string } = { kg: 'kg', l: 'L' },
): string | null {
  // ⚠️ 05 v1.0.94 D7G-1: a read with no sale unit (an older hub, a piece-only contract) is a piece line
  if (line.sale_unit == null || line.sale_unit === 'piece') return `${line.units}×`;
  if (line.quantity == null) return null;
  const text = formatQuantity(line.quantity, line.sale_unit);
  return text.replace(/ (kg|L)$/, (_m, u: string) => ` ${u === 'kg' ? words.kg : words.l}`);
}

/**
 * ⚠️ 05 v1.0.94 D7G-1 (07 final kit: "Fried Fish 1.25 kg" read "1×" on the desk bill): THE one-line text of an order line
 * with its quantity, for every place that writes the two as one string (dialogs, the Money trail, a return, a slip) —
 * a piece line "2 × Naan"; a weighed line "1.25 kg Fried Fish"; a weight not set yet: the name alone. The quantity is
 * `lineQtyText`'s, so a cell that shows the quantity apart reads the same. Pure.
 */
export function lineItemText(
  name: string,
  line: { sale_unit: Unit | null | undefined; quantity: number | null | undefined; units: number },
  words: { kg: string; l: string } = { kg: 'kg', l: 'L' },
): string {
  const q = lineQtyText(line, words);
  if (q === null) return name;
  return line.sale_unit == null || line.sale_unit === 'piece' ? `${line.units} × ${name}` : `${q} ${name}`;
}

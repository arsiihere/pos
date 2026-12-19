// 10 A23 (HA5-21): the key card's code. Shared by the key card (print, last-4 confirm) and the restore CLI (A24), which
// reads the code a person types and must reject a typo before any decrypt. Pure; no I/O.
//
// API
//   keyCodeGroups(key)  → string[14]: the 32-byte `backup_encryption_key` as 13 data groups of 4 Crockford base-32
//                         symbols (256 bits → 52 symbols, the last one padded with 4 zero bits), then 1 check group.
//   formatKeyCode(key)  → the groups joined with '-' (the QR payload; what a person may type back).
//   keyCodeLast4(key)   → the check group: the last 4 characters of the card (A23's last-4 confirm).
//   parseKeyCode(text)  → { ok: true, key: Buffer } | { ok: false, reason: 'length' | 'character' | 'check' }.
//                         Case-insensitive; spaces and '-' ignored; I / L read as 1 and O as 0 (Crockford). 'length':
//                         not 56 symbols; 'character': a symbol outside the alphabet (U, *, …); 'check': the check
//                         group does not match (a typo). Never throws.
//   normalizeKeyCode(text) → the text as upper-case symbols only (the same reading parseKeyCode uses), or null when
//                         a character is outside the alphabet.
//
// Check group: the 52 data symbols read as one base-32 number, modulo the prime P = 1 048 573 (2^20 − 3), written as
// 4 symbols. A one-symbol change at position k changes that number by d · 32^k with 0 < |d| < 32, and a swap of two
// different neighbours by 31 · d · 32^k; P is prime and divides neither, so every single-symbol typo and every swap of
// two neighbouring symbols changes the check. A typo inside the check group itself changes the value read there.

export const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const KEY_BYTES = 32;
const DATA_SYMBOLS = 52;
const CHECK_SYMBOLS = 4;
const GROUP = 4;
const CHECK_PRIME = 1_048_573;

export type ParsedKeyCode = { ok: true; key: Buffer } | { ok: false; reason: 'length' | 'character' | 'check' };

function dataSymbols(key: Uint8Array): number[] {
  if (key.length !== KEY_BYTES) throw new RangeError(`a key card key is ${KEY_BYTES} bytes`);
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const byte of key) {
    acc = ((acc << 8) | byte) & 0xfff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out.push((acc >> bits) & 31);
    }
  }
  if (bits > 0) out.push((acc << (5 - bits)) & 31);
  return out;
}

function checkValue(symbols: readonly number[]): number {
  let c = 0;
  for (const v of symbols) c = (c * 32 + v) % CHECK_PRIME;
  return c;
}

function checkSymbols(symbols: readonly number[]): number[] {
  const c = checkValue(symbols);
  return [15, 10, 5, 0].map((shift) => (c >> shift) & 31);
}

export function keyCodeGroups(key: Uint8Array): string[] {
  const data = dataSymbols(key);
  const text = [...data, ...checkSymbols(data)].map((v) => CROCKFORD_ALPHABET[v]!).join('');
  const groups: string[] = [];
  for (let i = 0; i < text.length; i += GROUP) groups.push(text.slice(i, i + GROUP));
  return groups;
}

export function formatKeyCode(key: Uint8Array): string {
  return keyCodeGroups(key).join('-');
}

export function keyCodeLast4(key: Uint8Array): string {
  return keyCodeGroups(key).at(-1)!;
}

export function normalizeKeyCode(text: string): string | null {
  const out = text
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
  for (const c of out) if (!CROCKFORD_ALPHABET.includes(c)) return null;
  return out;
}

export function parseKeyCode(text: string): ParsedKeyCode {
  const symbolsText = normalizeKeyCode(text);
  const raw = text.toUpperCase().replace(/[\s-]/g, '');
  if (raw.length !== DATA_SYMBOLS + CHECK_SYMBOLS) return { ok: false, reason: 'length' };
  if (symbolsText === null) return { ok: false, reason: 'character' };
  const values = [...symbolsText].map((c) => CROCKFORD_ALPHABET.indexOf(c));
  const data = values.slice(0, DATA_SYMBOLS);
  const check = values.slice(DATA_SYMBOLS).reduce((c, v) => c * 32 + v, 0);
  if (check !== checkValue(data)) return { ok: false, reason: 'check' };
  const key = Buffer.alloc(KEY_BYTES);
  let acc = 0;
  let bits = 0;
  let i = 0;
  for (const v of data) {
    acc = ((acc << 5) | v) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      if (i < KEY_BYTES) key[i++] = (acc >> bits) & 0xff;
    }
  }
  return { ok: true, key };
}

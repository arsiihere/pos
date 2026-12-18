// 10 T23 (A23, HA5-21): the key card's code — the 32-byte `backup_encryption_key` as Crockford base-32 groups plus one
// check group. The check group lets the restore CLI reject a typo before any decrypt: every single-character typo and
// every swap of two neighbouring characters is caught.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CROCKFORD_ALPHABET, formatKeyCode, keyCodeGroups, keyCodeLast4, parseKeyCode } from '../../src/backup/key-code';

const KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 37 + 11) & 0xff));

describe('[10 T23, A23] key code', () => {
  it('13 data groups of 4 + 1 check group; the card text joins them with "-"', () => {
    const groups = keyCodeGroups(KEY);
    expect(groups).toHaveLength(14);
    for (const g of groups) expect(g).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(formatKeyCode(KEY)).toBe(groups.join('-'));
    expect(keyCodeLast4(KEY)).toBe(groups[13]);
  });

  it('round trip, for fixed and random keys; input may be lower case, spaced, with I / L / O for 1 / 1 / 0', () => {
    for (const key of [KEY, Buffer.alloc(32, 0), Buffer.alloc(32, 0xff), ...Array.from({ length: 50 }, () => randomBytes(32))]) {
      const text = formatKeyCode(key);
      expect(parseKeyCode(text)).toEqual({ ok: true, key });
      const messy = ` ${text.toLowerCase().replace(/-/g, ' ').replace(/1/g, 'l').replace(/0/g, 'o')} `;
      expect(parseKeyCode(messy)).toEqual({ ok: true, key });
    }
  });

  it('every single-character typo (each position, each other symbol) is rejected as `check`', () => {
    for (const key of [KEY, randomBytes(32), randomBytes(32)]) {
      const chars = keyCodeGroups(key).join('').split('');
      let tried = 0;
      for (let i = 0; i < chars.length; i += 1) {
        for (const c of CROCKFORD_ALPHABET) {
          if (c === chars[i]) continue;
          const typo = [...chars];
          typo[i] = c;
          expect(parseKeyCode(typo.join('')), `position ${i} → ${c}`).toEqual({ ok: false, reason: 'check' });
          tried += 1;
        }
      }
      expect(tried).toBe(56 * 31);
    }
  });

  it('every swap of two different neighbouring characters is rejected as `check`', () => {
    const chars = keyCodeGroups(KEY).join('').split('');
    for (let i = 0; i + 1 < chars.length; i += 1) {
      if (chars[i] === chars[i + 1]) continue;
      const swapped = [...chars];
      [swapped[i], swapped[i + 1]] = [swapped[i + 1]!, swapped[i]!];
      expect(parseKeyCode(swapped.join('')), `swap ${i}`).toEqual({ ok: false, reason: 'check' });
    }
  });

  it('a missing or extra character → `length`; a symbol outside the alphabet (U, *, …) → `character`', () => {
    const text = keyCodeGroups(KEY).join('');
    expect(parseKeyCode(text.slice(1))).toEqual({ ok: false, reason: 'length' });
    expect(parseKeyCode(`${text}0`)).toEqual({ ok: false, reason: 'length' });
    expect(parseKeyCode('')).toEqual({ ok: false, reason: 'length' });
    expect(parseKeyCode(`U${text.slice(1)}`)).toEqual({ ok: false, reason: 'character' });
    expect(parseKeyCode(`${text.slice(0, 10)}*${text.slice(11)}`)).toEqual({ ok: false, reason: 'character' });
  });

  it('only a 32-byte key is encoded', () => {
    expect(() => keyCodeGroups(Buffer.alloc(16))).toThrow(RangeError);
  });
});

// 10 T23 (A23): the key card document — branch name, date, the key as Crockford base-32 groups plus the check group,
// and a QR — a pure renderer into 03c's receipt `Doc`.
import { renderText } from '@pos/domain';
import { describe, expect, it } from 'vitest';
import { formatKeyCode, keyCodeGroups, keyCodeLast4 } from '../../src/backup/key-code';
import { buildKeyCardDoc } from '../../src/backup/key-card';

const KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 53 + 7) & 0xff));

describe('[10 T23, A23] key card document', () => {
  for (const cols of [32, 48] as const) {
    it(`${cols} columns: branch, date, every group in order ending with the check group, the QR of the code, a cut`, () => {
      const doc = buildKeyCardDoc({ branch_name: 'Lake City', date: '2026-12-18', key: KEY, cols });
      expect(doc.width_cols).toBe(cols);
      const text = renderText(doc, cols);
      expect(text).toContain('Lake City');
      expect(text).toContain('2026-12-18');
      const keyLines = text.split('\n').filter((l) => /^([0-9A-Z]{4} ?)+$/.test(l.trim()));
      expect(keyLines.join(' ').trim().split(/\s+/)).toEqual(keyCodeGroups(KEY));
      // the card's last printed characters are the check group (the last-4 confirm)
      expect(keyLines.at(-1)!.trim().endsWith(keyCodeLast4(KEY))).toBe(true);
      for (const l of text.split('\n')) expect(l.length).toBeLessThanOrEqual(cols);
      expect(doc.blocks).toContainEqual({ qr: formatKeyCode(KEY) });
      expect(doc.blocks.at(-1)).toEqual({ cut: true });
    });
  }
});

import { describe, expect, it } from 'vitest';
import { centerPad, kvBlocks, layoutDoc, qrModuleCount, renderDocText } from './index';

// ⚠️ 03c v1.0.17 SL-3, SL-9: the shared line layout and the golden text render.

describe('[03c v1.0.17 SL-3] layoutDoc', () => {
  it('[SL-3] w / h independent, size = both, w wins over size; wraps at cols / w', () => {
    const rows = layoutDoc({ blocks: [{ text: 'AB', w: 2, h: 1 }, { text: 'CD', size: 2 }, { text: 'EF', size: 2, w: 1 }, { text: 'x'.repeat(30), w: 2, h: 2 }] }, 48);
    expect(rows.map((r) => (r.kind === 'text' ? [r.text, r.w, r.h] : r.kind))).toEqual([
      ['AB', 2, 1],
      ['CD', 2, 2],
      ['EF', 1, 2],
      ['x'.repeat(24), 2, 2],
      ['x'.repeat(6), 2, 2],
    ]);
  });

  it('[SL-3] 58 mm: a 2×-wide text that would wrap drops to w = 1, same height; 80 mm wraps', () => {
    const block = { text: 'CHICKEN KARAHI FULL', w: 2, h: 2 } as const;
    const r58 = layoutDoc({ blocks: [block] }, 32);
    expect(r58).toEqual([{ kind: 'text', text: 'CHICKEN KARAHI FULL', w: 1, h: 2, bold: false, inverse: false, align: 'left', start: 0 }]);
    expect(layoutDoc({ blocks: [{ ...block, text: 'A'.repeat(30) }] }, 48)).toHaveLength(2);
  });

  it('[SL-3] inverse pads every line to the full width (centred as str.center), so the bar is full width', () => {
    const [bar] = layoutDoc({ blocks: [{ text: 'CHECK BILL', inverse: true, align: 'center', bold: true }] }, 32);
    expect(bar).toMatchObject({ kind: 'text', text: centerPad('CHECK BILL', 32), inverse: true, start: 0 });
    expect(centerPad('ab', 5)).toBe('  ab ');
    expect(centerPad('abc', 6)).toBe(' abc  ');
    expect(centerPad('TAKEAWAY - PAY AT COUNTER', 48).indexOf('T')).toBe(11);
    const [left] = layoutDoc({ blocks: [{ text: 'X', inverse: true }] }, 32);
    expect(left).toMatchObject({ text: 'X'.padEnd(32) });
  });

  it('[SL-3] the logo block; rule is plain, not bold; fill prints its last4', () => {
    expect(layoutDoc({ blocks: [{ logo: true }, { rule: true }, { fill: 'buyer_id', ref: 'i', last4: 'CNIC: ****1234' }] }, 32)).toEqual([
      { kind: 'logo' },
      { kind: 'text', text: '-'.repeat(32), w: 1, h: 1, bold: false, inverse: false, align: 'left', start: 0 },
      { kind: 'text', text: 'CNIC: ****1234', w: 1, h: 1, bold: false, inverse: false, align: 'left', start: 0 },
    ]);
  });

  it('[SL-4] kvBlocks: one line when it fits, else the left wrapped beside the right; 2× wide counts half the columns', () => {
    expect(kvBlocks('Items', '5,710', 20)).toEqual([{ text: 'Items          5,710' }]);
    expect(kvBlocks('TOTAL', 'Rs 6,624', 32, { bold: true, w: 2, h: 2 })).toEqual([{ text: 'TOTAL   Rs 6,624', bold: true, w: 2, h: 2 }]);
    expect(kvBlocks('incl. sales tax 16% (cash)', '380.69', 32)).toEqual([{ text: 'incl. sales tax 16%' }, { text: `(cash)${' '.repeat(20)}380.69` }]);
  });
});

describe('[03c v1.0.17 SL-9] renderDocText', () => {
  it('[SL-9] box, gutter, full-width letters for 2× wide, ▓ for inverted blanks, cut', () => {
    const text = renderDocText({ blocks: [{ text: 'AB C', w: 2, h: 2, bold: true }, { text: 'ok', inverse: true, align: 'center' }, { cut: true }] }, 32);
    expect(text.split('\n')).toEqual([
      `     +${'-'.repeat(32)}+`,
      ` B22.|ＡＢ  Ｃ${' '.repeat(24)}|`,
      ` ...I|${'▓'.repeat(15)}ok${'▓'.repeat(15)}|`,
      `     +${'-'.repeat(32)}+`,
      '     ✂ cut (GS V 66 0)',
      '',
    ]);
  });

  it('[SL-9] a QR prints ⌈modules / 2⌉ Q rows (model 2, ECC M); block digits for 3× and up', () => {
    expect(qrModuleCount('POSB:9KD24M7A')).toBe(21);
    expect(qrModuleCount('https://example.com/printer-test')).toBe(29);
    expect(qrModuleCount('https://e.pra.punjab.gov.pk/v/1A2B3C4D5E6F0419')).toBe(33);
    const lines = renderDocText({ blocks: [{ qr: 'POSB:9KD24M7A' }, { text: '1', w: 5, h: 5 }] }, 32).split('\n');
    expect(lines.filter((l) => l.startsWith(' Q   |'))).toHaveLength(11);
    expect(lines.filter((l) => l.startsWith(' .55.|'))).toHaveLength(5);
  });
});

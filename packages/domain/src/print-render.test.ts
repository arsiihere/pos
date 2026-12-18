import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mapText, printablePart, renderText, toPc437, wrapText, type Doc } from './index';

// 03c v1.0.11 §3.6, §4.2 (⚠️ 05 row P-4; 05 §10 #86 P-4 half): renderText lives in @pos/domain/src/print-render.ts,
// browser-safe (no node:*), the same text as before the move (the hub's render tests run against this import too).

const centre2 = (text: string, cols: number): string => ' '.repeat(Math.floor((cols - 2 * text.length) / 2)) + text;

describe('[03c §3.6, 05 row P-4] renderText from @pos/domain', () => {
  it('[05 row P-4] align, size, rule, feed; cut / drawer print nothing; doc.width_cols wins; a newline breaks the line', () => {
    const doc: Doc = {
      blocks: [{ text: 'BILL', size: 2, align: 'center' }, { text: 'Total 1,200', align: 'right' }, { rule: true }, { feed: 1 }, { text: 'x' }, { cut: true }, { drawer: true }],
    };
    expect(renderText(doc, 32).split('\n')).toEqual([centre2('BILL', 32), ' '.repeat(21) + 'Total 1,200', '-'.repeat(32), '', 'x']);
    expect(renderText({ ...doc, width_cols: 48 }, 32).split('\n')[2]).toBe('-'.repeat(48));
    expect(renderText({ blocks: [{ text: 'a\nb' }] }, 32)).toBe('a\nb');
  });

  it('[05 row P-4] the printer mapping and wrapping: dashes, ×, curly quotes, PC437, else ?; long words break', () => {
    expect(renderText({ blocks: [{ text: '2 × Naan — “hot” ‘now’ · Ç 漢' }] }, 48)).toBe('2 x Naan - "hot" \'now\'   Ç ?');
    expect(renderText({ blocks: [{ text: 'x'.repeat(40) }] }, 32).split('\n')).toEqual(['x'.repeat(32), 'x'.repeat(8)]);
    expect(renderText({ blocks: [{ text: 'aaa bbb ccc', size: 2 }] }, 32).split('\n')).toEqual(['aaa bbb ccc']);
    expect(mapText('–−')).toBe('--');
    expect(wrapText('aaa bbb ccc', 7)).toEqual(['aaa bbb', 'ccc']);
    expect(toPc437('é').bytes).toEqual(Uint8Array.of(0x82));
    expect(toPc437('漢').lossy).toBe(true);
  });

  // ⚠️ 03c v1.0.29 PQ17-5 (QA17 NIT 30): a name's " - " never ends a line ("1 x CHICKEN KARAHI -" / "HALF")
  it('[03c v1.0.29 PQ17-5] NIT 30: the wrap keeps " - " with the words around it; too long for a line, it still breaks', () => {
    expect(wrapText('1 x CHICKEN KARAHI - HALF', 24)).toEqual(['1 x CHICKEN', 'KARAHI - HALF']);
    expect(wrapText('1 x CHICKEN KARAHI - HALF', 25)).toEqual(['1 x CHICKEN KARAHI - HALF']);
    expect(wrapText('aaaa - bbbb', 6)).toEqual(['aaaa -', 'bbbb']);
    expect(wrapText('- Extra raita', 8)).toEqual(['- Extra', 'raita']);
  });

  it('[05 #86, row P-3] a QR block previews as "[QR] <payload>" (mapped and wrapped like text); no other output', () => {
    const url = 'https://pra.test/?PRAInvNo=123';
    const doc: Doc = { blocks: [{ text: 'PRA invoice no. 123' }, { qr: url }, { qr: 'AB', size: 8 }] };
    expect(renderText(doc, 48).split('\n')).toEqual(['PRA invoice no. 123', `[QR] ${url}`, '[QR] AB']);
    expect(renderText({ blocks: [{ qr: 'x'.repeat(40) }] }, 32).split('\n')).toEqual(['[QR] ' + 'x'.repeat(27), 'x'.repeat(13)]);
  });

  it('[05 row P-5] renderText prints the fill block last4 (pure: no filler is ever asked)', () => {
    const doc: Doc = { blocks: [{ text: 'Buyer ID:' }, { fill: 'buyer_id', ref: 'INV1', last4: '****1234' }, { text: 'x' }] };
    expect(renderText(doc, 32).split('\n')).toEqual(['Buyer ID:', '****1234', 'x']);
    expect(renderText(doc, 32)).not.toContain('INV1');
  });

  it('[05 §10 #86, row P-4] browser-safe: print-render.ts imports no node:* module and no Buffer', () => {
    const src = readFileSync(new URL('./print-render.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/from\s+['"]node:/);
    expect(src).not.toMatch(/\bBuffer\b/);
    expect(readFileSync(new URL('./index.ts', import.meta.url), 'utf8')).toContain("export * from './print-render.js';");
  });
});

// ⚠️ 03c v1.0.24 PQ2-1 (QA2 D2-39): a text the printer's code page cannot print keeps its printable part, never "?".
describe('[03c v1.0.24 PQ2-1] printablePart', () => {
  it('[03c v1.0.24 PQ2-1] "kam namak 🌶️ نمک کم" → "kam namak", lost; spaces tidied; never "?"', () => {
    expect(printablePart('kam namak 🌶️ نمک کم')).toEqual({ text: 'kam namak', lost: true });
    expect(printablePart('extra  🌶️  spicy')).toEqual({ text: 'extra spicy', lost: true });
    expect(mapText(printablePart('kam namak 🌶️ نمک کم').text)).not.toContain('?');
  });

  it('[03c v1.0.24 PQ2-1] nothing printable → "", lost; a printable text is returned unchanged, not lost (the §3.6 mapping still applies at print)', () => {
    expect(printablePart('نمک کم')).toEqual({ text: '', lost: true });
    expect(printablePart('🌶️')).toEqual({ text: '', lost: true });
    expect(printablePart('well done — 2×crisp, −salt')).toEqual({ text: 'well done — 2×crisp, −salt', lost: false });
    expect(printablePart('café')).toEqual({ text: 'café', lost: false });
    expect(printablePart('')).toEqual({ text: '', lost: false });
  });
});

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { slipSvg, type Doc } from '@pos/domain';
import { measureUrdu, qrModules, rasterBands, renderPicture } from '../../src/print/picture.js';

// ⚠️ 03c v1.0.42 IM-T3: every picture golden renders 576 wide at its own height with the bundled fonts only; an Urdu
// line draws (the Nastaliq font is loaded); the bands are GS v 0, 72 bytes a row, ≤ 255 rows.
const dir = fileURLToPath(new URL('./golden/', import.meta.url));
const svgs = readdirSync(dir).filter((f) => f.endsWith('.80.svg'));

const black = (p: { bits: Uint8Array }, from = 0, to = p.bits.length): number => {
  let n = 0;
  for (let i = from; i < to; i++) for (let b = p.bits[i]!; b !== 0; b &= b - 1) n++;
  return n;
};

describe('[03c v1.0.42 IM-T3] picture render', () => {
  it('there are picture goldens', () => {
    expect(svgs.length).toBeGreaterThanOrEqual(5);
  });
  for (const f of svgs) {
    it(`[IM-T3] ${f} renders 576 wide at its height`, () => {
      const svg = readFileSync(dir + f, 'utf8');
      const h = Number(/height="(\d+)"/.exec(svg)![1]);
      const p = renderPicture(svg);
      expect(p.width).toBe(576);
      expect(p.height).toBe(h);
      expect(black(p)).toBeGreaterThan(5000);
      const bytes = rasterBands(p);
      expect(bytes.length).toBe(8 * Math.ceil(h / 255) + 72 * h);
    });
  }
  it('[IM-T3, IM-6] an Urdu line draws in Nastaliq, its digits as Urdu digits', () => {
    const doc: Doc = { width_cols: 48, picture: { brand: '', initials: null }, blocks: [{ text: 'آرڈر نمبر 57 کاؤنٹر سے وصول کریں', align: 'center' }] };
    const { svg } = slipSvg(doc, qrModules);
    expect(svg).toContain('font-family="Noto Nastaliq Urdu"');
    expect(svg).toContain('۵۷');
    const p = renderPicture(svg);
    expect(black(p)).toBeGreaterThan(1500);
  });

  it('[14 P-42] an Urdu line with figures and a Latin name keeps to the paper and goes on below, every part of it drawn', () => {
    const line = '16 دسمبر مال آیا: Rice، Red chilli powder، Cooking oil، چینی (رقم باقی ہے لکھنی)';
    const draw = (blocks: Doc['blocks']) => slipSvg({ width_cols: 48, picture: { brand: '', initials: null, latin_digits: true }, blocks }, qrModules, measureUrdu);
    const { svg, height } = draw([{ text: line }]);
    expect(height).toBeGreaterThan(draw([{ text: 'مال آیا' }]).height);
    for (const part of ['>16<', '>دسمبر<', '>Rice<', '>Red chilli', '>چینی<']) expect(svg).toContain(part);
    const xs = [...svg.matchAll(/<text x="([\d.-]+)"/g)].map((m) => Number(m[1]));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(20);
    expect(Math.max(...xs)).toBeLessThanOrEqual(548);
    const p = renderPicture(svg);
    // nothing in the paper's margins
    for (let y = 0; y < p.height; y += 1) expect([p.bits[y * 72], p.bits[y * 72 + 71]]).toEqual([0, 0]);
  });
});

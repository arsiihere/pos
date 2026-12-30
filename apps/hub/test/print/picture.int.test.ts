import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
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

  // QA N-2: measured on what the engine draws, not on the table of widths
  const { Resvg } = createRequire(import.meta.url)('@resvg/resvg-js') as { Resvg: new (svg: string, o: object) => { getBBox(): { x: number; y: number; width: number; height: number } | undefined } };
  const fonts = readdirSync(new URL('../../assets/fonts/', import.meta.url)).filter((f) => f.endsWith('.ttf')).sort().map((f) => fileURLToPath(new URL(`../../assets/fonts/${f}`, import.meta.url)));
  const ink = (text: string, more: Doc['blocks'] = []) => {
    const { svg } = slipSvg({ width_cols: 48, picture: { brand: '', initials: null }, blocks: [{ text }, ...more] }, qrModules, measureUrdu);
    return [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => {
      const box = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="576" height="300">${m[0]}</svg>`, { font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: 'Figtree' } }).getBBox()!;
      return { t: m[1]!, x: Number(/ x="([\d.-]+)"/.exec(m[0])![1]), y: Number(/ y="([\d.-]+)"/.exec(m[0])![1]), from: box.x, to: box.x + box.width };
    });
  };
  const row = (left: string, amount: string) => `${left}${' '.repeat(Math.max(2, 48 - left.length - amount.length))}${amount}`;

  it.each(['0.5 kg', '1.25 kg', '12.25 kg', '0.5 L'])('QA N-2: "%s" stands clear of the name, its second line and its options stand under the name', (qty) => {
    const all = ink(row(`${qty} Fish (per kg)`, '1,600'), [{ text: '   Extra spicy' }]);
    expect(all.map((d) => d.t)).toEqual([qty, 'Fish (per kg)', '1,600', 'Extra spicy']);
    const [q, name, amount, option] = all as [typeof all[0], typeof all[0], typeof all[0], typeof all[0]];
    expect(name.from - q.to).toBeGreaterThanOrEqual(8);
    expect(amount.from - name.to).toBeGreaterThanOrEqual(8);
    expect(option.x).toBe(name.x);
  });

  it('QA N-2: a count keeps its place, and a small word of a name is no unit', () => {
    expect(ink(row(' 2 Naan', '80')).map((d) => [d.t, d.x])).toEqual([['2×', 28], ['Naan', 80], ['80', 548]]);
    expect(ink(row(' 1 hot wings', '80')).map((d) => d.t)).toEqual(['1×', 'hot wings', '80']);
    const many = ink(row('250 Naan', '10,000'));
    expect(many[1]!.from - many[0]!.to).toBeGreaterThanOrEqual(8);
  });

  it.each(['Slow cooked mutton shank, bone marrow, whole spices', 'MUTTON WWWWW MMMMM WWWWW MMMMM', 'nnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnn', 'Chickenkarahihalfwithextracreamandbutter'])('QA N-2: a long name never reaches the price: %s', (name) => {
    for (const qty of [' 1', '12.25 kg']) {
      const all = ink(`${qty} ${name}  12,250`.length >= 48 ? `${qty} ${name}  12,250` : row(`${qty} ${name}`, '12,250'));
      const amount = all.find((d) => d.t === '12,250')!;
      const lines = all.filter((d) => d !== amount && d.x !== 28);
      expect(lines.length).toBeGreaterThan(0);
      for (const l of lines) expect(amount.from - l.to, l.t).toBeGreaterThanOrEqual(6);
    }
  });

  it('QA N-2: a weighed dish with an Urdu name: every part has its own room', () => {
    const all = ink(row('0.5 kg مچھلی', '1,600')).sort((a, b) => a.from - b.from);
    expect(all.length).toBeGreaterThanOrEqual(3);
    for (let k = 1; k < all.length; k += 1) if (all[k]!.y === all[k - 1]!.y) expect(all[k]!.from - all[k - 1]!.to, all[k]!.t).toBeGreaterThanOrEqual(0);
  });
});

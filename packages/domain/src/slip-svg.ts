// ⚠️ 03c v1.0.42 IM-1 – IM-7: a customer slip drawn as one picture 576 dots wide, from the same blocks text mode
// prints (so the picture can never say something the text slip does not). Pure: the hub renders the SVG with the
// bundled fonts (`apps/hub/assets/fonts`) and sends it as GS v 0 bands. The look is the 05 Billing canvas
// "SlipsRaster" (owner 2026-12-23): pure black and white, no grey.
import type { Doc, DocBlock } from './print.js';
import { printablePart } from './print-render.js';
import { SLIP_FONT_WIDTHS, type SlipFontKey } from './slip-metrics.js';

export const SLIP_PICTURE_WIDTH = 576;
const PAD = 28;
const INNER = SLIP_PICTURE_WIDTH - 2 * PAD;
const RIGHT = SLIP_PICTURE_WIDTH - PAD;

/** A QR code's modules, row by row (true = black), for its payload — the hub's encoder (error correction M). */
export type QrModules = (payload: string) => ReadonlyArray<ReadonlyArray<boolean>>;

const FONT: Record<SlipFontKey, { family: string; weight: number }> = {
  figtree400: { family: 'Figtree', weight: 400 },
  figtree500: { family: 'Figtree', weight: 500 },
  figtree700: { family: 'Figtree', weight: 700 },
  figtree800: { family: 'Figtree', weight: 800 },
  bricolage800: { family: 'Bricolage Grotesque', weight: 800 },
  mono500: { family: 'Geist Mono', weight: 500 },
  mono700: { family: 'Geist Mono', weight: 700 },
};

const URDU = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const URDU_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** IM-6: an Arabic-script text draws in Nastaliq; its Latin digits as Urdu digits (the font has no Latin digits). */
export function isUrduText(text: string): boolean {
  return URDU.test(text);
}

/** For the 58 mm paper, which takes no picture: words typed in Urdu are left out, and the paper says so (14 P-42). */
export function withoutUrdu(text: string): string {
  const p = printablePart(text);
  return p.lost && isUrduText(text) ? `${p.text} (Urdu)`.trim() : p.text;
}

export function urduDigits(text: string): string {
  return text.replace(/[0-9]/g, (d) => URDU_DIGITS[Number(d)]!);
}

/**
 * IM-7: the advance width of `text` in dots at `size` px; a character the table lacks measures as "n". QA N-2: the
 * Figtree files call their family "Figtree Light", so the hub's engine does not find "Figtree" and draws Bricolage
 * Grotesque in its place: of the two widths the larger counts, so that a text has room in either.
 */
export function measureSlipText(text: string, font: SlipFontKey, size: number, letterSpacing = 0): number {
  const table = SLIP_FONT_WIDTHS[font];
  const fallback = table['n'] ?? 550;
  let units = 0;
  const drawn = font.startsWith('figtree') ? SLIP_FONT_WIDTHS.bricolage800 : table;
  for (const ch of text) units += Math.max(table[ch] ?? fallback, drawn[ch] ?? 0);
  return (units * size) / 1000 + letterSpacing * [...text].length;
}

/** IM-7: words into lines of at most `max` dots; after `maxLines` the last line ends with "…". */
export function wrapSlipText(text: string, font: SlipFontKey, size: number, max: number, maxLines = 2): string[] {
  // QA N-2: one word wider than the line goes on below, it never runs into the price
  const words = text.trim().split(/\s+/).filter((w) => w !== '').flatMap((w) => {
    const parts = [''];
    for (const ch of w) {
      const next = parts.at(-1)! + ch;
      if (next.length > 1 && measureSlipText(next, font, size) > max) parts.push(ch);
      else parts[parts.length - 1] = next;
    }
    return parts;
  });
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const next = cur === '' ? word : `${cur} ${word}`;
    if (measureSlipText(next, font, size) <= max || cur === '') cur = next;
    else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur !== '') lines.push(cur);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = `${kept[maxLines - 1]!} ${lines.slice(maxLines).join(' ')}`;
  while (last.length > 1 && measureSlipText(`${last}…`, font, size) > max) last = last.slice(0, -1).trimEnd();
  kept[maxLines - 1] = `${last}…`;
  return kept;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type TextBlock = Extract<DocBlock, { text: string }>;
const isText = (b: DocBlock): b is TextBlock => 'text' in b;

/** the dots a dish's name starts after its count */
const NAME_DENT = 52;
const ITEM = /^(\d+(?:\.\d+)?(?:\s?(?:kg|g|ml|L|l))?)\s+(\S.*)$/;

/** The ink of one Urdu word: where it starts after x, and its width (the hub asks the same engine that draws it). */
export type MeasureUrdu = (word: string, size: number) => { dx: number; width: number };

interface UrduRun {
  text: string;
  /** drawn in Figtree: Nastaliq has no such letters */
  latin: boolean;
  /** a Latin word or a figure, not a lone sign */
  word: boolean;
  /** no space before it */
  glued: boolean;
}
const RUNS = /[A-Za-z0-9+-](?:[!-~]*[A-Za-z0-9%])?|[!-~]|[،۔؟]|[^!-~،۔؟]+/g;
const MIRROR: Record<string, string> = { '(': ')', ')': '(' };

function urduRuns(text: string, latinDigits: boolean): UrduRun[] {
  return text.trim().split(/\s+/).flatMap((word) =>
    (word.match(RUNS) ?? []).map((run, k): UrduRun => {
      if (/^[0-9]+$/.test(run) && !latinDigits) return { text: urduDigits(run), latin: false, word: false, glued: k > 0 };
      return { text: run, latin: /^[!-~]/.test(run), word: /[A-Za-z0-9]/.test(run), glued: k > 0 };
    }),
  );
}

/** QA P6-7: from a Latin word, the end of the words that are read from the left with it: the signs between them too, and the bracket that closes one opened there. */
function latinEnd(line: readonly UrduRun[], from: number): number {
  let end = from + 1;
  if (!line[from]!.word) return end;
  for (let k = end; k < line.length && line[k]!.latin; k += 1) if (line[k]!.word) end = k + 1;
  const open = line.slice(from, end).reduce((n, r) => n + (r.text === '(' ? 1 : r.text === ')' ? -1 : 0), 0);
  return open > 0 && line[end]?.text === ')' ? end + 1 : end;
}

class Canvas {
  readonly parts: string[] = [];
  y = 30;
  constructor(private readonly measure?: MeasureUrdu) {}

  text(x: number, baseline: number, text: string, font: SlipFontKey, size: number, o: { anchor?: 'start' | 'middle' | 'end'; fill?: string; spacing?: number } = {}): void {
    const f = FONT[font];
    const attrs = [
      `x="${x.toFixed(1)}"`,
      `y="${baseline.toFixed(1)}"`,
      `font-family="${f.family}"`,
      `font-weight="${f.weight}"`,
      `font-size="${size}"`,
      ...(o.anchor === undefined || o.anchor === 'start' ? [] : [`text-anchor="${o.anchor}"`]),
      ...(o.fill === undefined ? [] : [`fill="${o.fill}"`]),
      ...(o.spacing === undefined ? [] : [`letter-spacing="${o.spacing}"`]),
    ];
    this.parts.push(`<text ${attrs.join(' ')}>${esc(text)}</text>`);
  }

  urdu(text: string, size: number, align: 'left' | 'center' | 'right', fill = '#000', latinDigits = false): void {
    if (this.measure !== undefined) return this.urduWords(text, size, align, this.measure, latinDigits);
    const lineH = Math.round(size * 2.1);
    const x = align === 'left' ? RIGHT : align === 'right' ? PAD : SLIP_PICTURE_WIDTH / 2;
    const anchor = align === 'center' ? 'middle' : 'start';
    this.parts.push(
      `<text x="${x}" y="${(this.y + lineH * 0.62).toFixed(1)}" font-family="Noto Nastaliq Urdu" font-weight="700" font-size="${size}" direction="rtl" text-anchor="${anchor}" fill="${fill}">${esc(urduDigits(text))}</text>`,
    );
    this.y += lineH;
  }

  /**
   * ⚠️ 14 v0.3 P-42 (03c IM-6): word by word from the right, each where the one before it ends. resvg draws a whole
   * line wrongly: it starts it off the paper, and drops one that mixes Urdu with letters or figures.
   */
  private urduWords(text: string, size: number, align: 'left' | 'center' | 'right', measure: MeasureUrdu, latinDigits: boolean): void {
    const lineH = Math.round(size * 2.1);
    const latin = Math.round(size * 0.88);
    const gap = size * 0.28;
    const runs = urduRuns(text, latinDigits).map((r) => {
      const ink = r.latin ? { dx: 0, width: measureSlipText(r.text, 'figtree700', latin) } : measure(r.text, size);
      return { ...r, ...ink };
    });
    type Run = (typeof runs)[number];
    const widthOf = (line: readonly Run[]): number => line.reduce((sum, r, k) => sum + r.width + (k === 0 ? 0 : r.glued ? 2 : gap), 0);
    const lines: Run[][] = [];
    for (const r of runs) {
      const line = lines.at(-1);
      if (line === undefined || (!r.glued && widthOf([...line, r]) > INNER)) lines.push([r]);
      else line.push(r);
    }
    for (const line of lines) {
      const width = widthOf(line);
      let x = align === 'left' ? RIGHT : align === 'right' ? PAD + width : (SLIP_PICTURE_WIDTH + width) / 2;
      const y = this.y + lineH * 0.62;
      const step = (r: Run, k: number): number => (k === 0 ? 0 : r.glued ? 2 : gap);
      for (let k = 0; k < line.length; ) {
        // words of a Latin name read from the left among themselves
        const end = latinEnd(line, k);
        const group = line.slice(k, end);
        x -= step(line[k]!, k);
        const wide = widthOf(group.map((r, n) => (n === 0 ? { ...r, glued: false } : r)));
        if (group[0]!.latin) this.text(x, y, group.length === 1 ? (MIRROR[group[0]!.text] ?? group[0]!.text) : group.map((r, n) => (n === 0 || r.glued ? r.text : ` ${r.text}`)).join(''), 'figtree700', latin, { anchor: 'end' });
        else this.parts.push(`<text x="${(x - wide - group[0]!.dx).toFixed(1)}" y="${y.toFixed(1)}" font-family="Noto Nastaliq Urdu" font-weight="700" font-size="${size}">${esc(group[0]!.text)}</text>`);
        x -= wide;
        k = end;
      }
      this.y += lineH;
    }
  }

  rect(x: number, y: number, w: number, h: number, o: { r?: number; fill?: string; stroke?: number } = {}): void {
    const fill = o.fill ?? '#000';
    const stroke = o.stroke === undefined ? '' : ` stroke="#000" stroke-width="${o.stroke}"`;
    this.parts.push(`<rect x="${x}" y="${y.toFixed(1)}" width="${w}" height="${h}" rx="${o.r ?? 0}" fill="${fill}"${stroke}/>`);
  }
}

/** ⚠️ 03c v1.0.43 NP-1: one note as an SVG 576 wide, from the right, in as many lines as it needs; a cook reads it from a step away. */
export function noteSvg(text: string, cols: 32 | 48, measureUrdu: MeasureUrdu): string {
  const c = new Canvas(measureUrdu);
  c.y = 36; // the strokes above the first line, all of them on the paper
  // no font on the hub has the little pictures of a phone
  c.urdu(text.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]/gu, ' '), cols === 48 ? 38 : 54, 'left', '#000', true);
  c.y += 4;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SLIP_PICTURE_WIDTH}" height="${c.y}" viewBox="0 0 ${SLIP_PICTURE_WIDTH} ${c.y}">${c.parts.join('')}</svg>`;
}

/** Split a padded kv line ("Items            1,500") into its two sides; null when it is not one. */
function kvSides(text: string, cols: number): { left: string; right: string } | null {
  const t = text.replace(/\s+$/, '');
  if (t.length < cols - 1) return null;
  const m = /^(\s*\S.*?)\s{2,}(\S.*)$/.exec(t);
  return m === null ? null : { left: m[1]!.trim(), right: m[2]! };
}

/**
 * IM-5: the slip as an SVG 576 wide. `doc.picture` names the brand (as written) and the logo mark; the blocks are the
 * text slip's. A line is drawn by what it is: an inverse line is a black bar, a big two-sided line the black total
 * bar, an item line (it starts with a count) quantity / name / amount, an indented line the item's option, a big
 * centred line a pickup number, an Arabic-script line Nastaliq.
 */
export function slipSvg(doc: Doc, qr: QrModules, measureUrdu?: MeasureUrdu): { svg: string; height: number } {
  const cols = doc.width_cols ?? 48;
  const pic = doc.picture ?? { brand: '', initials: null };
  const c = new Canvas(measureUrdu);
  let brandDone = false;
  // QA N-2: the column of the last dish's name; its options stand under it
  let nameX = PAD + NAME_DENT;
  const blocks = doc.blocks;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if ('logo' in b) {
      if (pic.initials === null) continue;
      const cx = SLIP_PICTURE_WIDTH / 2;
      const cy = c.y + 48;
      c.parts.push(`<circle cx="${cx}" cy="${cy}" r="48" fill="#000"/><circle cx="${cx}" cy="${cy}" r="42" fill="none" stroke="#fff" stroke-width="3"/>`);
      c.text(cx, cy + 12, pic.initials, 'bricolage800', 34, { anchor: 'middle', fill: '#fff' });
      c.y += 112;
      continue;
    }
    if ('rule' in b) {
      c.parts.push(`<line x1="${PAD}" y1="${(c.y + 10).toFixed(1)}" x2="${RIGHT}" y2="${(c.y + 10).toFixed(1)}" stroke="#000" stroke-width="2" stroke-dasharray="4 4"/>`);
      c.y += 22;
      continue;
    }
    if ('feed' in b) {
      c.y += 14 * Math.max(1, b.feed);
      continue;
    }
    if ('qr' in b) {
      const m = qr(b.qr);
      const n = m.length;
      const size = 200;
      const cell = size / n;
      const x0 = (SLIP_PICTURE_WIDTH - size) / 2;
      const y0 = c.y + 6;
      const rects: string[] = [];
      m.forEach((row, ry) =>
        row.forEach((on, rx) => {
          if (on) rects.push(`<rect x="${(x0 + rx * cell).toFixed(2)}" y="${(y0 + ry * cell).toFixed(2)}" width="${(cell + 0.05).toFixed(2)}" height="${(cell + 0.05).toFixed(2)}"/>`);
        }),
      );
      c.parts.push(`<g fill="#000">${rects.join('')}</g>`);
      c.y += size + 16;
      continue;
    }
    if ('fill' in b) {
      c.text(PAD, c.y + 22, b.last4, 'figtree500', 20);
      c.y += 30;
      continue;
    }
    if (!isText(b)) continue; // (a note's picture stands on kitchen tickets only); cut, drawer: the encoder adds them
    const w = b.w ?? b.size ?? 1;
    const h = b.h ?? b.size ?? 1;
    const big = w >= 2 || h >= 2;
    const raw = b.text;
    if (raw.trim() === '') {
      c.y += 12;
      continue;
    }
    // the restaurant name (the first centred line that is the name), as written
    if (!brandDone && b.align === 'center' && pic.brand !== '' && raw.trim().toUpperCase() === pic.brand.trim().toUpperCase()) {
      brandDone = true;
      const size = measureSlipText(pic.brand, 'bricolage800', 46) > INNER ? 36 : 46;
      c.text(SLIP_PICTURE_WIDTH / 2, c.y + size * 0.9, pic.brand, 'bricolage800', size, { anchor: 'middle' });
      c.y += size + 14;
      continue;
    }
    if (isUrduText(raw)) {
      c.urdu(raw.trim(), h >= 2 ? 34 : 26, b.align ?? 'left', '#000', pic.latin_digits === true);
      continue;
    }
    const sides = kvSides(raw, Math.floor(cols / w));
    if (b.inverse === true) {
      if (sides !== null || big) {
        const hh = 78;
        c.rect(PAD, c.y, INNER, hh, { r: 14 });
        if (sides !== null) {
          c.text(PAD + 20, c.y + 48, sides.left.toUpperCase(), 'figtree800', 20, { fill: '#fff', spacing: 2 });
          const size = Math.min(44, Math.floor((44 * (INNER - 60 - measureSlipText(sides.left.toUpperCase(), 'figtree800', 20, 2))) / Math.max(1, measureSlipText(sides.right, 'bricolage800', 44))));
          c.text(RIGHT - 20, c.y + 39 + size * 0.36, sides.right, 'bricolage800', size, { anchor: 'end', fill: '#fff' });
        } else {
          const label = raw.trim();
          const size = Math.min(44, Math.floor((44 * (INNER - 40)) / Math.max(1, measureSlipText(label, 'bricolage800', 44))));
          c.text(SLIP_PICTURE_WIDTH / 2, c.y + 39 + size * 0.36, label, 'bricolage800', size, { anchor: 'middle', fill: '#fff' });
        }
        c.y += hh + 12;
      } else {
        const label = raw.trim();
        const size = measureSlipText(label, 'figtree800', 18, 2) > INNER - 24 ? 15 : 18;
        c.rect(PAD, c.y, INNER, 44, { r: 10 });
        c.text(SLIP_PICTURE_WIDTH / 2, c.y + 29, label, 'figtree800', size, { anchor: 'middle', fill: '#fff', spacing: 2 });
        c.y += 54;
      }
      continue;
    }
    if (sides !== null && big) {
      // the big total (the check bill's default method, the receipt's TOTAL): the black bar of the design
      const hh = 82;
      c.rect(PAD, c.y + 2, INNER, hh, { r: 16 });
      c.text(PAD + 22, c.y + 52, sides.left.toUpperCase(), 'figtree800', 20, { fill: '#fff', spacing: 3 });
      const amount = sides.right;
      const room = INNER - 64 - measureSlipText(sides.left.toUpperCase(), 'figtree800', 20, 3);
      const size = Math.min(46, Math.floor((46 * room) / Math.max(1, measureSlipText(amount, 'bricolage800', 46))));
      c.text(RIGHT - 22, c.y + 60, amount, 'bricolage800', size, { anchor: 'end', fill: '#fff' });
      c.y += hh + 16;
      continue;
    }
    if (sides !== null) {
      const item = ITEM.exec(sides.left);
      const amountFont: SlipFontKey = b.bold === true ? 'mono700' : 'mono500';
      if (item !== null) {
        const qtyText = /^\d+$/.test(item[1]!) ? `${item[1]!}×` : item[1]!;
        nameX = PAD + Math.max(NAME_DENT, Math.ceil(measureSlipText(qtyText, 'mono700', 21)) + 12);
        const amountW = measureSlipText(sides.right, amountFont, 21);
        const lines = wrapSlipText(item[2]!, b.bold === true ? 'figtree700' : 'figtree500', 22, RIGHT - nameX - amountW - 16);
        c.text(PAD, c.y + 24, qtyText, 'mono700', 21);
        lines.forEach((l, k) => c.text(nameX, c.y + 24 + k * 28, l, b.bold === true ? 'figtree700' : 'figtree500', 22));
        c.text(RIGHT, c.y + 24, sides.right, amountFont, 21, { anchor: 'end' });
        c.y += 12 + lines.length * 28;
      } else {
        const font: SlipFontKey = b.bold === true ? 'figtree700' : 'figtree500';
        const amountW = measureSlipText(sides.right, amountFont, 21);
        const lines = wrapSlipText(sides.left, font, 20, INNER - amountW - 16);
        lines.forEach((l, k) => c.text(PAD, c.y + 22 + k * 27, l, font, 20));
        c.text(RIGHT, c.y + 22, sides.right, amountFont, 21, { anchor: 'end' });
        c.y += 8 + lines.length * 27;
      }
      continue;
    }
    if (big) {
      // a pickup number, a big heading: centred big type
      const size = Math.min(130, 30 * h);
      const fit = measureSlipText(raw.trim(), 'bricolage800', size) > INNER ? Math.floor((size * INNER) / measureSlipText(raw.trim(), 'bricolage800', size)) : size;
      const x = b.align === 'center' ? SLIP_PICTURE_WIDTH / 2 : b.align === 'right' ? RIGHT : PAD;
      c.text(x, c.y + fit * 0.86, raw.trim(), 'bricolage800', fit, { anchor: b.align === 'center' ? 'middle' : b.align === 'right' ? 'end' : 'start' });
      c.y += fit + 14;
      continue;
    }
    if (/^\s{2,}\S/.test(raw)) {
      // an item's option, under its name
      const lines = wrapSlipText(raw.trim(), 'figtree400', 17, RIGHT - nameX);
      lines.forEach((l, k) => c.text(nameX, c.y + 16 + k * 22, l, 'figtree400', 17));
      c.y += 6 + lines.length * 22;
      continue;
    }
    const font: SlipFontKey = b.bold === true ? 'figtree700' : 'figtree500';
    const size = b.align === 'center' ? 19 : 20;
    const lines = wrapSlipText(raw.trim(), font, size, INNER, 6);
    const x = b.align === 'center' ? SLIP_PICTURE_WIDTH / 2 : b.align === 'right' ? RIGHT : PAD;
    const anchor = b.align === 'center' ? 'middle' : b.align === 'right' ? 'end' : 'start';
    lines.forEach((l, k) => c.text(x, c.y + 21 + k * 27, l, font, size, { anchor }));
    c.y += 7 + lines.length * 27;
  }
  const height = Math.ceil(c.y + 24);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SLIP_PICTURE_WIDTH}" height="${height}" viewBox="0 0 ${SLIP_PICTURE_WIDTH} ${height}"><rect width="${SLIP_PICTURE_WIDTH}" height="${height}" fill="#fff"/>${c.parts.join('')}</svg>`;
  return { svg, height };
}

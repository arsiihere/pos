import type { Doc, DocBlock, DocCharSize } from './print.js';
import { mapText, wrapText } from './print-render.js';

// ⚠️ 03c v1.0.17 SL-3, SL-9 (owner 2026-11-29 DESK-BUILD, R14): the one line layout of a Doc that the ESC/POS encoder
// (hub print/escpos.ts) and the golden text render share, so the paper and the golden files are the same lines.
// Pure, browser-safe, 0 statements. A text block wraps at `cols / w` (`w`, `h` 1 – 8; `size` = both); an inverse block
// is padded with spaces to the full width (centred as Python's `str.center`, the golden generator's rule); on 58 mm a
// 2×-wide text that would wrap drops to `w = 1` (same height).

export type DocAlign = 'left' | 'center' | 'right';

export type LaidRow =
  /** one printed line: `text` in printer characters (PC437 mapped); `start` = the column it starts at on paper */
  | { kind: 'text'; text: string; w: DocCharSize; h: DocCharSize; bold: boolean; inverse: boolean; align: DocAlign; start: number }
  | { kind: 'feed' }
  /** ⚠️ 03c v1.0.43 NP-1: only when the caller draws pictures */
  | { kind: 'picture'; text: string; instead: LaidRow[] }
  | { kind: 'qr'; payload: string; size: number | null }
  | { kind: 'logo' }
  | { kind: 'cut' }
  | { kind: 'drawer' };

type TextBlock = Extract<DocBlock, { text: string }>;

/** SL-3: the block's width and height; `w` / `h` win over `size` (`size: 1 | 2` = w = h = size). */
export function textSizeOf(block: TextBlock): { w: DocCharSize; h: DocCharSize } {
  const s = block.size ?? 1;
  return { w: block.w ?? s, h: block.h ?? s };
}

/** Python's `str.center` (CPython: the odd space goes left when the width is odd), as the golden generator pads. */
export function centerPad(text: string, width: number): string {
  const marg = width - text.length;
  if (marg <= 0) return text;
  const left = Math.floor(marg / 2) + (marg & width & 1);
  return ' '.repeat(left) + text + ' '.repeat(marg - left);
}

function wrapAt(text: string, n: number): string[] {
  return text.split(/\r?\n/).flatMap((p) => wrapText(mapText(p), n));
}

/** SL-3, SL-9: every block as the rows the printer prints. `doc.width_cols` wins over `width_cols`. */
export function layoutDoc(doc: Doc, width_cols: 32 | 48, o: { pictures?: boolean } = {}): LaidRow[] {
  const cols = doc.width_cols ?? width_cols;
  const rows: LaidRow[] = [];
  for (const raw of doc.blocks) {
    if ('picture' in raw) {
      const instead = layoutDoc({ width_cols: cols, blocks: [...raw.instead] }, cols);
      if (o.pictures === true) rows.push({ kind: 'picture', text: raw.picture, instead });
      else rows.push(...instead);
      continue;
    }
    const block: DocBlock = 'fill' in raw ? { text: raw.last4 } : raw;
    if ('text' in block) {
      const size = textSizeOf(block);
      let w = size.w;
      const { h } = size;
      let lines = wrapAt(block.text, Math.max(1, Math.floor(cols / w)));
      // SL-3: on 58 mm a 2×-wide text that would wrap drops to w = 1 (same height)
      if (cols === 32 && w === 2 && lines.length > 1) {
        w = 1;
        lines = wrapAt(block.text, cols);
      }
      const n = Math.max(1, Math.floor(cols / w));
      const align = block.align ?? 'left';
      const inverse = block.inverse ?? false;
      for (let line of lines) {
        if (inverse) line = align === 'center' ? centerPad(line, n) : align === 'right' ? line.padStart(n) : line.padEnd(n);
        const free = Math.max(0, n - line.length);
        const start = (align === 'center' ? Math.floor(free / 2) : align === 'right' ? free : 0) * w;
        rows.push({ kind: 'text', text: line, w, h, bold: block.bold ?? false, inverse, align, start });
      }
    } else if ('rule' in block) {
      rows.push({ kind: 'text', text: '-'.repeat(cols), w: 1, h: 1, bold: false, inverse: false, align: 'left', start: 0 });
    } else if ('feed' in block) {
      for (let i = 0; i < Math.floor(block.feed); i += 1) rows.push({ kind: 'feed' });
    } else if ('qr' in block) {
      rows.push({ kind: 'qr', payload: block.qr, size: block.size ?? null });
    } else if ('logo' in block) {
      rows.push({ kind: 'logo' });
    } else if ('cut' in block) {
      rows.push({ kind: 'cut' });
    } else {
      rows.push({ kind: 'drawer' });
    }
  }
  return rows;
}

// ------------------------------------------------------------------------------------------- the golden text render

// QR versions by capacity at error correction M (ISO/IEC 18004 table 7), versions 1 – 15 (03c: payload ≤ 400 chars).
const QR_CAPACITY_M = {
  numeric: [34, 63, 101, 149, 202, 255, 293, 365, 432, 513, 604, 691, 796, 871, 991],
  alphanumeric: [20, 38, 61, 90, 122, 154, 178, 221, 262, 311, 366, 419, 483, 528, 600],
  byte: [14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 251, 287, 331, 362, 412],
} as const;

function utf8Length(text: string): number {
  let n = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return n;
}

/** SL-9: the module count of the QR the printer draws for `payload` (model 2, ECC M, the smallest version that fits). */
export function qrModuleCount(payload: string): number {
  const mode = /^[0-9]*$/.test(payload) ? 'numeric' : /^[0-9A-Z $%*+\-./:]*$/.test(payload) ? 'alphanumeric' : 'byte';
  const length = mode === 'byte' ? utf8Length(payload) : payload.length;
  const version = QR_CAPACITY_M[mode].findIndex((cap) => cap >= length) + 1;
  if (version === 0) throw new RangeError('qr: payload too long');
  return 17 + 4 * version;
}

const BIG: Record<string, readonly string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '.##', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '.#.', '.#.', '.#.'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
  ' ': ['...', '...', '...', '...', '...'],
};

const halfBlock = (top: boolean, bottom: boolean): string => (top && bottom ? '█' : top ? '▀' : bottom ? '▄' : ' ');

/** Double width: the full-width letter (2 columns), `▓▓` for an inverted blank, two spaces for a blank. */
function fullWidth(c: string): string {
  const cp = c.codePointAt(0)!;
  if (cp >= 0x21 && cp <= 0x7e) return String.fromCodePoint(0xff01 + cp - 0x21);
  if (c === '▓') return '▓▓';
  if (c === ' ') return '  ';
  return `${c} `;
}

function bigDigitLines(text: string, w: number, h: number, start: number, cols: number): string[] {
  const glyphs = [...text].map((ch) => BIG[ch] ?? BIG[' ']!);
  const rowsPx = h * 2;
  const out: string[] = [];
  for (let yy = 0; yy < h; yy += 1) {
    let line = '';
    for (const gl of glyphs) {
      for (let xx = 0; xx < w; xx += 1) {
        const px = (py: number): boolean => {
          if (xx >= w - 1) return false; // the last column of a digit is the gap
          const sy = Math.min(4, Math.floor((py * 5) / rowsPx));
          const sx = Math.min(2, Math.floor((xx * 3) / (w - 1)));
          return gl[sy]![sx] === '#';
        };
        line += halfBlock(px(yy * 2), px(yy * 2 + 1));
      }
    }
    out.push((' '.repeat(start) + line).padEnd(cols).slice(0, cols));
  }
  return out;
}

const LOGO_TEXT = '[ printer logo · NV image 1 ]';

/**
 * ⚠️ 03c v1.0.17 SL-9: the golden text render of a Doc (`slips/golden/*.txt` without their title line): the box of
 * `cols` columns, a 4-character gutter (`B` bold, `WxH` size, `I` inverse; `Q` QR, `L` logo), full-width letters for
 * 2×-wide text, `▓` for an inverted blank, block digits for 3× – 8× text, the cut line. A QR prints as many `Q` rows as
 * the printer's QR is tall (half-block rows: ⌈modules / 2⌉) holding the payload, not the drawing: a golden test compares
 * QR rows by position and count and the payload separately. Pure, 0 statements.
 */
export function renderDocText(doc: Doc, width_cols: 32 | 48): string {
  const cols = doc.width_cols ?? width_cols;
  const out: string[] = [`     +${'-'.repeat(cols)}+`];
  for (const r of layoutDoc(doc, width_cols)) {
    if (r.kind === 'feed') out.push(`     |${' '.repeat(cols)}|`);
    else if (r.kind === 'logo') out.push(` L   |${centerPad(LOGO_TEXT, cols)}|`);
    else if (r.kind === 'qr') {
      const rows = Math.ceil(qrModuleCount(r.payload) / 2);
      const chunks: string[] = [];
      for (let i = 0; i < r.payload.length; i += cols) chunks.push(r.payload.slice(i, i + cols));
      for (let i = 0; i < rows; i += 1) out.push(` Q   |${centerPad(chunks[i] ?? '', cols)}|`);
    } else if (r.kind === 'cut') out.push(`     +${'-'.repeat(cols)}+`, '     ✂ cut (GS V 66 0)');
    else if (r.kind === 'text') {
      const { w, h } = r;
      const gutter = `${r.bold ? 'B' : '.'}${w === 1 && h === 1 ? '..' : `${w}${h}`}${r.inverse ? 'I' : '.'}`;
      if (w >= 3) {
        for (const line of bigDigitLines(r.text, w, h, r.start, cols)) out.push(` ${gutter}|${line}|`);
        continue;
      }
      const txt = r.inverse ? r.text.replace(/ /g, '▓') : r.text;
      const cells = w === 2 ? [...txt].map(fullWidth).join('') : txt;
      const width = r.start + txt.length * w;
      out.push(` ${gutter}|${' '.repeat(r.start)}${cells}${' '.repeat(Math.max(0, cols - width))}|`);
    }
  }
  return `${out.join('\n')}\n`;
}

/**
 * ⚠️ 03c v1.0.17 SL-4 – SL-8: `left` and `right` on one line of `cols / w` (right-aligned), else `left` wrapped to the
 * space beside `right` with `right` on its last line (the golden generator's `KV`). Mapped to printer characters first.
 */
export function kvBlocks(left: string, right: string, cols: number, o: { bold?: boolean; w?: DocCharSize; h?: DocCharSize } = {}): DocBlock[] {
  const w = o.w ?? 1;
  const h = o.h ?? 1;
  const n = Math.floor(cols / w);
  const l = mapText(left);
  const r = mapText(right);
  const attrs = { ...(o.bold === true ? { bold: true } : {}), ...(w !== 1 ? { w } : {}), ...(h !== 1 ? { h } : {}) };
  if (l.length + 1 + r.length <= n) return [{ text: l + ' '.repeat(n - l.length - r.length) + r, ...attrs }];
  const parts = wrapText(l, Math.max(1, n - r.length - 1));
  return parts.map((part, i) => ({ text: i === parts.length - 1 ? part + ' '.repeat(Math.max(1, n - part.length - r.length)) + r : part, ...attrs }));
}

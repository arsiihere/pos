import { layoutDoc, mapText, toPc437, wrapText, type Doc, type DocCharSize, type LaidRow } from '@pos/domain';
import { noteBytes, pictureBytes } from './picture.js';

// 03c §3.6: ESC/POS encoder (no library) and the PC437 character mapping. Pure, 0 statements. Only the commands the
// spec lists (Epson ESC/POS reference, checked 2026-11-11): ESC @, ESC a n, ESC E n, GS ! n, GS V 66 0,
// ESC p 0 25 250, DLE EOT 1 / DLE EOT 4. Code page: PC437, the printer default after ESC @ (P10).
// ⚠️ 03c v1.0.11 §3.6 (05 row P-4): the mapping and wrapping (toPc437, mapText, wrapText) live in
// @pos/domain/src/print-render.ts with renderText, so the preview and the paper share them; re-exported here.

export { mapText, toPc437, wrapText };

// ⚠️ 03c v1.0.13 §3.6 (05 row P-3; owner ruling R-26, 2026-11-19): the QR block. Payload 1–400 characters,
// counted in code points; stored as UTF-8 (pL pH = its bytes + 3). Module size `size` (3–8), else 6 on 80 mm paper
// and 4 on 58 mm (the printer's paper, i.e. its `width_cols` 48 / 32, not `doc.width_cols`). A Doc outside these
// bounds throws here, at send: the worker cancels the job `render_failed` (worker.ts start), the same path as any
// corrupt Doc. printDocument does not refuse it (03c §3.9 lists only PRINTER_NOT_FOUND; 05 §3.16 R8).
// ⚠️ 03c v1.0.17 SL-4 (05 v1.0.41 DB-14; README command map): the default module size is 4 on 80 mm and 3 on 58 mm
// (~15 mm square, phone-scannable); was 6 / 4 (R-26).
export const QR_MAX_CHARS = 400;
export const QR_DEFAULT_SIZE: Record<32 | 48, number> = { 32: 3, 48: 4 };

type Align = 'left' | 'center' | 'right';

const ESC = 0x1b;
const GS = 0x1d;
const FS = 0x1c;
const DLE = 0x10;
const EOT = 0x04;
const LF = 0x0a;

const ALIGN_N: Record<Align, number> = { left: 0, center: 1, right: 2 };

/** SL-3: GS ! n, n = (w − 1) × 16 + (h − 1), w and h 1 – 8. */
function charSize(w: DocCharSize, h: DocCharSize): Uint8Array {
  return Uint8Array.of(GS, 0x21, (w - 1) * 16 + (h - 1));
}

export const ESCPOS = {
  init: Uint8Array.of(ESC, 0x40),
  /** SL-1: FS . — cancel Chinese (Kanji) character mode. */
  cancelChinese: Uint8Array.of(FS, 0x2e),
  /** SL-1: ESC t 0 — code page PC437. */
  codePagePc437: Uint8Array.of(ESC, 0x74, 0),
  /** SL-1: ESC R 0 — international character set USA. */
  charsetUsa: Uint8Array.of(ESC, 0x52, 0),
  /** SL-1: ESC 3 28 — line spacing 28 dots (3.5 mm). */
  lineSpacing28: Uint8Array.of(ESC, 0x33, 28),
  charSize,
  /** SL-3: GS B n — white on black on / off. */
  inverse: (on: boolean): Uint8Array => Uint8Array.of(GS, 0x42, on ? 1 : 0),
  /** SL-3: FS p 1 0 — the printer-stored (NV) logo 1, normal size. */
  logo: Uint8Array.of(FS, 0x70, 1, 0),
  align: (a: Align): Uint8Array => Uint8Array.of(ESC, 0x61, ALIGN_N[a]),
  bold: (on: boolean): Uint8Array => Uint8Array.of(ESC, 0x45, on ? 1 : 0),
  /** GS ! n: 1 = normal, 2 = double width and height (0x11). */
  size: (s: 1 | 2): Uint8Array => charSize(s, s),
  /** GS V 66 0: feed to the cutter and cut. */
  cut: Uint8Array.of(GS, 0x56, 66, 0),
  /** ESC p 0 25 250: drawer kick on pin 2 (§3.9). */
  drawer: Uint8Array.of(ESC, 0x70, 0, 25, 250),
  /** DLE EOT 1: printer status (c15 reads the answer). */
  statusPrinter: Uint8Array.of(DLE, EOT, 1),
  /** DLE EOT 4: paper roll sensor status. */
  statusPaper: Uint8Array.of(DLE, EOT, 4),
} as const;

const GS_K = [GS, 0x28, 0x6b] as const; // GS ( k, cn 49 (QR code)

/** §3.6 (row P-3): GS ( k fn 165 model 2, fn 167 module size, fn 169 error correction M, fn 180 store (pL pH = k + 3), fn 181 print. */
export function qrBytes(payload: string, size: number): Uint8Array {
  const chars = [...payload].length; // R-26: code points, not UTF-16 units or bytes
  if (chars === 0) throw new Error('qr: empty payload');
  if (chars > QR_MAX_CHARS) throw new Error(`qr: payload over ${QR_MAX_CHARS} characters`);
  if (!Number.isInteger(size) || size < 3 || size > 8) throw new Error('qr: size outside 3-8');
  const data = new TextEncoder().encode(payload);
  const len = data.length + 3;
  return Uint8Array.from([
    ...GS_K, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00,
    ...GS_K, 0x03, 0x00, 0x31, 0x43, size,
    ...GS_K, 0x03, 0x00, 0x31, 0x45, 0x31,
    ...GS_K, len & 0xff, len >> 8, 0x31, 0x50, 0x30, ...data,
    ...GS_K, 0x03, 0x00, 0x31, 0x51, 0x30,
  ]);
}

/** SL-1: the start of every job — `ESC @`, `FS .`, `ESC t 0`, `ESC R 0`, `ESC 3 28`. */
export const JOB_START = Uint8Array.from([...ESCPOS.init, ...ESCPOS.cancelChinese, ...ESCPOS.codePagePc437, ...ESCPOS.charsetUsa, ...ESCPOS.lineSpacing28]);

/**
 * §3.6: a Doc as ESC/POS bytes; `doc.width_cols` wins over the printer's `width_cols`. ⚠️ 03c v1.0.11 §3.6 (05 row
 * P-5): the worker fills fill blocks before it encodes; one that still reaches here prints its `last4` as a plain line.
 * ⚠️ 03c v1.0.17 SL-1 – SL-3: {@link JOB_START}, then per line only the state that changes (align, bold, size, inverse).
 */
export function encodeDoc(doc: Doc, width_cols: 32 | 48, o: { onPictureError?: (error: Error) => void; drawPicture?: (doc: Doc) => Buffer; /** ⚠️ 03c v1.0.43 NP-1: false = notes as text */ notePictures?: boolean; drawNote?: typeof noteBytes } = {}): Buffer {
  // ⚠️ 03c v1.0.42 IM-1, IM-3: a customer slip on 80 mm is one picture; a picture that fails prints the text (R8)
  if (doc.picture !== undefined && width_cols === 48 && (doc.width_cols ?? 48) === 48) {
    try {
      const drawer = doc.blocks.some((b) => 'drawer' in b);
      // SL-2: one LF then the cut, as a text slip (no blank feed)
      return Buffer.concat([JOB_START, (o.drawPicture ?? pictureBytes)(doc), Uint8Array.of(LF), ESCPOS.cut, ...(drawer ? [ESCPOS.drawer] : [])]);
    } catch (error) {
      o.onPictureError?.(error as Error);
    }
  }
  const parts: Uint8Array[] = [JOB_START];
  let align: Align = 'left';
  let bold = false;
  let w: DocCharSize = 1;
  let h: DocCharSize = 1;
  let inverse = false;
  // ⚠️ 03c v1.0.43 NP-1: a picture stands at the left with no other state to change; one that fails prints its text
  const rows = layoutDoc(doc, width_cols, { pictures: o.notePictures !== false }).flatMap((row): Array<LaidRow | { kind: 'raster'; bytes: Buffer }> => {
    if (row.kind !== 'picture') return [row];
    try {
      return [{ kind: 'raster', bytes: (o.drawNote ?? noteBytes)(row.text, doc.width_cols ?? width_cols) }];
    } catch (error) {
      o.onPictureError?.(error as Error);
      return row.instead;
    }
  });
  for (const row of rows) {
    if (row.kind === 'raster') {
      if (align !== 'left') parts.push(ESCPOS.align('left'));
      align = 'left';
      parts.push(row.bytes);
    } else if (row.kind === 'text') {
      if (row.align !== align) parts.push(ESCPOS.align(row.align));
      if (row.bold !== bold) parts.push(ESCPOS.bold(row.bold));
      if (row.w !== w || row.h !== h) parts.push(ESCPOS.charSize(row.w, row.h));
      if (row.inverse !== inverse) parts.push(ESCPOS.inverse(row.inverse));
      ({ align, bold, w, h, inverse } = row);
      parts.push(toPc437(row.text).bytes, Uint8Array.of(LF));
    } else if (row.kind === 'feed') {
      parts.push(Uint8Array.of(LF));
    } else if (row.kind === 'qr') {
      parts.push(qrBytes(row.payload, row.size ?? QR_DEFAULT_SIZE[width_cols]));
    } else if (row.kind === 'logo') {
      parts.push(ESCPOS.logo);
    } else if (row.kind === 'cut') {
      parts.push(ESCPOS.cut);
    } else if (row.kind === 'drawer') {
      parts.push(ESCPOS.drawer);
    }
  }
  return Buffer.concat(parts);
}

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { layoutDoc, renderDocText, slipSvg, type Doc } from '@pos/domain';
import { qrModules } from '../../src/print/picture.js';

// ⚠️ 03c v1.0.17 SL-9: the golden comparison. A golden file (`golden/<slip>.<80|58>.txt`, copied from the design
// hand-off `slips/golden/` @ 99a7d32f) is the render of `renderDocText` plus a title line, which is dropped. QR rows
// (gutter `Q`) are compared by position and count only — each one becomes `Q` — and the Doc's QR payloads are
// compared separately with the payloads the golden was made from (`qrPayloads`).

export function golden(name: string): string {
  const text = readFileSync(fileURLToPath(new URL(`./golden/${name}.txt`, import.meta.url)), 'utf8');
  return text.slice(text.indexOf('\n') + 1);
}

const maskQr = (text: string): string[] => text.split('\n').map((l) => (l.startsWith(' Q   |') ? ' Q' : l));

/** The render of `doc` against the golden file, QR rows by position and count. */
export function goldenLines(doc: Doc, cols: 32 | 48, name: string): { actual: string[]; expected: string[] } {
  const text = { actual: maskQr(renderDocText(doc, cols)), expected: maskQr(golden(name)) };
  const picture = pictureGolden(doc, cols, name);
  return picture === null ? text : { actual: [...text.actual, ...picture.actual], expected: [...text.expected, ...picture.expected] };
}

/**
 * ⚠️ 03c v1.0.42 IM-8: a picture slip (80 mm, `doc.picture`) is also compared with its SVG golden
 * `golden/<slip>.80.svg`, one element a line. `POS_WRITE_PICTURE_GOLDENS=1` writes the golden from the render (then
 * review the PNG preview); a missing golden fails. 58 mm docs carry no picture.
 */
export function pictureGolden(doc: Doc, cols: 32 | 48, name: string): { actual: string[]; expected: string[] } | null {
  if (doc.picture === undefined || cols !== 48) return null;
  const svg = slipSvg(doc, qrModules).svg.replace(/></g, '>\n<');
  const file = fileURLToPath(new URL(`./golden/${name}.svg`, import.meta.url));
  if (process.env['POS_WRITE_PICTURE_GOLDENS'] === '1') writeFileSync(file, `${svg}\n`);
  const expected = existsSync(file) ? readFileSync(file, 'utf8').replace(/\n$/, '').split('\n') : [`(no picture golden ${name}.svg)`];
  return { actual: svg.split('\n'), expected };
}

export const qrPayloads = (doc: Doc, cols: 32 | 48): string[] => layoutDoc(doc, cols).flatMap((r) => (r.kind === 'qr' ? [r.payload] : []));

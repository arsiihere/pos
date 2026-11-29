import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { layoutDoc, renderDocText, type Doc } from '@pos/domain';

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
  return { actual: maskQr(renderDocText(doc, cols)), expected: maskQr(golden(name)) };
}

export const qrPayloads = (doc: Doc, cols: 32 | 48): string[] => layoutDoc(doc, cols).flatMap((r) => (r.kind === 'qr' ? [r.payload] : []));

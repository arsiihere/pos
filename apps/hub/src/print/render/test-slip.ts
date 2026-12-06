import type { Doc } from '@pos/domain';

// ⚠️ 03c v1.0.17 SL-1, SL-8 (README P2, P11): the printer test slip as `golden/printer-test.*.txt` — a column ruler,
// A–Z at 1×1, 2×1, 1×2, 2×2, `TAKEAWAY WWW MWM` at 2×2 (a font-ROM printer shows `TAKEA"AY`), an inverse bar, block
// digits 6×6 (80 mm) / 5×5 (58 mm), the PC437 characters slips use, a QR, and the top-gap line. Pure.

const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const TEST_SLIP_QR = 'https://example.com/printer-test';

export function buildPrinterTestDoc(cols: 32 | 48): Doc {
  const ruler = Array.from({ length: cols }, (_, i) => String((i + 1) % 10)).join('');
  const half = AZ.slice(0, cols / 2);
  const digits = cols === 48 ? 6 : 5;
  return {
    width_cols: cols,
    blocks: [
      { text: 'PRINTER TEST - run once at setup', align: 'center', bold: true },
      { text: ruler },
      { text: AZ.slice(0, cols) },
      { text: half, w: 2, h: 1 },
      { text: half, w: 1, h: 2 },
      { text: half, w: 2, h: 2 },
      { text: 'TAKEAWAY WWW MWM', w: 2, h: 2 },
      { text: 'INVERSE BAR', w: 2, h: 1, bold: true, inverse: true, align: 'center' },
      { text: '0123', w: digits, h: digits, bold: true, align: 'center' },
      { text: '» ½ ° - characters this printer must have' },
      { qr: TEST_SLIP_QR },
      { text: 'Top gap: measure blank paper above line 1' },
      { cut: true },
    ],
  };
}

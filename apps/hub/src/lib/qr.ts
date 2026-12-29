import QRCode from 'qrcode';

/** The modules as one SVG path, with the quiet zone, in a square of `size`. */
export function qrPath(text: string): { size: number; d: string } {
  const created = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = created.modules.size;
  const quiet = 4;
  const dim = size + quiet * 2;
  let path = '';
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (created.modules.get(row, col)) path += `M${col + quiet} ${row + quiet}h1v1h-1z`;
    }
  }
  return { size: dim, d: path };
}

export function qrSvg(text: string): string {
  const { size, d } = qrPath(text);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path fill="#000000" d="${d}"/></svg>`;
}

/** ⚠️ 03c v1.0.42 IM-5: the QR modules of `payload` (error correction M, as the text mode's GS ( k), row by row. */
export function qrModules(payload: string): boolean[][] {
  const m = QRCode.create(payload, { errorCorrectionLevel: 'M' }).modules;
  return Array.from({ length: m.size }, (_, r) => Array.from({ length: m.size }, (_, c) => m.get(r, c) === 1));
}

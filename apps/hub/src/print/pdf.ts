import { deflateSync } from 'node:zlib';

// 02q §3.12: pictures as the pages of a PDF, one bit a dot. No library: a page is one image and nothing else.

export interface PdfPicture {
  width: number;
  height: number;
  /** rows of whole bytes, 1 = black */
  bits: Uint8Array;
}

/** `points` = how wide a page is (72 = one inch); its height follows the picture */
export function picturesPdf(pictures: readonly PdfPicture[], points = 288): Buffer {
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n', 'latin1')];
  const starts: number[] = [];
  let at = parts[0]!.length;
  const put = (b: Buffer) => {
    parts.push(b);
    at += b.length;
  };
  const object = (n: number, dict: string, stream?: Buffer) => {
    starts[n] = at;
    put(Buffer.from(`${n} 0 obj\n${dict}\n`));
    if (stream !== undefined) for (const b of [Buffer.from('stream\n'), stream, Buffer.from('\nendstream\n')]) put(b);
    put(Buffer.from('endobj\n'));
  };
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${pictures.length} /Kids [${pictures.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  pictures.forEach((p, i) => {
    const page = 3 + i * 3;
    const h = Math.ceil((points * p.height) / p.width);
    const draw = Buffer.from(`q ${points} 0 0 ${h} 0 0 cm /P Do Q`);
    const data = deflateSync(p.bits);
    object(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${points} ${h}] /Contents ${page + 1} 0 R /Resources << /XObject << /P ${page + 2} 0 R >> >> >>`);
    object(page + 1, `<< /Length ${draw.length} >>`, draw);
    object(page + 2, `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceGray /BitsPerComponent 1 /Decode [1 0] /Filter /FlateDecode /Length ${data.length} >>`, data);
  });
  const xref = at;
  const size = 3 + pictures.length * 3;
  put(Buffer.from(`xref\n0 ${size}\n0000000000 65535 f \n${starts.slice(1).map((s) => `${String(s).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  return Buffer.concat(parts);
}

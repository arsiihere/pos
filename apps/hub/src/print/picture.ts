import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { noteSvg, SLIP_PICTURE_WIDTH, slipSvg, type Doc, type MeasureUrdu } from '@pos/domain';
import { appPath } from '../lib/app-path.js';
import { qrModules } from '../lib/qr.js';

export { qrModules };

// ⚠️ 03c v1.0.42 IM-1, IM-4: a picture slip as ESC/POS raster bands. resvg (native, prebuilt per OS, packaged beside
// hub.mjs like @node-rs/argon2) draws the SVG with only the bundled fonts — no system font, no network.

interface Drawn {
  width: number;
  height: number;
  pixels: Buffer;
}
interface ResvgLike {
  render(): Drawn;
  getBBox(): { x: number; width: number } | undefined;
}
interface DrawOptions {
  fitTo?: { mode: 'width'; value: number };
  font: { fontFiles: string[]; loadSystemFonts: false; defaultFontFamily: string };
  background?: string;
}
type ResvgCtor = new (svg: string, o: DrawOptions) => ResvgLike;
type RenderAsync = (svg: string, o: DrawOptions) => Promise<Drawn>;

let resvg: ResvgCtor | null = null;
let fontFiles: string[] | null = null;

function engine(): { Resvg: ResvgCtor; fonts: string[] } {
  if (resvg === null) resvg = (createRequire(import.meta.url)('@resvg/resvg-js') as { Resvg: ResvgCtor }).Resvg;
  if (fontFiles === null) {
    const dir = appPath('assets/fonts/');
    fontFiles = readdirSync(dir)
      .filter((f) => f.endsWith('.ttf'))
      .sort()
      .map((f) => join(dir, f));
  }
  return { Resvg: resvg, fonts: fontFiles };
}

/** 02q §7.1: resvg and the fonts' names are read once; the guest door does it at its start, not the first guest's bill. */
export function loadDrawer(): void {
  engine();
}

/** IM-4: the SVG drawn 576 wide; a pixel at least half dark (alpha over white) is a black dot. */
export function renderPicture(svg: string, dots: number = SLIP_PICTURE_WIDTH): { width: number; height: number; bits: Uint8Array } {
  const { Resvg, fonts } = engine();
  return dotsOf(new Resvg(svg, optionsOf(fonts, dots)).render());
}

const optionsOf = (fonts: string[], dots: number): DrawOptions => ({ fitTo: { mode: 'width', value: dots }, font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: 'Figtree' }, background: '#ffffff' });

function dotsOf({ width, height, pixels }: Drawn): { width: number; height: number; bits: Uint8Array } {
  const rowBytes = width / 8;
  const bits = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const lum = 0.299 * pixels[i]! + 0.587 * pixels[i + 1]! + 0.114 * pixels[i + 2]!;
      if (lum < 128) bits[y * rowBytes + (x >> 3)]! |= 0x80 >> (x & 7);
    }
  }
  return { width, height, bits };
}

const GS = 0x1d;
export const RASTER_BAND_ROWS = 255;

/** IM-1: `GS v 0` (m 0) bands of ≤ 255 rows, 72 bytes a row. */
export function rasterBands(p: { width: number; height: number; bits: Uint8Array }): Buffer {
  const rowBytes = p.width / 8;
  const parts: Buffer[] = [];
  for (let y0 = 0; y0 < p.height; y0 += RASTER_BAND_ROWS) {
    const rows = Math.min(RASTER_BAND_ROWS, p.height - y0);
    parts.push(Buffer.from([GS, 0x76, 0x30, 0, rowBytes & 0xff, rowBytes >> 8, rows & 0xff, rows >> 8]));
    parts.push(Buffer.from(p.bits.subarray(y0 * rowBytes, (y0 + rows) * rowBytes)));
  }
  return Buffer.concat(parts);
}

const urduInk = new Map<string, { dx: number; width: number }>();
/** ⚠️ 14 v0.3 P-42 (03c IM-6): the ink of one Urdu word as resvg draws it; about 1 ms, kept. */
export const measureUrdu: MeasureUrdu = (word, size) => {
  const key = `${size}:${word}`;
  let ink = urduInk.get(key);
  if (ink === undefined) {
    const { Resvg, fonts } = engine();
    const text = word.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="200"><text x="300" y="100" font-family="Noto Nastaliq Urdu" font-weight="700" font-size="${size}">${text}</text></svg>`;
    const box = new Resvg(svg, { font: { fontFiles: fonts.filter((f) => f.includes('nastaliq')), loadSystemFonts: false, defaultFontFamily: 'Noto Nastaliq Urdu' } }).getBBox();
    ink = box === undefined ? { dx: 0, width: 0 } : { dx: box.x - 300, width: box.width };
    if (urduInk.size > 2_000) urduInk.clear();
    urduInk.set(key, ink);
  }
  return ink;
};

/** IM-1: the picture slip's raster bands (no JOB_START, feed or cut: the encoder adds them). */
export function pictureBytes(doc: Doc): Buffer {
  const { svg } = slipSvg(doc, qrModules, measureUrdu);
  return rasterBands(renderPicture(svg));
}

/** 02q §3.12: the same picture at twice the dots, for a screen; drawn on another thread, so the cashier does not wait for it. */
export async function drawPicture(doc: Doc): Promise<{ width: number; height: number; bits: Uint8Array }> {
  const { svg } = slipSvg(doc, qrModules, measureUrdu);
  const { fonts } = engine();
  const { renderAsync } = createRequire(import.meta.url)('@resvg/resvg-js') as { renderAsync: RenderAsync };
  return dotsOf(await renderAsync(svg, optionsOf(fonts, SLIP_PICTURE_WIDTH * 2)));
}

/** ⚠️ 03c v1.0.43 NP-1: a note's line, 576 dots on 80 mm paper and 384 on 58 mm. */
export function noteBytes(text: string, width_cols: 32 | 48): Buffer {
  return rasterBands(renderPicture(noteSvg(text, width_cols, measureUrdu), width_cols === 48 ? SLIP_PICTURE_WIDTH : 384));
}

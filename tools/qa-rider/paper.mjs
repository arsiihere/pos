/* eslint-disable no-restricted-syntax, no-undef -- a tool beside the product: real time, Node's own globals */
// The kit's printer. The hub prints as to any network printer (loopback.cjs leads its address to 127.0.0.1); every paper is kept as a file and
// shown on the board under Paper: the dots of a picture slip as they are, a text slip line by line. It only reads what the hub sent.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { TextDecoder } from 'node:util';
import { crc32, deflateSync } from 'node:zlib';
import { at, PRINTER } from './lib.mjs';

const DIR = at('paper');
const ASK = Buffer.from([0x10, 4, 1, 0x10, 4, 4]); // "are you well, have you paper?"
let n = 0;

export function printer() {
  mkdirSync(DIR, { recursive: true });
  createServer((socket) => {
    const parts = [];
    socket.on('error', () => undefined);
    socket.on('data', (x) => {
      parts.push(x);
      if (Buffer.concat(parts).equals(ASK)) { parts.length = 0; socket.write(Buffer.from([0x12, 0x12])); }
    });
    socket.on('end', () => {
      const all = Buffer.concat(parts);
      if (all.length > 0) writeFileSync(join(DIR, `${Date.now()}-${String((n += 1)).padStart(4, '0')}.bin`), all, { mode: 0o600 });
    });
  }).listen(PRINTER.port, '127.0.0.1');
}

/** Newest first: `{ name, at }`. */
export const papers = () => (existsSync(DIR) ? readdirSync(DIR).filter((f) => /^\d+-\d+\.bin$/.test(f)).sort().reverse().map((name) => ({ name, at: Number(name.split('-')[0]) })) : []);

function png(width, rows) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), len = Buffer.alloc(4), sum = Buffer.alloc(4);
    len.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(rows.length, 4); head[8] = 1; // one bit a dot, grey: 1 = white
  const dots = Buffer.concat(rows.map((r) => Buffer.concat([Buffer.from([0]), Buffer.from(r.map((b) => ~b & 0xff))])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(dots)), chunk('IEND', Buffer.alloc(0))]);
}

/** What stands on the paper: `{ text, align, bold, w, h, inverse }`, `{ png }` or `{ note }`. Unknown bytes are said, never hidden. */
export function read(bytes) {
  const out = [], say = new TextDecoder('ibm866'); // only for bytes below 0x80; the others by the table
  const HIGH = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
  const st = { align: 'left', bold: false, w: 1, h: 1, inverse: false };
  let line = [], picture = null, i = 0;
  const endPicture = () => { if (picture !== null) out.push({ png: png(picture.width, picture.rows) }); picture = null; };
  const endLine = () => { out.push({ text: line.map((b) => (b < 0x80 ? say.decode(Uint8Array.of(b)) : HIGH[b - 0x80])).join(''), ...st }); line = []; };
  while (i < bytes.length) {
    const [a, b, c] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    if (a === 0x1d && b === 0x76 && c === 0x30) {
      const across = bytes[i + 4] + bytes[i + 5] * 256, down = bytes[i + 6] + bytes[i + 7] * 256;
      picture ??= { width: across * 8, rows: [] };
      for (let y = 0; y < down; y++) picture.rows.push(bytes.subarray(i + 8 + y * across, i + 8 + (y + 1) * across));
      i += 8 + across * down;
      continue;
    }
    if (a === 0x0a) { if (picture !== null) endPicture(); else endLine(); i += 1; continue; }
    endPicture();
    if (a === 0x1b && b === 0x40) i += 2;
    else if (a === 0x1c && b === 0x2e) i += 2;
    else if (a === 0x1b && [0x74, 0x52, 0x33].includes(b)) i += 3;
    else if (a === 0x1b && b === 0x61) { st.align = ['left', 'center', 'right'][c]; i += 3; }
    else if (a === 0x1b && b === 0x45) { st.bold = c === 1; i += 3; }
    else if (a === 0x1d && b === 0x21) { st.w = (c >> 4) + 1; st.h = (c & 15) + 1; i += 3; }
    else if (a === 0x1d && b === 0x42) { st.inverse = c === 1; i += 3; }
    else if (a === 0x1c && b === 0x70) { out.push({ note: 'the logo' }); i += 4; }
    else if (a === 0x1d && b === 0x56) { out.push({ note: 'cut' }); i += 4; }
    else if (a === 0x1b && b === 0x70) { out.push({ note: 'THE DRAWER OPENS' }); i += 5; }
    else if (a === 0x1d && b === 0x28 && c === 0x6b) {
      const len = bytes[i + 3] + bytes[i + 4] * 256;
      if (bytes[i + 6] === 0x50) out.push({ note: `QR code: ${bytes.subarray(i + 8, i + 5 + len).toString('utf8')}` });
      i += 5 + len;
    } else if (a < 0x20) { out.push({ note: `the kit does not know the byte ${a} ${b}` }); i += 1; }
    else { line.push(a); i += 1; }
  }
  endPicture();
  if (line.length > 0) endLine();
  return out;
}
export const paper = (name) => read(readFileSync(join(DIR, name)));

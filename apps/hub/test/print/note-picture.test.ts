import { layoutDoc, noteSvg, renderText, type Doc } from '@pos/domain';
import { describe, expect, it } from 'vitest';
import { encodeDoc, ESCPOS } from '../../src/print/escpos';
import { noteBytes, RASTER_BAND_ROWS } from '../../src/print/picture';
import { buildKitchenTicketDoc, NOTE_URDU } from '../../src/print/render/kitchen-ticket';

// 03c v1.0.43 NP-1 (02q §3.10): a note in Urdu is printed as a picture of its line, on 80 and 58 mm paper.
const URDU = 'نمک کم، مرچ بالکل نہیں';
const ticket = (cols: 32 | 48): Doc =>
  buildKitchenTicketDoc(
    { bar: 'TABLE 7', first: null, reprint: false, station: 'Karahi', fired_text: '8:00 PM', ready_by_text: null, who: null, returns: [], items: [{ units: 1, name: 'Karahi', mods: ['Hot', { picture: URDU, instead: [NOTE_URDU] }] }, { units: 2, name: 'Naan', mods: [] }], note: null, note_urdu: true, note_picture: 'جلدی' },
    cols,
  );
/** the raster bands: { width in bytes, rows } */
function bands(b: Buffer): Array<{ rowBytes: number; rows: number; at: number }> {
  const out = [];
  for (let i = b.indexOf(Buffer.from([0x1d, 0x76, 0x30, 0])); i !== -1; i = b.indexOf(Buffer.from([0x1d, 0x76, 0x30, 0]), i + 1)) out.push({ rowBytes: b.readUInt16LE(i + 4), rows: b.readUInt16LE(i + 6), at: i });
  return out;
}

describe('03c v1.0.43 NP-1', () => {
  for (const [cols, rowBytes] of [[48, 72], [32, 48]] as const) {
    it(`${cols} columns: the note is a picture between the dish and the next one, the rest stays text`, () => {
      const b = encodeDoc(ticket(cols), cols);
      const all = bands(b);
      expect(all).toHaveLength(2);
      for (const x of all) {
        expect(x.rowBytes).toBe(rowBytes);
        expect(x.rows).toBeGreaterThan(40);
        expect(x.rows).toBeLessThanOrEqual(RASTER_BAND_ROWS);
      }
      expect(b.indexOf('SEE SCREEN')).toBe(-1);
      expect(b.indexOf('- Hot')).toBeLessThan(all[0]!.at);
      expect(b.indexOf('2 x NAAN')).toBeGreaterThan(all[0]!.at);
      expect(b.lastIndexOf(Buffer.from(ESCPOS.cut))).toBeGreaterThan(all[1]!.at);
    });
  }

  it('there is ink in it, and a long note takes more lines, none of them off the paper', () => {
    const rows = (t: string) => bands(noteBytes(t, 48)).reduce((n, x) => n + x.rows, 0);
    const one = noteBytes(URDU, 48);
    expect(one.subarray(8).some((x) => x !== 0)).toBe(true);
    expect(rows(`${URDU} ${URDU} ${URDU} ${URDU}`)).toBeGreaterThan(rows(URDU));
  });

  it('QA P6-7: English words with a comma, a bracket or a figure between them stay in their order; a sign beside the Urdu stays with it', () => {
    const drawn = (note: string) => [...noteSvg(note, 48, (w) => ({ dx: 0, width: w.length * 10 })).matchAll(/<text x="([\d.]+)"[^>]*>([^<]*)<\/text>/g)].map((m) => m[2]);
    expect(drawn('مرچ کم please, 2 plates')).toEqual(['مرچ', 'کم', 'please, 2 plates']);
    expect(drawn('مرچ no oil (at all) thanks')).toEqual(['مرچ', 'no oil (at all) thanks']);
    expect(drawn('no oil, مرچ')).toEqual(['no oil', ',', 'مرچ']);
  });

  it('the tall strokes of the first line are whole: the first rows of the picture are empty', () => {
    for (const [cols, rowBytes] of [[48, 72], [32, 48]] as const) for (const word of ['کَم', 'گرم', 'ٹکڑے']) expect(noteBytes(word, cols).subarray(8, 8 + rowBytes).every((x) => x === 0), `${word}, ${cols}`).toBe(true);
  });

  it('the little pictures of a phone leave no mark', () => expect(noteBytes(`${URDU} 🙏🏽🌶️`, 48).equals(noteBytes(URDU, 48))).toBe(true));

  it('pictures switched off, or one that cannot be drawn: the line "SEE SCREEN" as before, and the fault is told', () => {
    const off = encodeDoc(ticket(48), 48, { notePictures: false });
    expect(bands(off)).toEqual([]);
    expect(off.toString('latin1').match(/SEE SCREEN/g)).toHaveLength(2);
    const told: string[] = [];
    const failed = encodeDoc(ticket(48), 48, { onPictureError: (e) => told.push(e.message), drawNote: () => { throw new Error('no font'); } });
    expect(failed.equals(off)).toBe(true);
    expect(told).toEqual(['no font', 'no font']);
  });

  it('a preview shows the text lines', () => {
    expect(renderText(ticket(48), 48).match(/SEE SCREEN/g)).toHaveLength(2);
    expect(layoutDoc(ticket(48), 48).some((r) => r.kind === 'picture')).toBe(false);
  });
});

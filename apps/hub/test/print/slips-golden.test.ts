import { describe, expect, it } from 'vitest';
import { buildKitchenTicketDoc, type KitchenTicketInput } from '../../src/print/render/kitchen-ticket.js';
import { buildPrinterTestDoc, TEST_SLIP_QR } from '../../src/print/render/test-slip.js';
import { goldenLines, qrPayloads } from './golden.js';

// ⚠️ 03c v1.0.17 SL-9 (owner 2026-11-29 DESK-BUILD, R14): every slip's text render equals its golden file
// (`apps/hub/test/print/golden/`, binding), QR rows by position and count, payloads compared separately.

const WIDTHS = [
  [48, '80'],
  [32, '58'],
] as const;

const KITCHEN: Record<string, (cols: 32 | 48) => KitchenTicketInput> = {
  'kitchen-takeaway': () => ({
    bar: 'TAKEAWAY #57', first: null, reprint: false, station: 'Tandoor', fired_text: '2:04 PM', ready_by_text: '2:16 PM', who: 'Ali - counter', returns: [],
    items: [{ units: 4, name: 'Naan', mods: ['kam ghee'] }, { units: 2, name: 'Kulcha', mods: ['extra makhan'] }], note: null,
  }),
  'kitchen-dine-in': () => ({
    bar: 'TABLE 7', first: null, reprint: false, station: 'Karahi', fired_text: '1:31 PM', ready_by_text: '1:52 PM', who: 'Bilal - 4 guests', returns: [],
    items: [{ units: 1, name: 'Chicken Karahi', mods: ['full', 'kam mirch', 'desi ghee'] }, { units: 1, name: 'Paye', mods: ['extra nalli'] }],
    note: 'birthday table, serve together',
  }),
  'kitchen-dine-in-first': () => ({
    bar: 'TABLE 7', first: 'FIRST - TABLE 7 IS EATING', reprint: false, station: 'Tandoor', fired_text: '1:58 PM', ready_by_text: '2:00 PM', who: 'Bilal', returns: [],
    items: [{ units: 6, name: 'Naan', mods: [] }], note: null,
  }),
  'kitchen-parking': () => ({
    bar: 'PARKING LEA-4471', first: null, reprint: false, station: 'Breakfast', fired_text: '8:12 AM', ready_by_text: '8:20 AM', who: 'White Corolla - runner Asad', returns: [],
    items: [{ units: 2, name: 'Halwa Puri', mods: ['aloo alag'] }, { units: 2, name: 'Chanay', mods: ['no onion'] }], note: null,
  }),
  'kitchen-delivery': () => ({
    bar: 'DELIVERY D12', first: null, reprint: false, station: 'Biryani', fired_text: '2:10 PM', ready_by_text: '2:25 PM', who: 'Rider Faisal - out by 2:30 PM', returns: [],
    items: [{ units: 2, name: 'Chicken Biryani', mods: ['raita alag'] }, { units: 1, name: 'Zarda', mods: [] }], note: null,
  }),
};

describe('[03c v1.0.17 SL-8, SL-9] kitchen tickets and the printer test slip = the golden renders', () => {
  for (const [cols, mm] of WIDTHS) {
    for (const [name, input] of Object.entries(KITCHEN)) {
      it(`[SL-8] ${name}.${mm}`, () => {
        const { actual, expected } = goldenLines(buildKitchenTicketDoc(input(cols), cols), cols, `${name}.${mm}`);
        expect(actual).toEqual(expected);
      });
    }
    it(`[SL-8] printer-test.${mm}`, () => {
      const doc = buildPrinterTestDoc(cols);
      const { actual, expected } = goldenLines(doc, cols, `printer-test.${mm}`);
      expect(actual).toEqual(expected);
      expect(qrPayloads(doc, cols)).toEqual([TEST_SLIP_QR]);
    });
  }
});

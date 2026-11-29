import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, type DeskScreenProps } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';
import type { DeskBill, DeskData, DeskRow } from './data/types';

// 05 v1.0.43 DU-2, DU-6 (lane-05 PHASE 2 lane E): the desk on what the REAL hub sends (build-shots REPORT A-n) — the
// fixture's bills reshaped the way the hub shapes them (a closed paid split, a payment on an unsplit bill, parking
// labels, part lines, a seating's asked time in `check_printed_at`), so each app finding is pinned by a test.

const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT
const PKT = 5 * 3_600_000;

let m: Mounted;
let clock = NOW;
beforeEach(() => {
  m = mount();
  clock = NOW;
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

type Shape = { row?: (r: DeskRow) => DeskRow; bill?: (b: DeskBill) => DeskBill };

async function desk(shape: Shape = {}, over: Partial<DeskScreenProps> = {}): Promise<DeskData> {
  const base = createFixtureDesk({ now: NOW });
  const data: DeskData = {
    ...base,
    async openBills() {
      const r = await base.openBills();
      return r.ok && shape.row ? { ok: true, data: { ...r.data, bills: r.data.bills.map(shape.row) } } : r;
    },
    async bill(ref) {
      const r = await base.bill(ref);
      return r.ok && shape.bill ? { ok: true, data: shape.bill(r.data) } : r;
    },
  };
  m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" {...over} />);
  await flush(8);
  return data;
}
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const rowOf = (id: string) => $$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id)!;
const open = async (id: string) => {
  m.click(rowOf(id));
  await flush(6);
  clock += 700;
};

describe('[05 v1.0.43 DU-2] rail row on the real hub (A-1, A-2)', () => {
  it('A-1: a part-paid row whose paid split is closed says "Already paid" from paid_minor (open_paid_minor is 0)', async () => {
    await desk({ row: (r) => (r.identifier === 'T4+T5' ? { ...r, open_paid_minor: 0, paid_minor: 146_200, partly_paid: true } : r) });
    const t4 = rowOf('T4+T5');
    expect(t4.textContent).toContain('Part paid');
    expect(t4.textContent).toContain('Already paid Rs 1,462');
  });

  it('A-2: a payment on an unsplit open bill (state open, partly_paid false) shows Part paid + Already paid on the row', async () => {
    await desk({ row: (r) => (r.identifier === 'T4+T5' ? { ...r, state: 'open', partly_paid: false } : r) });
    const t4 = rowOf('T4+T5');
    expect(t4.textContent).toContain('Part paid');
    expect(t4.textContent).toContain('Already paid Rs 1,462');
    // a row with nothing paid has neither
    expect(rowOf('T7').textContent).not.toContain('Part paid');
    expect(rowOf('T7').textContent).not.toContain('Already paid');
  });

  it('A-2: the bill head shows the Part paid chip when the open split has payments (no split closed)', async () => {
    await desk();
    await open('T4+T5');
    expect($('.dk-bh__m')!.textContent).toContain('Part paid');
    await open('T7');
    expect($('.dk-bh__m')!.textContent).not.toContain('Part paid');
  });
});

describe('[05 v1.0.43 DU-2] parking key label (A-4)', () => {
  const plate = (id: string) => `PARKING ${id} SEDAN`;
  const hubPlate: Shape = {
    row: (r) => (r.order_type === 'parking' ? { ...r, identifier: plate(r.identifier) } : r),
    bill: (b) => (b.order_type === 'parking' ? { ...b, identifier: plate(b.identifier) } : b),
  };
  it('the hub\'s "PARKING LEA 4471 SEDAN" draws the plate the frames show: badge "LEA 4471", title "Car LEA 4471"', async () => {
    await desk(hubPlate);
    const row = $$('.dk-row').find((r) => r.classList.contains('dk-t--parking'))!;
    expect(row.querySelector('.dk-id')!.textContent).toBe('LEA 4471');
    expect(row.querySelector('.dk-row__m b')!.textContent).toBe('Car LEA 4471 · Corolla');
    await open('LEA 4471');
    expect($('.dk-bh .dk-id')!.textContent).toBe('LEA 4471');
    expect($('.dk-bh h1')!.textContent).toBe('Car LEA 4471');
  });
});

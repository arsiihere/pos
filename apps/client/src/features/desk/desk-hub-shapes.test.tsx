import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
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

describe('[05 v1.0.43 DU-6, DU-32] check bill printed (A-6)', () => {
  it('a table asked by the tablet Bill (check_printed_at = the asked time, no check job): "Bill asked" only', async () => {
    await desk({ bill: (b) => ({ ...b, check_printed_at: b.asked_at, prints: [] }) });
    await open('T11');
    expect($('.dk-bh__m')!.textContent).toContain('Bill asked 1:58 PM');
    expect($('.dk-bh__m')!.textContent).not.toContain('Check bill printed');
  });

  it('a check bill that printed (a check job in prints[]): "Check bill printed {t}"; a failed one is not "printed"', async () => {
    const job = (state: string) => ({ job_id: 'j1', doc_kind: 'check', state, printer_name: 'Counter printer', last_error: null });
    await desk({ bill: (b) => ({ ...b, prints: b.identifier === 'T7' ? [job('printed')] : b.identifier === 'T9' ? [job('failed')] : [] }) });
    await open('T7');
    expect($('.dk-bh__m')!.textContent).toContain('Check bill printed 1:55 PM');
    await open('T9');
    expect($('.dk-bh__m')!.textContent).not.toContain('Check bill printed');
  });
});

describe('[05 v1.0.43 DU-15; v1.0.41 DB-2 (4)] a split bill pays the person now, not the whole open part (A-23)', () => {
  /** an equal split by 3 as the hub answers it: totals_by_mode = the open part (all three), each open split its dues_by_mode */
  const thirds = (b: DeskBill): DeskBill => {
    const s = b.splits[0]!;
    const due = (cash: number, card: number) => [
      { mode_id: 'cash', due_minor: cash, refund_due_minor: 0 },
      { mode_id: 'card', due_minor: card, refund_due_minor: 0 },
      { mode_id: 'easypaisa', due_minor: card, refund_due_minor: 0 },
      { mode_id: 'jazzcash', due_minor: card, refund_due_minor: 0 },
      { mode_id: 'bank_raast', due_minor: card, refund_due_minor: 0 },
    ];
    return {
      ...b,
      splits: [1, 2, 3].map((n) => ({ ...s, split_no: n, plan: { n, of: 3 } as never, dues_by_mode: n < 3 ? due(220_800, 199_800) : due(220_800, 200_000) })),
    };
  };
  it('the method buttons and To pay show the open split\'s dues_by_mode (Person 1: cash Rs 2,208 · card Rs 1,998)', async () => {
    await desk({ bill: (b) => (b.identifier === 'T7' ? thirds(b) : b) });
    await open('T7');
    expect($$('.dk-method').map((x) => x.querySelector('.money')!.textContent)).toEqual(['Rs 2,208', 'Rs 1,998', 'Rs 1,998']);
  });
});

/** the hub's STAB-5 parts (02b v1.0.20): a piece line of n is n one-unit lines sharing `part_of` (the first part's id) */
function parted(b: DeskBill): DeskBill {
  return {
    ...b,
    lines: b.lines.flatMap((l): DeskBill['lines'] =>
      l.units === 1 ? [{ ...l, part_of: null }] : Array.from({ length: l.units }, (_, i) => ({ ...l, order_item_id: i === 0 ? l.order_item_id : `${l.order_item_id}-p${i + 1}`, units: 1, base_minor: l.base_minor / l.units, part_of: l.order_item_id })),
    ),
  };
}

describe('[05 v1.0.43 DU-6, DU-15; 05 v1.0.33 STAB-5] part lines (A-3)', () => {
  it('the bill column groups a line\'s parts by part_of: "6× Naan Rs 360" (frame DeskBill), the items count unchanged', async () => {
    await desk({ bill: parted });
    await open('T7');
    const lines = $$('.dk-bill .dk-ln').map((l) => `${l.querySelector('.q')!.textContent} ${l.querySelector('.n')!.textContent} ${l.querySelector('.money')!.textContent}`);
    expect(lines).toEqual(['1× Chicken Karahi · Full Rs 2,200', '1× Seekh Kabab ×6 Rs 900', '6× Naan Rs 360', '2× Raita Rs 240', '1× Paye Rs 1,450', '4× Soft drink Rs 560']);
    expect($('.dk-lines__h')!.textContent).toContain('15 items');
  });

  it('Split by items keeps whole lines (Naan ×2 three times) and names the parts, one unit each (SetSplits STAB-5)', async () => {
    const { SplitSheet } = await import('./flows/Split');
    const base = createFixtureDesk({ now: NOW });
    const r = await base.bill({ seating_id: 'seat-T7' });
    if (!r.ok) throw new Error('no T7');
    const sent: unknown[] = [];
    m.render(<SplitSheet bill={parted(r.data)} busy={false} onCancel={() => undefined} onSplit={(x) => sent.push(x)} />);
    await flush(4);
    m.click([...m.container.querySelectorAll<HTMLElement>('.dk-chips button')].find((b) => b.textContent === '3'));
    m.click([...m.container.querySelectorAll<HTMLElement>('.dk-seg button')].find((b) => b.textContent === 'By items'));
    await flush(4);
    const rows = $$('.tk-sheet .dk-ln');
    expect(rows.map((x) => x.querySelector('.n')!.textContent)).toEqual(['Chicken Karahi · Full', 'Seekh Kabab ×6', 'Naan ×2', 'Naan ×2', 'Naan ×2', 'Raita', 'Raita', 'Paye', 'Soft drink ×2', 'Soft drink ×2']);
    rows.forEach((x, i) => m.click(x.querySelectorAll('button')[i % 3]!));
    await flush(4);
    m.click($('[data-split-go]'));
    const naan = r.data.lines.find((l) => l.name === 'Naan')!.order_item_id;
    expect(sent).toHaveLength(1);
    const plan = sent[0] as { mode: string; splits: Array<{ split_no: number; lines: Array<{ order_item_id: string; units: number }> }> };
    expect(plan.mode).toBe('items');
    const naanIds = plan.splits.flatMap((s) => s.lines.filter((l) => l.order_item_id.startsWith(naan)).map((l) => [s.split_no, l.order_item_id, l.units]));
    // rows tapped 1, 2, 3, 1, 2, …: Naan rows 3 → person 3, 4 → person 1, 5 → person 2
    expect(naanIds).toEqual([
      [1, `${naan}-p3`, 1],
      [1, `${naan}-p4`, 1],
      [2, `${naan}-p5`, 1],
      [2, `${naan}-p6`, 1],
      [3, naan, 1],
      [3, `${naan}-p2`, 1],
    ]);
    expect(plan.splits.flatMap((s) => s.lines).every((l) => l.units === 1 || !l.order_item_id.includes('-p'))).toBe(true);
  });

  it('Return an item steps a whole line (frame ReturnItemSheet: "6× Naan") and names the parts not yet returned, one unit each (DB-12)', async () => {
    const { ReturnSheet } = await import('./flows/Paid');
    const base = createFixtureDesk({ now: NOW });
    const r = await base.bill({ seating_id: 'seat-T7' });
    if (!r.ok) throw new Error('no T7');
    // one Naan part already returned
    const b = parted(r.data);
    const naan = r.data.lines.find((l) => l.name === 'Naan')!.order_item_id;
    const bill: DeskBill = { ...b, lines: b.lines.map((l) => (l.order_item_id === naan ? { ...l, returned_units: 1 } : l)) };
    const asked: unknown[] = [];
    m.render(<ReturnSheet bill={bill} invoiceRef="S000008" paidMethod="cash" waitingMin={null} busy={false} err={null} onClose={() => undefined} onAsk={(a) => asked.push(a)} onWithdraw={() => undefined} />);
    await flush(4);
    const rows = $$('.tk-sheet .dk-ln');
    expect(rows.map((x) => `${x.querySelector('.q')!.textContent} ${x.querySelector('.n')!.textContent}`)).toEqual(['1× Chicken Karahi · Full', '1× Seekh Kabab ×6', '5× Naan', '2× Raita', '1× Paye', '4× Soft drink']);
    const naanRow = rows[2]!;
    m.click(naanRow.querySelectorAll('button')[1]!);
    m.click(naanRow.querySelectorAll('button')[1]!);
    await flush(2);
    m.click([...m.container.querySelectorAll<HTMLElement>('.tk-sheet .dk-reasons button')][0]!);
    await flush(2);
    m.click($('[data-ret-ask]'));
    expect(asked).toEqual([{ lines: [{ order_item_id: `${naan}-p2`, units: 1 }, { order_item_id: `${naan}-p3`, units: 1 }], reason_code: 'cold' }]);
  });
});

describe('[05 v1.0.45 DU-35 – DU-37] the desk on 05 v1.0.44 (DB-39 – DB-42)', () => {
  const press = async (key: string) => {
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
    await flush(6);
  };

  it("DU-35: already paid and the refusal names no one: the closed bill view's closed_by says who, when and where", async () => {
    const data = await desk({ bill: (b) => (b.identifier === 'T7' ? { ...b, closed_by: { by_staff_name: 'Sana', at: NOW - 2 * 60_000, device_name: 'Counter 1' } } : b) });
    await open('T7');
    await press('/');
    for (const k of '10000') await press(k);
    (data as unknown as { setScenario(s: string): void }).setScenario('paid_elsewhere_unknown');
    await press('Enter');
    await flush(6);
    // ⚠️ 05 v1.0.50 S2 (6): the paid-elsewhere text names who and when, and says to void a card charged here
    expect($('.tk-banner--danger')!.textContent).toBe('Sana paid this at 2:02 PM. If you charged a card, cancel that charge now.');
  });

  it('DU-36 (DB-40): a merged seating shows the hub identifier as given: "T4 + T5" on the badge, "Table 4 + 5" as the title', async () => {
    await desk({ row: (r) => (r.identifier === 'T4+T5' ? { ...r, identifier: 'T4 + T5' } : r) });
    const row = $$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T4 + T5');
    expect(row).toBeTruthy();
    expect(row!.textContent).toContain('Table 4 + 5');
  });

  it('DU-37 (DB-41): a waiting void keeps the line at its price, marked, and the row carries the Void waiting chip', async () => {
    await desk({
      row: (r) => (r.identifier === 'T7' ? { ...r, block_reasons: ['void_pending'] } : r),
      bill: (b) => (b.identifier === 'T7' ? { ...b, lines: b.lines.map((l, i) => (i === 0 ? { ...l, tags: [...l.tags, 'pending_void'] } : l)) } : b),
    });
    expect(rowOf('T7').textContent).toContain('Void waiting');
    await open('T7');
    const first = $$('.dk-ln')[0]!;
    expect(first.textContent).toContain('Void waiting');
    expect(first.textContent).not.toContain('Rs 0');
  });

  it('DU-37 (DB-42): a returned line keeps its invoiced price with the returned units beside it', async () => {
    await desk({ bill: (b) => (b.identifier === 'T7' ? { ...b, lines: b.lines.map((l, i) => (i === 0 ? { ...l, returned_units: 1 } : l)) } : b) });
    await open('T7');
    const first = $$('.dk-ln')[0]!;
    expect(first.classList.contains('dk-ln--off')).toBe(true);
    // ⚠️ 05 v1.0.90 QA25-9: every unit back (the line struck) reads "returned", no count
    expect(first.textContent).toContain('returned');
    expect(first.textContent).not.toContain('1 returned');
    expect(first.textContent).not.toContain('Rs 0');
    // ⚠️ 05 v1.0.46 DU-41 (R2-3): the strike is on the name and price cells only; the chip is outside them
    expect(first.querySelector('.dk-ln__name')!.textContent).toBe('Chicken Karahi · Full');
    expect(first.querySelector('.dk-ln__name .tk-chip')).toBeNull();
    // the strike rule itself: css-cascade.test.ts (DU-41)
  });
});

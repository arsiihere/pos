import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { groupRows, payLaterKey } from './model';
import { Rail } from './Rail';
import type { DeskBill, DeskRow } from './data/types';
import { act } from 'react';
import { DeskScreen } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';
import { createFlowsFixture } from './testing/flows-fake';
import { itemRows, itemsPlan, placeOf, SplitSheet } from './flows/Split';
import type { SetSplitsPayload } from '../billing/contracts';

// QA26 desk lane (docs/reviews/00-qa26.md, lead rulings 13 Dec):
// - QA26-1 (05 v1.0.91, MAJOR): By items lists EVERY live unit — a comped (Rs 0) line as "Free", placed by itself with
//   the person who has its other units (else person 1); a part-comped line's paid units; a deal's parts and an option
//   child with their line — so the plan sent is one the hub accepts; a refused split says the hub's reason in the sheet.
// - QA26-11 (05 v1.0.91): a pay-later token of counter items only (Chai, Lassi, Kheer) reads "Pay later · ready" in To
//   pay — the hub's `ready_now`, the rule of its slip, receipt and the Pass ("Ready now") — never "being made".

const NOW = Date.UTC(2026, 11, 13, 20, 58);
let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

const row = (o: Partial<DeskRow> & Pick<DeskRow, 'order_type'>): DeskRow =>
  ({
    bill_id: null,
    seating_id: null,
    order_id: `o-${Math.random()}`,
    state: 'projected',
    identifier: '#1',
    place_name: null,
    who_name: null,
    due_minor: 50_000,
    paid_minor: 0,
    partly_paid: false,
    has_open_request: false,
    asked_at: null,
    opened_at: NOW - 600_000,
    block_reasons: [],
    hold: null,
    from_earlier_day: false,
    new_items: false,
    ready: false,
    approved: false,
    check_printed_at: null,
    ...o,
  }) as unknown as DeskRow;

const railRows = async (rows: DeskRow[]) => {
  m.render(
    <Rail rows={rows} search={null} mode="normal" rush={false} now={NOW} asOf={null} selKey={null} seg="pay" paidCount={0} takings={{ card_minor: null, bills: null, due_minor: null }} onPick={() => undefined} onSeg={() => undefined} onRetry={() => undefined} onSearchFocus={() => undefined} onTool={() => undefined} />,
  );
  await flush(2);
  return [...m.container.querySelectorAll<HTMLElement>('.dk-row')];
};

describe('[05 v1.0.91 QA26-11] a pay-later token of counter items only reads "Pay later · ready"', () => {
  const tok14 = row({ order_type: 'takeaway', order_id: 'tok-14', identifier: '#14', asked_at: null, ready_now: true } as Partial<DeskRow> & Pick<DeskRow, 'order_type'>);
  const tok12 = row({ order_type: 'takeaway', order_id: 'tok-12', identifier: '#12', asked_at: null });
  const asked = row({ order_type: 'takeaway', order_id: 'tok-9', identifier: '#9', asked_at: NOW - 60_000, ready_now: true } as Partial<DeskRow> & Pick<DeskRow, 'order_type'>);

  it('Token 14 (Chai, Lassi, Kheer; ready now) reads "Pay later · ready"; Token 12 (Handi cooking) "Pay later · being made"; the shown text is payLaterKey\'s', async () => {
    const rows = await railRows([tok14, tok12, asked]);
    const text = (id: string) => rows.find((r) => r.getAttribute('data-row') === id)!.textContent ?? '';
    expect(text('tok-14')).toContain('Pay later · ready');
    expect(text('tok-14')).not.toContain('being made');
    expect(text('tok-12')).toContain('Pay later · being made');
    expect(text('tok-9'), 'an asked token is not a pay-later one').not.toContain('Pay later');
    expect([payLaterKey(tok14), payLaterKey(tok12), payLaterKey(asked)]).toEqual(['billing.desk.pay_later_ready', 'billing.desk.pay_later_making', null]);
  });

  it('both stay in Waiting to pay (one group rule, QA25-10)', () => {
    expect(groupRows([tok14, tok12]).asked.map((r) => r.order_id).sort()).toEqual(['tok-12', 'tok-14']);
  });

  it('Urdu: its own words', async () => {
    setLanguage('ur');
    const rows = await railRows([tok14]);
    expect(rows[0]!.textContent).toContain('بعد میں ادائیگی · تیار');
    expect(rows[0]!.textContent).not.toContain('تیار ہو رہا ہے');
  });
});

// ------------------------------------------------------------------------------------------------ QA26-1

type L = DeskBill['lines'][number];
const ln = (id: string, name: string, units: number, base_minor: number, o: Partial<L> = {}): L =>
  ({ order_item_id: id, order_id: 'o1', name, units, base_minor, tax_profile_id: null, tags: [], added_after_close: false, part_of: null, closed_units: 0, returned_units: 0, ...o }) as L;

async function billWith(lines: L[]): Promise<DeskBill> {
  const r = await createFixtureDesk({ now: NOW }).bill({ seating_id: 'seat-T7' });
  if (!r.ok) throw new Error('bill');
  return { ...r.data, identifier: 'T6', lines };
}

/** QA26 T6: 14 lines, Reshmi Kabab ×6 comped by Imran (Rs 0 on the bill) */
const T6: L[] = [
  ln('l1', 'Chicken Karahi · Full', 1, 290_000),
  ln('l2', 'Seekh Kabab ×6', 1, 120_000),
  ln('l3', 'Reshmi Kabab ×6', 1, 0, { tags: ['comp'] }),
  ln('l4', 'Daal Chana', 1, 55_000),
  ln('l5', 'Naan', 4, 20_000),
  ln('l6', 'Roghni Naan', 2, 18_000),
  ln('l7', 'Raita', 2, 24_000),
  ln('l8', 'Salad', 1, 15_000),
  ln('l9', 'Soft drink', 3, 45_000),
  ln('l10', 'Mineral water', 2, 16_000),
  ln('l11', 'Kheer', 2, 40_000),
  ln('l12', 'Chai', 3, 36_000),
  ln('l13', 'Lassi', 2, 40_000),
  ln('l14', 'Gulab Jamun', 2, 30_000),
];
const liveUnits = (lines: L[]) => lines.reduce((a, l) => a + l.units, 0);
const planUnits = (p: SetSplitsPayload) => (p.mode === 'items' ? p.splits.flatMap((s) => s.lines).reduce((a, l) => a + l.units, 0) : 0);

describe('[05 v1.0.91 QA26-1] By items on a bill with a comped line', () => {
  it('QA26 repro (14 lines, one comped, 2 people): the comped line is listed "Free · With person 1"; placing the 13 sends EVERY unit (the comped one too)', async () => {
    const bill = await billWith(T6);
    const sent: SetSplitsPayload[] = [];
    m.render(<SplitSheet bill={bill} busy={false} onCancel={() => undefined} onSplit={(p) => sent.push(p)} />);
    await flush(2);
    const tab = [...m.container.querySelectorAll<HTMLButtonElement>('.dk-seg button')].find((b) => b.textContent === 'By items')!;
    m.click(tab);
    await flush(2);
    const rows = [...m.container.querySelectorAll<HTMLElement>('.tk-sheet .dk-ln')];
    const free = rows.filter((r) => r.hasAttribute('data-split-free'));
    expect(free.map((r) => r.textContent)).toEqual(['Reshmi Kabab ×6FreeWith person 1']);
    expect(free[0]!.querySelectorAll('button').length, 'never a pick').toBe(0);
    const picks = rows.filter((r) => !r.hasAttribute('data-split-free'));
    expect(m.container.querySelector('.tk-sheet .dk-why')!.textContent).toBe(`${picks.length} items not placed yet`);
    picks.forEach((r, i) => m.click(r.querySelectorAll('button')[i % 2]!));
    await flush(2);
    m.click(m.container.querySelector('[data-split-go]'));
    await flush(2);
    expect(sent.length).toBe(1);
    const plan = sent[0]!;
    expect(planUnits(plan), 'every live unit placed once (the hub rule §3.8)').toBe(liveUnits(T6));
    expect(plan.mode === 'items' && plan.splits.find((s) => s.lines.some((l) => l.order_item_id === 'l3'))!.split_no).toBe(1);
  });

  it('a comped part of a split line goes with the person who has its other parts; what is shown is what is sent', async () => {
    const lines = [ln('k1', 'Seekh Kabab', 1, 30_000, { part_of: 'k1' }), ln('k2', 'Seekh Kabab', 1, 30_000, { part_of: 'k1' }), ln('k3', 'Seekh Kabab', 1, 0, { part_of: 'k1', tags: ['comp'] }), ln('d', 'Daal', 1, 50_000)];
    const rows = itemRows(await billWith(lines), 2);
    const free = rows.find((r) => r.free === true)!;
    const anchor = rows.find((r) => r.key === free.with)!;
    expect(anchor.parts.map((x) => x.order_item_id), 'the first paid part of its line').toEqual(['k1']);
    const k2 = rows.find((r) => r.parts.some((x) => x.order_item_id === 'k2'))!;
    const place = placeOf(rows, { [anchor.key]: 2, [k2.key]: 1, [rows.find((r) => r.order_item_id === 'd')!.key]: 1 }, 2);
    expect(place.get(free.key), 'with its other parts').toBe(2);
    expect(placeOf(rows, { [anchor.key]: 1 }, 2).get(free.key), 'it follows a re-pick').toBe(1);
    const plan = itemsPlan(rows, place)!;
    expect(plan).toEqual([
      { split_no: 1, lines: [{ order_item_id: 'k2', units: 1 }, { order_item_id: 'd', units: 1 }] },
      { split_no: 2, lines: [{ order_item_id: 'k1', units: 1 }, { order_item_id: 'k3', units: 1 }] },
    ]);
    expect(itemsPlan(rows, placeOf(rows, {}, 2)), 'nothing sent while a row is not placed').toBeNull();
  });

  it('the whole class: a part-comped line keeps its paid units; a deal\'s parts and an option child ride with their line, whole', async () => {
    const lines = [
      ln('n', 'Naan', 3, 40_000, { tags: ['comp'] }), // 3 naan, 1 comped: Rs 400 for 2 (was skipped whole)
      ln('deal', 'Family deal', 2, 300_000),
      ln('dp1', 'Chicken Karahi', 2, 0, { parent_order_item_id: 'deal' }),
      ln('dp2', 'Naan', 4, 0, { parent_order_item_id: 'deal' }),
      ln('kar', 'Mutton Karahi', 1, 250_000),
      ln('opt', 'Extra raita', 1, 8_000, { parent_order_item_id: 'kar' }),
    ];
    const bill = await billWith(lines);
    const rows = itemRows(bill, 2);
    expect(rows.filter((r) => r.order_item_id === 'n').map((r) => r.units).reduce((a, b) => a + b, 0), 'the naan line is listed, all 3 units').toBe(3);
    expect(rows.some((r) => r.order_item_id === 'n' && r.free === true), 'a part-comped line is not "Free"').toBe(false);
    const deal = rows.filter((r) => r.order_item_id === 'deal');
    expect(deal.map((r) => [r.units, r.parts, r.riders])).toEqual([[2, [{ order_item_id: 'deal', units: 2 }, { order_item_id: 'dp1', units: 2 }, { order_item_id: 'dp2', units: 4 }], ['Chicken Karahi', 'Naan']]]);
    expect(rows.some((r) => r.order_item_id === 'dp1' || r.order_item_id === 'dp2' || r.order_item_id === 'opt'), 'no row of their own').toBe(false);
    const all = Object.fromEntries(rows.map((r, i) => [r.key, (i % 2) + 1]));
    const plan = itemsPlan(rows, placeOf(rows, all, 2))!;
    expect(plan.flatMap((s) => s.lines).reduce((a, l) => a + l.units, 0)).toBe(liveUnits(lines));
    const splitOf = (id: string) => plan.find((s) => s.lines.some((l) => l.order_item_id === id))!.split_no;
    expect([splitOf('dp1'), splitOf('dp2')]).toEqual([splitOf('deal'), splitOf('deal')]);
    expect(splitOf('opt')).toBe(splitOf('kar'));
  });

  it('a refused split (any 4xx) says the hub\'s reason in the open sheet, the line named; the sheet stays', async () => {
    let clock = NOW;
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'none' });
    data.setSplits = async () => ({ ok: false, error: { kind: 'api', status: 422, code: 'BILL_SPLIT_INVALID', details: { reason: 'units_missing', order_item_id: 'nope' } } });
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" subscribeLive={() => () => undefined} />);
    await flush(8);
    m.click([...m.container.querySelectorAll<HTMLElement>('.dk-row')].find((r) => r.querySelector('.dk-id')?.textContent === 'T7'));
    await flush(6);
    clock += 700;
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'S', bubbles: true })));
    await flush(6);
    expect(m.container.querySelector('[data-split-err]')).toBeNull();
    m.click(m.container.querySelector('[data-split-go]'));
    await flush(8);
    expect(m.container.querySelector('.tk-sheet'), 'the sheet stays').not.toBeNull();
    expect(m.container.querySelector('[data-split-err]')?.textContent).toContain('Every item must be in a split');
    // another refusal (409, not a split reason) is said too, never a silent no-op
    data.setSplits = async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'BILL_HAS_PAYMENTS', details: { split_nos: [1] } } });
    m.click(m.container.querySelector('[data-split-go]'));
    await flush(8);
    expect(m.container.querySelector('[data-split-err]')?.textContent ?? '').not.toBe('');
  });
});

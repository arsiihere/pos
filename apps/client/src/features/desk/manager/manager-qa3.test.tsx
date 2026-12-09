import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { createManagerFixture } from '../testing/manager-fake';
import type { DayCheck, ManagerData, TrailRow } from '../data/manager-types';
import { MoneyTrail } from './MoneyTrail';
import { trailRow } from '../data/manager-live';
import { DayClose, type DayCloseProps } from './DayClose';

// 05 v1.0.50 (DESK QA round 3, docs/reviews/05-desk-qa3.md): the manager phone and Manager tools — each test replays
// QA's steps (rows QD-1, QD-8, QD-9, QD-10, QD-12, QD-13; rulings R3-Q1, R3-Q4, R3-Q5).

const PKT = 5 * 3_600_000;
const NOW = Date.UTC(2026, 10, 30, 17, 21); // 10:21 PM PKT

let m: Mounted;
beforeEach(() => {
  m = mount();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
export function typeInto(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}


// ------------------------------------------------------------------ Close the day

const EXITS = { closeShift: true, ownShift: true, bill: true, requests: true, reports: true };
const ok = <T,>(data: T) => ({ ok: true as const, data });
const READY: DayCheck = {
  voids: { count: 0, rows: [] },
  shifts: [],
  diffs: [],
  unbilled: [],
  card: [
    { mode_id: 'card_hbl', name: 'Card · HBL', pos_total_minor: 1_306_900, typed_total_minor: null, difference_minor: null, flagged: false },
    { mode_id: 'card_meezan', name: 'Card · Meezan', pos_total_minor: 1_043_900, typed_total_minor: null, difference_minor: null, flagged: false },
  ],
  verify: { count: 0, amount_minor: 0 },
  fiscal_pending: 0,
  fiscal_not_needed: true,
};
/** a day-close data set whose check the test edits between reads (the hub's state elsewhere) */
function dayData(check: DayCheck) {
  const data = createManagerFixture({ scenario: 'ready' });
  const state = { check, closeAnswer: null as null | { status: number; code: string; details: Record<string, unknown> } };
  data.dayCheck = async () => ok(structuredClone(state.check));
  data.recordCardSettlement = vi.fn(async (p) => {
    const m = state.check.card.find((c) => c.mode_id === p.mode_id)!;
    const difference_minor = p.typed_total_minor - m.pos_total_minor;
    state.check = { ...state.check, card: state.check.card.map((c) => (c.mode_id === p.mode_id ? { ...c, typed_total_minor: p.typed_total_minor, difference_minor } : c)) };
    return ok({ business_date: '2026-11-30', mode_id: m.mode_id, pos_total_minor: m.pos_total_minor, typed_total_minor: p.typed_total_minor, difference_minor, flagged: difference_minor !== 0 });
  });
  data.closeDay = async () => (state.closeAnswer === null ? ok({ business_date: '2026-11-30', opened_at: 0, closed_at: NOW, changed: true }) : { ok: false as const, error: { kind: 'api' as const, ...state.closeAnswer } });
  return { data, state };
}
async function dayClose(data: ManagerData, over: Partial<DayCloseProps> = {}) {
  m.render(<DayClose data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} meName="Imran" exits={EXITS} {...over} />);
  await flush(8);
}
const checks = () => $$('.dk-check').map((c) => [c.className.replace('dk-check dk-check--', ''), c.querySelector('b')!.textContent, c.querySelector('small')?.textContent ?? null]);
const rowOf = (title: string) => checks().find((c) => c[1] === title);
const settled = (c: DayCheck): DayCheck => ({ ...c, card: c.card.map((x) => ({ ...x, typed_total_minor: x.pos_total_minor, difference_minor: 0 })) });



describe('[05 v1.0.50 QD-12, F39, R3-14] the day-close page is live', () => {
  const open = (name: string, id: string) => ({ shift_id: id, staff_name: name, opened_at: NOW - 3_600_000, is_drawer: true, drawer_name: name === 'Sana' ? 'Counter 1' : 'Counter 2' });

  it('both shifts closed elsewhere → "All counted" (not "2 still open"); Sana reopens → "1 still open" (never "All counted" while she is open)', async () => {
    const { data, state } = dayData(settled({ ...READY, shifts: [open('Sana', 'SH-S'), open('Ali', 'SH-A')] }));
    let fire: () => void = () => undefined;
    const live = (cb: () => void) => {
      fire = cb;
      return () => undefined;
    };
    await dayClose(data, { live });
    expect(rowOf('Open shifts')).toEqual(['bad', 'Open shifts', '2 still open — each person counts their drawer']);
    // both close their shifts on their counters
    state.check = { ...state.check, shifts: [] };
    act(() => fire());
    await flush(8);
    expect(rowOf('Open shifts')).toEqual(['ok', 'Open shifts', 'All counted']);
    // Sana opens a shift again
    state.check = { ...state.check, shifts: [open('Sana', 'SH-S2')] };
    act(() => fire());
    await flush(8);
    expect(rowOf('Open shifts')).toEqual(['bad', 'Open shifts', '1 still open — each person counts their drawer']);
  });

  it('after a 409 shift_open, a live frame replaces the hub list with the fresh read', async () => {
    const { data, state } = dayData(settled(READY));
    let fire: () => void = () => undefined;
    state.closeAnswer = { status: 409, code: 'DAY_CLOSE_BLOCKED', details: { reason: 'shift_open', count: 2, shifts: [open('Sana', 'SH-S'), open('Ali', 'SH-A')].map((s) => ({ ...s, at: s.opened_at })) } };
    await dayClose(data, {
      live: (cb) => {
        fire = cb;
        return () => undefined;
      },
    });
    typeInto($('#dk-close-word') as HTMLInputElement, 'CLOSE');
    m.click(m.button('Close day 28 Nov · print day report'));
    await flush(8);
    expect(rowOf('Open shifts')![2]).toBe('2 still open — each person counts their drawer');
    act(() => fire());
    await flush(8);
    expect(rowOf('Open shifts')).toEqual(['ok', 'Open shifts', 'All counted']);
  });
});

describe('[05 v1.0.50 QD-13, R3-11, F45, R3-Q5] no "Z" on screen: the day report number', () => {
  it('Close the day → done: "Day report no. 1 is printing" (QA: "Day report no. Z-0001")', async () => {
    const { data } = dayData(settled(READY));
    data.zOf = async () => ok({ z_no: 1 });
    await dayClose(data);
    typeInto($('#dk-close-word') as HTMLInputElement, 'CLOSE');
    m.click(m.button('Close day 28 Nov · print day report'));
    await flush(10);
    expect(m.container.textContent).toContain('Day report DR-0001 is printing.'); // ⚠️ 05 v1.0.54 R5-53: the number on the done screen
    expect(m.container.textContent).not.toContain('Day report no.');
    expect(m.container.textContent).not.toMatch(/\bZ-?\d/);
  });

  it('[R3-25] after the close the screen tells its route the day closed (the header leaves "Day 30 Nov · open")', async () => {
    const { data } = dayData(settled(READY));
    const onClosed = vi.fn();
    await dayClose(data, { onClosed });
    typeInto($('#dk-close-word') as HTMLInputElement, 'CLOSE');
    m.click(m.button('Close day 28 Nov · print day report'));
    await flush(10);
    expect(onClosed).toHaveBeenCalledWith('2026-11-30');
  });
});

// ------------------------------------------------------------------ Today so far


// ------------------------------------------------------------------ Money trail

describe('[05 v1.0.50 QD-13, R3-21] Money trail: the advance row names its recipient; By person sums each row once, signed', () => {
  const row = (over: Partial<TrailRow> & Pick<TrailRow, 'id' | 'kind'>): TrailRow => ({ at: NOW, bill_id: null, bill: null, amount_minor: null, reason: '', asked: { name: 'Sana', device: 'Counter 1' }, approved: null, ...over });

  it('Imran’s advance of Rs 2,000 to Arsalan: "Advances · To Arsalan · Rs 2,000" (QA: "Advances — Rs 2,000"); Sana’s service charge on + off + on = Rs 530 (QA: Rs 1,590)', async () => {
    const data = createManagerFixture();
    data.moneyTrail = async () =>
      ok([
        row({ id: 'A', kind: 'advance', amount_minor: 200_000, to: 'Arsalan', asked: { name: 'Imran', device: 'Imran phone' } }),
        row({ id: 'S1', kind: 'service', bill: 'T12', amount_minor: 53_000, on: true }),
        row({ id: 'S2', kind: 'service', bill: 'T12', amount_minor: 53_000, on: false }),
        row({ id: 'S3', kind: 'service', bill: 'T12', amount_minor: 53_000, on: true }),
      ]);
    data.moneyFlags = async () => ok([]);
    m.render(<MoneyTrail data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    const adv = $$('.dk-tbl tbody tr')[0]!;
    expect(adv.querySelectorAll('td')[2]!.textContent).toBe('To Arsalan');
    const by = $$('.dk-side .dk-kv').map((k) => k.textContent);
    // ⚠️ 05 v1.0.65 QA10-18 (R10-18): per kind under the name; the service charge still nets on + off + on
    expect(by).toEqual(['Sana· 3', 'Service chargeRs 530', 'Imran· 1', 'AdvancesRs 2,000']);
  });
});

// ⚠️ 05 v1.0.76 QA17-14 (MINOR, lead ruling): a comp and its undo are a pair — the undo reads "Comp removed" and takes
// the money back (−Rs 120), on the row and in By person (QA: two "Free item T2 Rs 120" rows, Nadia "Free item Rs 120")
describe('[05 v1.0.76 QA17-14] Money trail: the comp and its undo (Comp removed) net out', () => {
  it('Bilal comps a Raita Rs 120 on T2, Nadia charges it again → "Free item Rs 120" + "Comp removed −Rs 120"; By person signed', async () => {
    const data = createManagerFixture();
    const base = { at: NOW, bill_id: 'B2', bill: 'T2', amount_minor: 12_000, approved: null };
    data.moneyTrail = async () =>
      ok([
        { ...base, id: 'C1', kind: 'free', item: 'L-RAITA', reason: '', asked: { name: 'Bilal', device: 'Tablet 2' } },
        { ...base, id: 'C2', kind: 'free', item: 'L-RAITA', on: false, reason: '', asked: { name: 'Nadia', device: 'Counter 1' } },
      ]);
    data.moneyFlags = async () => ok([]);
    m.render(<MoneyTrail data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    const cells = $$('.dk-tbl tbody tr').map((tr) => [...tr.querySelectorAll('td')].slice(1, 4).map((td) => td.textContent));
    expect(cells).toEqual([
      ['Free item', 'T2', 'Rs 120'],
      ['Comp removed', 'T2', '−Rs 120'],
    ]);
    // ⚠️ 05 v1.0.79 QA18-10 (lead ruling; was "Bilal Rs 120 · Nadia −Rs 120"): By person nets the comp and its undo
    // under who gave the comp
    expect($$('.dk-side .dk-kv').map((k) => k.textContent)).toEqual(['Bilal· 2', 'Free itemRs 0']);
  });

  it('[05 v1.0.79 QA18-10] QA18\'s T6: Zain\'s Chai comped, Sana\'s undo from Counter 1 → By person "Zain · Free item Rs 0", no "Sana −Rs 110"; another comp on another line stays apart', async () => {
    const data = createManagerFixture();
    const base = { at: NOW, bill_id: 'B6', bill: 'T6', amount_minor: 11_000, approved: { name: 'Imran', device: null } };
    data.moneyTrail = async () =>
      ok([
        { ...base, id: 'U1', kind: 'free', item: 'L-CHAI', on: false, reason: '', asked: { name: 'Sana', device: 'Counter 1' } },
        { ...base, id: 'K1', kind: 'free', item: 'L-CHAI', reason: '', asked: { name: 'Zain', device: 'Tablet 1' } },
        { ...base, id: 'K2', kind: 'free', item: 'L-NAAN', amount_minor: 4_000, reason: '', asked: { name: 'Sana', device: 'Counter 1' } },
      ]);
    data.moneyFlags = async () => ok([]);
    m.render(<MoneyTrail data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    expect($$('.dk-side .dk-kv').map((k) => k.textContent)).toEqual(['Zain· 2', 'Free itemRs 0', 'Sana· 1', 'Free itemRs 40']);
    // the row keeps who asked the undo and where (Counter 1; the hub names the requesting device, QA18-10)
    expect($$('.dk-tbl tbody tr')[0]!.textContent).toContain('Counter 1');
  });

  it('the hub\'s comp_removed audit row is that undo (on: false)', () => {
    const r = trailRow({ event_id: 'E1', action: 'comp_removed', recorded_at: NOW, subject_type: 'bill', subject_id: 'B2', amount_minor: 12_000, reason: 'comped_by_mistake', actor_name: 'Nadia', actor_staff_id: 'S-N', approver_staff_id: null, detail_json: '{"order_item_id":"L-RAITA"}', bill_identifier: 'T2' } as unknown as Parameters<typeof trailRow>[0]);
    expect(r).toMatchObject({ kind: 'free', on: false, amount_minor: 12_000, item: 'L-RAITA' }); // ⚠️ 05 v1.0.79 QA18-10: + its line
  });
});

describe('[05 v1.0.68 QA11 NIT] Money trail By person: a cash drop is "Cash to safe", never the code "drop"', () => {
  it('Sana’s Rs 7,524 to the safe reads "Cash to safe Rs 7,524" under her name', async () => {
    const data = createManagerFixture();
    data.moneyTrail = async () => ok([{ id: 'D1', kind: 'drop', at: NOW, bill_id: null, bill: null, amount_minor: 752_400, reason: '', asked: { name: 'Sana', device: 'Counter 1' }, approved: null }]);
    data.moneyFlags = async () => ok([]);
    m.render(<MoneyTrail data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    expect($$('.dk-side .dk-kv').map((k) => k.textContent)).toEqual(['Sana· 1', 'Cash to safeRs 7,524']);
  });
});

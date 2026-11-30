import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { createManagerFixture } from '../testing/manager-fake';
import type { DayCheck, ManagerData, TrailRow } from '../data/manager-types';
import { MoneyTrail } from './MoneyTrail';
import { DayClose, type DayCloseProps } from './DayClose';
import { ManagerHome } from './ManagerHome';
import { TodaySoFar } from './TodaySoFar';

// 05 v1.0.50 (DESK QA round 3, docs/reviews/05-desk-qa3.md): the manager phone and Manager tools — each test replays
// QA's steps (rows QD-1, QD-8, QD-9, QD-10, QD-12, QD-13; rulings R3-Q1, R3-Q4, R3-Q5).

const PKT = 5 * 3_600_000;
const NOW = Date.UTC(2026, 10, 30, 17, 21); // 10:21 PM PKT
const ALL = { today: true, trail: true, shifts: true, days: true, verify: true, audit: true, devices: false, test: false, close: true };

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

describe('[05 v1.0.50 QD-1, R3-1, R3-Q1 (1)] Manager tools → Card machines → Release asks to confirm with a reason', () => {
  const held = { bill_ref: { bill_id: 'B-T7' }, identifier: 'T7', device_name: 'Counter 2', by_staff_name: 'Ali', since: NOW - 3 * 60_000 };
  function managerData() {
    const data: ManagerData & { calls: unknown[] } = createManagerFixture();
    let lock: typeof held | null = held;
    const released: unknown[] = [];
    data.cardMachines = async () => ({ ok: true, data: [{ machine_id: 'm-c2', name: 'Counter 2 machine', held: lock }] });
    data.releaseCardMachine = vi.fn(async (ref, why) => {
      released.push({ ref, why });
      lock = null;
      return { ok: true as const, data: {} };
    });
    return { data, released };
  }
  async function home(data: ManagerData) {
    m.render(<ManagerHome data={data} online now={() => NOW} utcOffsetMs={PKT} requests={[]} can={ALL} dayOpen="open" onNavigate={() => undefined} release />);
    await flush(10);
  }

  it('C2 puts T7 on its machine → phone taps Release: nothing is sent yet; a confirm asks why (counter dead / customer left / wrong machine / other)', async () => {
    const { data, released } = managerData();
    await home(data);
    m.click(m.button('Release', $('[data-machine="m-c2"]')!));
    await flush(4);
    expect(released).toEqual([]); // one tap never releases (QA: one tap, no confirm)
    const dlg = $('[data-release]')!;
    expect(dlg).not.toBeNull();
    expect(dlg.querySelector('h2')!.textContent).toBe('Release Counter 2 machine?');
    expect(dlg.textContent).toContain('T7 · Counter 2 · Ali');
    expect($$('[data-release] .dk-reasons button').map((b) => b.textContent)).toEqual(['The counter is dead', 'The customer left', 'Wrong machine picked', 'Other']);
    // no reason → the Release button is off
    const go = m.button('Release', dlg);
    expect(go.getAttribute('aria-disabled')).toBe('true');
    m.click(go);
    await flush(2);
    expect(released).toEqual([]);
    m.click(m.button('The counter is dead', dlg));
    m.click(m.button('Release', dlg));
    await flush(10);
    expect(released).toEqual([{ ref: { bill_id: 'B-T7' }, why: { reason_code: 'counter_dead' } }]);
    expect($('[data-release]')).toBeNull();
    expect($('[data-machine="m-c2"]')!.textContent).toContain('Free');
  });

  it('"Other" needs a note; the note is sent with the reason; Cancel sends nothing', async () => {
    const { data, released } = managerData();
    await home(data);
    m.click(m.button('Release', $('[data-machine="m-c2"]')!));
    await flush(4);
    m.click(m.button('Cancel', $('[data-release]')!));
    await flush(2);
    expect($('[data-release]')).toBeNull();
    expect(released).toEqual([]);
    m.click(m.button('Release', $('[data-machine="m-c2"]')!));
    await flush(4);
    const dlg = $('[data-release]')!;
    m.click(m.button('Other', dlg));
    expect(m.button('Write why first', dlg).getAttribute('aria-disabled')).toBe('true');
    typeInto(dlg.querySelector('input')!, 'card reader froze');
    m.click(m.button('Release', dlg));
    await flush(10);
    expect(released).toEqual([{ ref: { bill_id: 'B-T7' }, why: { reason_code: 'other', note: 'card reader froze' } }]);
  });
});

// ------------------------------------------------------------------ Close the day

const EXITS = { closeShift: true, ownShift: true, bill: true, requests: true, reports: true };
const ok = <T,>(data: T) => ({ ok: true as const, data });
const READY: DayCheck = {
  voids: { count: 0, rows: [] },
  shifts: [],
  diffs: [],
  unbilled: [],
  card: [
    { machine_id: 'm-c1', name: 'Counter 1 machine', pos_total_minor: 1_306_900, machine_total_minor: null, difference_minor: null, flagged: false },
    { machine_id: 'm-c2', name: 'Counter 2 machine', pos_total_minor: 1_043_900, machine_total_minor: null, difference_minor: null, flagged: false },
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
    const m = state.check.card.find((c) => c.machine_id === p.machine_id)!;
    const difference_minor = p.machine_total_minor - m.pos_total_minor;
    state.check = { ...state.check, card: state.check.card.map((c) => (c.machine_id === p.machine_id ? { ...c, machine_total_minor: p.machine_total_minor, difference_minor } : c)) };
    return ok({ business_date: '2026-11-30', machine_id: m.machine_id, pos_total_minor: m.pos_total_minor, machine_total_minor: p.machine_total_minor, difference_minor, flagged: difference_minor !== 0 });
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
const settled = (c: DayCheck): DayCheck => ({ ...c, card: c.card.map((x) => ({ ...x, machine_total_minor: x.pos_total_minor, difference_minor: 0 })) });

describe('[05 v1.0.50 QD-8, R3-8, R3-Q1 (6)] open customer refunds are on the day-close checklist and block the close', () => {
  const refunds = [
    { alert_id: 'AL-T7', identifier: 'T7', amount_minor: 580_700, raised_at: NOW - 30 * 60_000 },
    { alert_id: 'AL-LEB', identifier: 'LEB 118', amount_minor: 108_200, raised_at: NOW - 20 * 60_000 },
  ];

  it('QA left the T7 and LEB 118 "card charged on a paid bill: refund" requests open → close the day: listed in red, Close stays off', async () => {
    const { data } = dayData(settled({ ...READY, refunds }));
    await dayClose(data);
    expect(rowOf('Customer refunds')).toEqual(['bad', 'Customer refunds', '2 card charges on paid bills to refund']);
    const lines = $$('[data-refund]');
    expect(lines.map((l) => l.getAttribute('data-refund'))).toEqual(['AL-T7', 'AL-LEB']);
    expect(lines[0]!.textContent).toContain('T7 · Rs 5,807 · 9:51 PM');
    expect(lines[1]!.textContent).toContain('LEB 118 · Rs 1,082');
    expect(m.button('Close the day · 1 to fix').getAttribute('aria-disabled')).toBe('true');
  });

  it('"Refund" opens the request; "Mark refunded" answers it accept (recorded with who) and the list reads again', async () => {
    const { data, state } = dayData(settled({ ...READY, refunds }));
    const nav = vi.fn();
    const answer = vi.fn(async (id: string) => {
      state.check = { ...state.check, refunds: (state.check.refunds ?? []).filter((r) => r.alert_id !== id) };
      return null;
    });
    await dayClose(data, { onNavigate: nav, answer });
    m.click(m.button('Refund', $('[data-refund="AL-T7"]')!));
    expect(nav).toHaveBeenLastCalledWith('/inbox?focus=alert:AL-T7');
    m.click(m.button('Mark refunded', $('[data-refund="AL-T7"]')!));
    await flush(8);
    expect(answer).toHaveBeenCalledWith('AL-T7');
    expect($$('[data-refund]').map((l) => l.getAttribute('data-refund'))).toEqual(['AL-LEB']);
    m.click(m.button('Mark refunded', $('[data-refund="AL-LEB"]')!));
    await flush(8);
    expect(rowOf('Customer refunds')).toEqual(['ok', 'Customer refunds', 'None open']);
  });

  it('a 409 DAY_CLOSE_BLOCKED refunds_open (the read did not list them) shows them', async () => {
    const { data, state } = dayData(settled(READY));
    state.closeAnswer = { status: 409, code: 'DAY_CLOSE_BLOCKED', details: { reason: 'refunds_open', items: refunds.map(({ alert_id, identifier, amount_minor }) => ({ alert_id, identifier, amount_minor })) } };
    await dayClose(data);
    typeInto($('#dk-close-word') as HTMLInputElement, 'CLOSE');
    m.click(m.button('Close day 28 Nov · print day report'));
    await flush(8);
    expect(rowOf('Customer refunds')).toEqual(['bad', 'Customer refunds', '2 card charges on paid bills to refund']);
    expect($$('[data-refund]').map((l) => l.getAttribute('data-refund'))).toEqual(['AL-T7', 'AL-LEB']);
  });
});

describe('[05 v1.0.50 QD-10, R3-10] card settlement saves on blur / Tab, has a Save button, and turns green when it matches', () => {
  it('QA typed the exact machine totals 13069 / 10439 + Tab: each saves, the row goes green, Close turns on', async () => {
    const { data } = dayData(READY);
    await dayClose(data);
    expect(rowOf('Card machine settlement')![0]).toBe('bad');
    const box = (name: string) => m.container.querySelector<HTMLInputElement>(`input[aria-label="${name} · Machine total"]`)!;
    const c1 = box('Counter 1 machine');
    typeInto(c1, '13069');
    // a match shows at once, before it is saved
    expect(c1.closest('.dk-sub')!.querySelector('[data-match]')!.textContent).toBe('Matches');
    act(() => void c1.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    await flush(8);
    expect(data.recordCardSettlement).toHaveBeenCalledWith({ machine_id: 'm-c1', machine_total_minor: 1_306_900 });
    const c2 = box('Counter 2 machine');
    typeInto(c2, '10439');
    act(() => void c2.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    await flush(8);
    expect(data.recordCardSettlement).toHaveBeenCalledTimes(2);
    expect(rowOf('Card machine settlement')![0]).toBe('ok');
    expect($('#dk-close-word')).not.toBeNull();
  });

  it('the Save button saves; a difference waits for its reason (blur does not send it without one)', async () => {
    const { data } = dayData(READY);
    await dayClose(data);
    const c1 = m.container.querySelector<HTMLInputElement>('input[aria-label="Counter 1 machine · Machine total"]')!;
    typeInto(c1, '13000');
    act(() => void c1.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    await flush(4);
    expect(data.recordCardSettlement).not.toHaveBeenCalled();
    const sub = c1.closest('.dk-sub') as HTMLElement;
    m.click(m.button('Save', sub));
    await flush(4);
    expect(data.recordCardSettlement).not.toHaveBeenCalled();
    expect(sub.textContent).toContain('Write why first');
    typeInto(sub.querySelector<HTMLInputElement>('.dk-u3-note')!, 'tip added on the machine');
    m.click(m.button('Save', sub));
    await flush(8);
    expect(data.recordCardSettlement).toHaveBeenCalledWith({ machine_id: 'm-c1', machine_total_minor: 1_300_000, note: 'tip added on the machine' });
  });
});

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
    expect(m.container.textContent).toContain('Day report no. 1 is printing.');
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

describe('[05 v1.0.50 QD-9, R3-9, F10] Today so far: Card is card-class only, each wallet its own line, unverified marked "to verify"', () => {
  it('card 13,973 and wallets 9,518 (JazzCash 4,518 not verified): Card Rs 13,973; JazzCash "Rs 4,518 to verify"', async () => {
    const data = createManagerFixture();
    const base = await data.today();
    if (!base.ok) throw new Error('today');
    data.today = async () =>
      ok({
        ...base.data,
        card_minor: 1_397_300,
        by_mode: [
          { mode_name: 'Cash', kind: 'cash' as const, net_minor: 2_000_000, change_minor: 0, count: null },
          { mode_name: 'Card', kind: 'card' as const, net_minor: 1_397_300, change_minor: 0, count: null },
          { mode_name: 'Easypaisa', kind: 'other' as const, net_minor: 500_000, change_minor: 0, count: null, to_verify_minor: 0 },
          { mode_name: 'JazzCash', kind: 'other' as const, net_minor: 451_800, change_minor: 0, count: null, to_verify_minor: 451_800 },
        ],
      });
    m.render(<TodaySoFar data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    const rows = $$('.dk-card')[0]!.querySelectorAll('.dk-kv');
    expect([...rows].map((r) => r.textContent)).toEqual(['CashRs 20,000', 'CardRs 13,973', 'EasypaisaRs 5,000', 'JazzCashRs 4,518 to verifyRs 4,518', 'TotalRs 43,491']);
  });
});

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
    expect(by).toContain('Sana· 3Rs 530');
    expect(by).toContain('Imran· 1Rs 2,000');
  });
});

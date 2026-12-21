import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, type DeskScreenProps } from './DeskScreen';
import { createFixtureDesk, type FixtureOptions, type FixtureScenario } from './testing/desk-fake';
import { createFlowsFixture, type FlowsScenario } from './testing/flows-fake';
import { burstOver } from './testing/live-burst';

/** ⚠️ 05 v1.0.54 QA5-40 (R5-40): no round-down preset — R opens the sheet, a Rs 100 discount is asked with a reason */
async function askDiscount(container: HTMLElement): Promise<void> {
  const input = container.querySelector<HTMLInputElement>('.tk-sheet .dk-in input')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '100');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush(2);
  act(() => container.querySelector<HTMLElement>('.tk-sheet .dk-reasons button')!.click());
  await flush(2);
  act(() => container.querySelector<HTMLElement>('[data-disc-ask]')!.click());
}

// 05 v1.0.47 QA-20 – QA-29 (desk part): the hostile Chrome QA round 1 findings on the cash desk
// (docs/reviews/05-desk-qa1.md), each test the report's steps on the PHASE 1 fixture adapter.

const NOW = Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT
const PKT = 5 * 3_600_000;

let m: Mounted;
let clock = NOW;
beforeEach(() => {
  m = mount();
  clock = NOW;
  try {
    localStorage.clear();
  } catch {
    /* no storage */
  }
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

async function desk(scenario: FixtureScenario = 'normal', over: Partial<DeskScreenProps> = {}, fx: FixtureOptions = {}) {
  const data = createFixtureDesk({ scenario, now: NOW, ...fx });
  m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" {...over} />);
  await flush(8);
  return data;
}
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const press = async (key: string, target: EventTarget = window) => {
  act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
  await flush(6);
};
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(6);
  clock += 700; // past the 600 ms key lock
};
const adds = (data: ReturnType<typeof createFixtureDesk>) => data.sent().filter((x) => x.type === 'AddPayment').map((x) => x.payload as Record<string, unknown>);

// ⚠️ 05 v1.0.50 S1 (replaces QA-20 "a card payment sends the device's card machine", the machine picker and its refusal
// re-read): card machines are not a product concept. Card → code → Paid; several card methods are picked like wallets.
const MEEZAN = { mode_id: 'card_meezan', name: 'Card · Meezan', kind: 'card' as const, payment_class: 'digital' as const, wallet: null, reference_required: true, reference_pattern: '^[0-9]{8}$', tax_rate_bp: 500, tax_set: true, qr: null };
describe('[05 v1.0.50 S1] Card → code → Paid; several card methods, each with its own code rule', () => {
  it('[05 v1.0.50 S1] one card method: no picker, no machine; AddPayment carries the card mode and the code only', async () => {
    const data = await desk('normal');
    await open('T7');
    await press('*');
    expect($('.dk-machines')).toBeNull();
    expect($('[data-card-methods]')).toBeNull();
    expect($('.dk-lane')).toBeNull();
    for (const k of 'QA1234') await press(k);
    await press('Enter');
    await flush(10);
    expect(adds(data)).toHaveLength(1);
    expect(adds(data)[0]).toMatchObject({ mode_id: 'card', reference: 'QA1234' });
    expect(adds(data)[0]).not.toHaveProperty('card_machine_id');
    expect(data.sent().map((x) => x.type)).not.toContain('StartCardPayment');
    expect($('.dk-done')).not.toBeNull();
  });

  it('[05 v1.0.50 S1] several card methods pay with their own pattern: "Card · Meezan" takes an 8-digit code, refuses the 6-character one', async () => {
    const data = await desk('normal', {}, { cardMethods: [MEEZAN] });
    await open('T7');
    await press('*');
    expect($$('[data-card-methods] button').map((b) => b.textContent)).toEqual(['Card', 'Card · Meezan']);
    // ⚠️ 05 v1.0.52 QA4-14 (R4-14): none pre-selected with several card methods — the cashier picks the bank
    expect($('[data-card-methods] button.is-sel')).toBeNull();
    m.click($$('[data-card-methods] button')[1]);
    await flush(4);
    expect($('[data-card-methods] button.is-sel')!.textContent).toBe('Card · Meezan');
    for (const k of 'QA1234') await press(k);
    expect($('.dk-ref--err')).not.toBeNull();
    expect($('.dk-pay')!.textContent).toContain('This code does not match the Card · Meezan rule');
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    for (let i = 0; i < 6; i++) await press('Backspace');
    for (const k of '12345678') await press(k);
    expect($('.dk-ref--err')).toBeNull();
    await press('Enter');
    await flush(10);
    expect(adds(data)).toHaveLength(1);
    expect(adds(data)[0]).toMatchObject({ mode_id: 'card_meezan', reference: '12345678' });
    expect($('.dk-done')).not.toBeNull();
  });

  it('[05 v1.0.50 S1] no "card on the machine": Card declined → back to "How are they paying?", nothing sent; a reload never asks "Was the card charged?"', async () => {
    const data = await desk('normal');
    // ⚠️ 05 v1.0.55 QA5-8 (R5-8): T2 has a void waiting — no payment starts there; T7 does
    await open('T7');
    await press('*');
    m.click(m.button('Card declined'));
    m.click($$('.tk-dlg__acts button')[0]);
    await flush(8);
    expect($('.dk-q')!.textContent).toBe('How are they paying?');
    expect(data.sent().map((x) => x.type).filter((t) => /Card/.test(t))).toEqual([]);
    await open('T7');
    expect($('.tk-dlg')).toBeNull();
    expect(m.container.textContent).not.toContain('Was the card charged?');
  });
});

async function flowsDesk(flows: FlowsScenario, over: Partial<DeskScreenProps> = {}) {
  const data = createFlowsFixture({ scenario: 'normal', now: clock, flows });
  m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" {...over} />);
  await flush(8);
  return data;
}

describe('[05 v1.0.47 QA-2, F37] a reopened bill whose due is Rs 0 closes with CloseSplit', () => {
  it('return given back → reopen → due Rs 0 → Cash → Exact → Paid closes it; no AddPayment of 0', async () => {
    const data = await flowsDesk('returned_reopened');
    await open('T7');
    expect($('.dk-bh__m')!.textContent).toContain('Reopened');
    await press('/');
    expect($('.dk-due .money')!.textContent).toBe('Rs 0');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    m.click($('.dk-paid'));
    await flush(12);
    expect(data.sent().filter((x) => x.type === 'AddPayment')).toEqual([]);
    expect(data.sent().filter((x) => x.type === 'CloseSplit').map((x) => x.payload)).toEqual([{ bill_ref: { bill_id: 'bill-seat-T7' }, split_no: 1, expected_total_minor: 494_200 }]);
    expect($('.dk-pay .tk-banner--danger')).toBeNull();
    expect($('.dk-done__hero')!.textContent).toContain('Paid · Rs 4,942'); // ⚠️ 05 v1.0.59 QA7-10 (R7-21): the bill's total, never this part's Rs 0
    expect($$('.dk-row .dk-id').map((x) => x.textContent)).not.toContain('T7');
  });
});

describe('[05 v1.0.47 QA-21, F2] tiles, "Say this amount" and the total show the figure the hub sends — the figure sent', () => {
  /** the bill view with the hub's per-mode totals replaced (R-Q1: whole rupees; an older hub: paisa) */
  const withTotals = (data: ReturnType<typeof createFixtureDesk>, id: string, totals: Record<string, number>) => {
    const real = data.bill.bind(data);
    const fix = <T,>(r: T): T => {
      const x = r as unknown as { ok: boolean; data: { identifier: string; totals_by_mode: Array<{ mode_id: string; total_minor: number }> } };
      if (x.ok && x.data.identifier === id) x.data.totals_by_mode = x.data.totals_by_mode.map((t) => (totals[t.mode_id] !== undefined ? { ...t, total_minor: totals[t.mode_id]! } : t));
      return r;
    };
    data.bill = async (ref) => fix(await real(ref));
    const realAdd = data.addPayment.bind(data);
    // the fixture holds the amount to its own due: accept the hub figure this test set
    data.addPayment = async (p) => realAdd({ ...p, expected_due_minor: p.mode_id in totals ? -1 : p.expected_due_minor }).then((r) => (r.ok || totals[p.mode_id] === undefined ? r : { ok: true as const, data: { bill_id: 'x', payment_id: 'p', split_no: 1, totals: { as_paid: { subtotal_minor: 0, discount_minor: 0, service_charge_minor: 0, taxes: [], rounding_minor: 0, total_minor: p.amount_minor } }, balance_minor: 0, card_due_minor: 0, cash_due_minor: 0, card_refund_due_minor: 0, cash_refund_due_minor: 0, rounding_minor: 0, change_due_minor: 0 } }));
  };

  it('T2 by card: the hub’s whole-rupee Rs 3,812 on the tile, To pay and the total; AddPayment sends 381,200', async () => {
    const data = createFixtureDesk({ now: NOW });
    withTotals(data, 'T7', { card: 381_200, easypaisa: 381_200, jazzcash: 381_200, bank_raast: 381_200, cash: 421_100 });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    expect($$('.dk-method').map((b) => b.querySelector('.money')!.textContent)).toEqual(['Rs 4,211', 'Rs 3,812', 'Rs 3,812']);
    await press('*');
    expect($('.dk-due .money')!.textContent).toBe('Rs 3,812');
    expect($('.dk-tot__r--big .money')!.textContent).toBe('Rs 3,812');
    for (const k of 'QA1234') await press(k);
    await press('Enter');
    await flush(10);
    expect(adds(data).at(-1)).toMatchObject({ amount_minor: 381_200 });
  });

  // ⚠️ 05 v1.0.54 R5-17 (QA5) supersedes the paisa display: screens show whole rupees; the amount sent stays the hub's
  it('a hub that still sends paisa (3,811.50): the screen shows whole rupees (Rs 3,812); AddPayment still sends the hub\'s 381,150', async () => {
    const data = createFixtureDesk({ now: NOW });
    withTotals(data, 'T7', { card: 381_150, easypaisa: 381_150, jazzcash: 381_150, bank_raast: 381_150 });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    await press('*');
    expect($$('.dk-method')[1]!.querySelector('.money')!.textContent).toBe('Rs 3,812');
    expect($('.dk-due .money')!.textContent).toBe('Rs 3,812');
    for (const k of 'QA1234') await press(k);
    await press('Enter');
    await flush(10);
    expect(adds(data).at(-1)).toMatchObject({ amount_minor: 381_150 });
  });
});

describe('[05 v1.0.47 QA-22, F10] "Card · my shift" is card-class modes only; wallets are their own line, unverified marked', () => {
  it('Sana’s shift: card 5,691 (not 13,125 with the wallets); wallets 7,434 with "5 to verify"', async () => {
    const data = createFixtureDesk({ now: NOW });
    const real = data.shift.bind(data);
    data.shift = async () => {
      const r = await real();
      if (!r.ok) return r;
      const take = (mode_id: string, name: string, cls: 'cash' | 'digital', amt: number | null, n: number) => ({ mode_id, mode_name: name, payment_class: cls, in_minor: amt, out_minor: amt === null ? null : 0, change_minor: amt === null ? null : 0, payments_count: n, by: [] });
      r.data.takings = [take('cash', 'Cash', 'cash', null, 9), take('card', 'Card', 'digital', 569_100, 3), take('easypaisa', 'Easypaisa', 'digital', 576_200, 4), take('jazzcash', 'JazzCash', 'digital', 167_200, 1)];
      r.data.unverified = { count: 5, amount_minor: 717_200 };
      return r;
    };
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    const cells = $$('.dk-take > div').map((c) => c.textContent);
    expect(cells[0]).toBe('Card · my shiftRs 5,691');
    expect(cells[1]).toBe('Wallets · my shiftRs 7,434Rs 7,172 to verify (5)');
    expect($('.dk-take')!.textContent).not.toContain('13,125');
  });
});

// ⚠️ 05 v1.0.50 S1: QA-23 (F13, the card on the machine lives on the hub; "Was the card charged?" after a reload) is
// removed with the card machines — "[05 v1.0.50 S1] Card → code → Paid" above pins that nothing of it is left.

describe('[05 v1.0.47 QA-27, F35] with focus in a text input keys type into it; hotkeys only with no input focused', () => {
  it('T11 open, the QA types `x7#@!ZZq 99999 ;DROP` + Enter into the search: it shows that text, no Discount dialog', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'none' });
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T11');
    for (const k of 'x7#@!ZZq 99999 ;DROP') {
      await press(k);
      clock += 200;
      await flush(2);
    }
    await press('Enter');
    // the last P was held a moment for a scan; Enter gives it back to the search first
    expect(($('[data-q]') as HTMLInputElement).value).toBe('x7#@!ZZq 99999 ;DROP');
    expect($('.tk-sheet')).toBeNull();
    expect($('.dk-bh h1')!.textContent).toBe('Table 11');
  });

  it('a key typed into a real text field never reaches the desk (no search, no hotkey)', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'none' });
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T11');
    const field = document.createElement('input');
    document.body.appendChild(field);
    field.focus();
    for (const k of 'r7s') await press(k, field);
    expect($('.tk-sheet')).toBeNull();
    expect(($('[data-q]') as HTMLInputElement).value).toBe('');
    field.remove();
    // nothing focused: the hotkey works
    await press('s');
    expect($('.tk-sheet')).not.toBeNull();
  });
});

describe('[05 v1.0.47 QA-26, F34] "Part cash, part card" opens the mixed-pay panel: an amount for the first method, the rest by the second', () => {
  const padType = async (digits: string) => {
    for (const d of digits) {
      m.click($$('.dk-mixed .dk-pad button').find((b) => b.textContent === d));
      await flush(2);
    }
  };

  it('T7 (cash 6,624 · card 5,996): Rs 4,000 cash first, then the rest by card; the bill closes on the second', async () => {
    const data = await desk();
    await open('T7');
    m.click(m.button('Part cash, part card'));
    await flush(4);
    expect($('.dk-mixed')).not.toBeNull();
    expect($('.dk-mixed [data-first] .is-sel')!.textContent).toBe('Cash');
    expect($('.dk-mixed [data-then] .is-sel')!.textContent).toBe('Card');
    expect($('.dk-mixed [data-next]')!.getAttribute('aria-disabled')).toBe('true');
    await padType('4000');
    expect($('.dk-mixed .dk-due .money')!.textContent).toBe('Rs 4,000');
    expect($('.dk-mixed [data-next]')!.textContent).toBe('Take Rs 4,000 by cash first');
    m.click($('.dk-mixed [data-next]'));
    await flush(6);
    // the first part: the cash panel at Rs 4,000
    expect($('.dk-method.is-sel')!.textContent).toContain('Cash');
    expect($('.dk-due .money')!.textContent).toBe('Rs 4,000');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    expect($('.dk-paid')!.textContent).toContain('Paid Rs 4,000 · then the rest by card');
    m.click($('.dk-paid'));
    await flush(12);
    // ⚠️ 05 v1.0.50 S2: Cash starts paying (StartPaying: the hold) before the money; S1: no StartCardPayment
    expect(data.sent().map((x) => x.type)).toEqual(['StartPaying', 'AddPayment']);
    expect(adds(data)[0]).toMatchObject({ mode_id: 'cash', amount_minor: 400_000, expected_due_minor: 662_400, tendered_minor: 400_000 });
    // the rest by card: the card panel at the hub's card due of what is left
    expect($('.dk-method.is-sel')!.textContent).toContain('Card');
    expect($('.dk-due .money')!.textContent).toBe('Rs 1,996');
    for (const k of 'QA1234') await press(k);
    await press('Enter');
    await flush(12);
    expect(adds(data)[1]).toMatchObject({ mode_id: 'card', amount_minor: 199_600 });
    // ⚠️ 05 v1.0.50 S2: the hold starts with the first method and ends with Paid; S1: no StartCardPayment
    expect(data.sent().map((x) => x.type)).toEqual(['StartPaying', 'AddPayment', 'AddPayment', 'CloseSplit', 'StopPaying']);
    expect($('.dk-done')).not.toBeNull();
  });

  it('an amount not under the first method’s due cannot go on (that is not a part)', async () => {
    await desk();
    await open('T7');
    m.click(m.button('Part cash, part card'));
    await flush(4);
    await padType('6624');
    expect($('.dk-mixed [data-next]')!.getAttribute('aria-disabled')).toBe('true');
    m.click(m.button('Back'));
    await flush(4);
    expect($('.dk-mixed')).toBeNull();
    expect($('.dk-q')!.textContent).toBe('How are they paying?');
  });
});

describe('[05 v1.0.47 QA-24, F21] while a void waits the desk shows the bill as it stands (the dine-in panel the same)', () => {
  it('T2 with a void waiting: the row, the cash tile and the total are one figure; the line is marked, not struck', async () => {
    await desk();
    const row = $$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T2')!;
    expect(row.querySelector('.dk-row__r .money')!.textContent).toBe('Rs 4,280');
    await open('T2');
    expect($$('.dk-method')[0]!.querySelector('.money')!.textContent).toBe('Rs 4,280');
    // ⚠️ 05 v1.0.55 QA5-8 (R5-8): with a void waiting no payment starts — the reason shows before any amount
    await press('/');
    expect($('.tk-notes')).toBeNull();
    expect(m.text()).toContain('Can’t close yet: 1 void is waiting for a manager');
    expect($$('.dk-method').every((b) => b.getAttribute('aria-disabled') === 'true' || (b as HTMLButtonElement).disabled)).toBe(true);
    const first = $$('.dk-ln')[0]!;
    expect(first.textContent).toContain('Void waiting');
    expect(first.classList.contains('dk-ln--off')).toBe(false);
  });
});

describe('[05 v1.0.47 QA-9, F9] the open-shift card names this device’s own drawer; DRAWER_IN_USE names who holds it', () => {
  it('Counter 2 (the hub names the device on the 404): "Use this drawer (Counter 2)", never Counter 1', async () => {
    const data = createFixtureDesk({ scenario: 'no_shift', now: NOW });
    data.shift = async () => ({ ok: false, error: { kind: 'api', status: 404, code: 'SHIFT_NOT_FOUND', details: { device_name: 'Counter 2' } } });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName={null} />);
    await flush(8);
    expect($('.dk-x-chk')!.textContent).toBe(' Use this drawer (Counter 2)');
    expect($('.dk-pay')!.textContent).not.toContain('Counter 1');
  });

  // ⚠️ 05 v1.0.50 S1: "Counter 2's card on its machine asks after a reload" removed with the card machines

  it('no device name known: "Use this device’s drawer", never a made-up name', async () => {
    await desk('no_shift', { drawerName: null });
    expect($('.dk-x-chk')!.textContent).toBe(' Use this device’s drawer');
  });

  it('Ali opens on the drawer Sana’s shift holds: "Sana’s shift is open on this drawer", the card stays', async () => {
    const data = createFixtureDesk({ scenario: 'no_shift', now: NOW });
    data.openShift = async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'DRAWER_IN_USE', details: { shift_id: 'SH-SANA', staff_name: 'Sana', drawer_device_id: 'dev-c1' } } });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName={null} />);
    await flush(8);
    m.click(m.button('Open shift with'));
    await flush(8);
    expect($('.dk-pay [role="alert"]')!.textContent).toBe('Sana’s shift is open on this drawer');
    expect($('.dk-q')!.textContent).toBe('Open your shift to start taking money');
  });
});

describe('[05 v1.0.47 QA-29, F47] a new shift suggests the last counted amount', () => {
  it('the hub gives the drawer’s last count (17,000): the starting cash is Rs 17,000 with a "Last counted" chip', async () => {
    const data = createFixtureDesk({ scenario: 'no_shift', now: NOW });
    data.shift = async () => ({ ok: false, error: { kind: 'api', status: 404, code: 'SHIFT_NOT_FOUND', details: { last_counted_minor: 1_700_000 } } });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    expect($('.dk-in .money')!.textContent).toBe('Rs 17,000');
    expect($('.dk-chips .is-sel')!.textContent).toBe('Last counted Rs 17,000');
    const opens: number[] = [];
    data.openShift = async (x) => (opens.push(x.float_minor), { ok: true, data: { shift_id: 's', opened_at: NOW } });
    m.click(m.button('Open shift with'));
    await flush(8);
    expect(opens).toEqual([1_700_000]);
  });

  it('no last count known: Rs 5,000 as before', async () => {
    await desk('no_shift');
    expect($('.dk-chips .is-sel')!.textContent).toBe('Rs 5,000');
  });
});

describe('[05 v1.0.47 QA-29, F3] the "Is that right?" dialog: focus in it, Enter = the safe button, Esc closes', () => {
  const typo = async () => {
    await open('T9');
    await press('/');
    for (const k of '28800') await press(k); // 28,800 for 2,880 (the QA's 7,770 for 777)
    await press('Enter');
  };
  it('focus moves to "No, fix the amount"; Tab stays inside; Enter fixes the amount (nothing is paid)', async () => {
    const data = await desk();
    await typo();
    expect($('.tk-dlg h2')!.textContent).toBe('Is that right?');
    expect(document.activeElement?.textContent).toBe('No, fix the amount');
    await press('Tab');
    expect(document.activeElement?.textContent).toBe('Yes, give Rs 25,920 change');
    await press('Tab');
    expect(document.activeElement?.textContent).toBe('No, fix the amount');
    for (let i = 0; i < 3; i++) await press('Enter');
    expect($('.tk-dlg')).toBeNull();
    expect(adds(data)).toEqual([]);
    expect($('.tk-tendered .money')!.textContent).toBe('Rs 0');
  });
  it('Esc closes it; nothing is paid', async () => {
    const data = await desk();
    await typo();
    await press('Escape');
    expect($('.tk-dlg')).toBeNull();
    expect(adds(data)).toEqual([]);
  });
});

describe('[05 v1.0.47 QA-29, F4; 05 v1.0.50 S4] no round-the-change helper (removed altogether by S4)', () => {
  it('T7 cash Exact: change Rs 0 and no "take Rs 24 more" tip', async () => {
    await desk();
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    expect($('.tk-change .money')!.textContent).toBe('Rs 0');
    expect($('.dk-tip')).toBeNull();
  });
});

describe('[05 v1.0.47 QA-29, F51] the header stays in view after opening a shift', () => {
  it('the shift opens: the page and the desk’s scrolled parents are back at the top', async () => {
    const top = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const wrap = document.createElement('div');
    document.body.appendChild(wrap);
    await desk('no_shift');
    const parent = m.container.parentElement!;
    parent.scrollTop = 240;
    m.click(m.button('Open shift with'));
    await flush(8);
    expect($('.dk-q')!.textContent).toBe('How are they paying?');
    expect(top).toHaveBeenCalledWith(0, 0);
    expect(parent.scrollTop).toBe(0);
    top.mockRestore();
    wrap.remove();
  });
});

describe('[05 v1.0.47 QA-29, F7] the rail row shows the picked method’s price', () => {
  it('T7 on card: the row says Rs 5,996 (not the cash 6,624); back to cash → 6,624', async () => {
    await desk();
    await open('T7');
    const t7 = () => $$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7')!;
    expect(t7().querySelector('.dk-row__r .money')!.textContent).toBe('Rs 6,624');
    await press('*');
    expect(t7().querySelector('.dk-row__r .money')!.textContent).toBe('Rs 5,996');
    await press('Escape'); // QA7-6: no shortcut in the code box — leave the card first
    await press('/');
    expect(t7().querySelector('.dk-row__r .money')!.textContent).toBe('Rs 6,624');
  });
});

describe('[05 v1.0.47 QA-29, F14] the Paid segment is per shift and says so', () => {
  it('"Paid · my shift" with the shift’s count', async () => {
    await desk();
    expect($$('.dk-seg button')[1]!.textContent).toBe('Paid · my shift132');
  });
});

describe('[05 v1.0.47 QA-29, F29] the wallet done screen names the app', () => {
  it('paid by Easypaisa: "Paid · Rs 5,996 · Easypaisa", the method line names it too', async () => {
    await desk();
    await open('T7');
    await press('-');
    for (const k of 'TID7041') await press(k);
    await press('Enter');
    await flush(10);
    expect($('.dk-done__hero')!.textContent).toBe('Paid · Rs 5,996 · Easypaisa');
    expect($('.dk-facts')!.textContent).toContain('Easypaisa · TID7041');
  });
});

describe('[05 v1.0.47 QA-29, F22] a bill that changes while it is open refreshes the amount and the change on screen', () => {
  it('T7 on cash, Rs 10,000 typed; a manager adds a Rs 500 item on their phone (a bill frame): To pay and the change follow', async () => {
    let live: (() => void) | null = null;
    const data = await desk('normal', { subscribeLive: (cb) => ((live = cb), () => undefined) });
    await open('T7');
    await press('/');
    for (const k of '10000') await press(k);
    expect($('.dk-due .money')!.textContent).toBe('Rs 6,624');
    expect($('.tk-change .money')!.textContent).toBe('Rs 3,376');
    data.internals().find({ seating_id: 'seat-T7' })!.lines.push([1, 'Kheer', 500]);
    act(() => live?.());
    await burstOver();
    await flush(10);
    expect($('.dk-due .money')!.textContent).toBe('Rs 7,204');
    expect($('.tk-change .money')!.textContent).toBe('Rs 2,796');
    // ⚠️ 05 v1.0.50 S2 (6): the open pay panel says so
    expect($('.dk-pay')!.textContent).toContain('The bill changed: Rs 6,624 → Rs 7,204');
  });
});

describe('[05 v1.0.47 QA-29, F38] To pay and Paid today follow the hub without a reload', () => {
  it('a bill reopened on another counter shows up in To pay (a bill frame, or going back to the To pay segment)', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'paid_today' });
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    m.click($$('.dk-seg button')[1]);
    await flush(8);
    expect($$('.dk-list .dk-row .dk-id').map((x) => x.textContent)).toContain('T7');
    // reopened elsewhere; this desk got no frame (the socket was down a moment)
    data.internals().find({ seating_id: 'seat-T7' })!.closed = false;
    m.click($$('.dk-seg button')[0]);
    await flush(8);
    expect($$('.dk-row .dk-id').map((x) => x.textContent)).toContain('T7');
  });
  // ⚠️ 05 v1.0.50 S1: "the card-machine frames re-read the lists too" (QA-10) removed with the card machines — the old
  // events stay list frames like every bill event (OpenBills.test G-26) and nothing writes them
});

describe('[05 v1.0.47 QA-29, F43] a return strikes only what came back; the row and the header show one total', () => {
  it('1 of 4 Soft drinks returned (the QA’s T13): the line is not struck, "1 returned" beside it', async () => {
    const data = createFixtureDesk({ now: NOW });
    const real = data.bill.bind(data);
    data.bill = async (ref) => {
      const r = await real(ref);
      if (r.ok && r.data.identifier === 'T7') r.data.lines = r.data.lines.map((l) => (l.name === 'Soft drink' ? { ...l, returned_units: 1 } : l));
      return r;
    };
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    const drink = $$('.dk-ln').find((l) => l.textContent?.includes('Soft drink'))!;
    expect(drink.classList.contains('dk-ln--off')).toBe(false);
    expect(drink.textContent).toContain('1 returned');
  });

  it('every unit returned: the line is struck', async () => {
    const data = createFixtureDesk({ now: NOW });
    const real = data.bill.bind(data);
    data.bill = async (ref) => {
      const r = await real(ref);
      if (r.ok && r.data.identifier === 'T7') r.data.lines = r.data.lines.map((l) => (l.name === 'Soft drink' ? { ...l, returned_units: 4 } : l));
      return r;
    };
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    expect($$('.dk-ln').find((l) => l.textContent?.includes('Soft drink'))!.classList.contains('dk-ln--off')).toBe(true);
  });

  it('after the give-back the Paid list row says what the header says (Rs 4,942, not the invoiced 6,624)', async () => {
    await flowsDesk('returned');
    m.click($$('.dk-seg button')[1]);
    await flush(8);
    m.click($$('.dk-list .dk-row')[0]);
    await flush(10);
    m.click($('[data-refund-mode="cash"]')); // ⚠️ 05 v1.0.103 D-10 (owner D-10): the refund mode is picked, no default
    m.click($('.dk-paid'));
    await flush(12);
    m.click($$('.dk-seg button')[1]);
    await flush(10);
    const row = $$('.dk-list .dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7')!;
    expect(row.querySelector('.dk-row__r .money')!.textContent).toBe('Rs 4,942');
  });
});

describe('[05 v1.0.47 QA-29, F23] the cashier’s own waiting requests are listed with Take back', () => {
  it('a discount asked on T7 (R, then a Rs 100 ask): "Discount · Sana" waits in the list; Take back withdraws it and the list empties', async () => {
    const data = await flowsDesk('none');
    await open('T7');
    await press('R');
    await askDiscount(m.container);
    await flush(10);
    expect(data.openRequests().map((r) => r.kind)).toEqual(['discount']);
    expect($('[data-mine]')!.textContent).toContain('Discount · Sana');
    m.click(m.button('Take back', $('[data-mine]')!));
    await flush(10);
    expect(data.openRequests()).toEqual([]);
    // ⚠️ 05 v1.0.55 QA5-11 (rail jump): the block stays (fixed height), its rows are gone
    expect($$('[data-mine] .dk-mine__r')).toHaveLength(0);
    expect($('[data-mine]')!.textContent).toContain('None waiting');
  });
});

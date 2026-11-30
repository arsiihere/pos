import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, type DeskScreenProps } from './DeskScreen';
import { createFixtureDesk, type FixtureOptions, type FixtureScenario } from './testing/desk-fake';
import { createFlowsFixture, type FlowsScenario } from './testing/flows-fake';
import { BILL_LIST_FRAMES } from '../billing/frames';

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

describe('[05 v1.0.47 QA-20, F1] a card payment sends the device’s card machine', () => {
  it('one machine on the branch: AddPayment carries its card_machine_id, no picker', async () => {
    const data = await desk('normal', {}, { cardMachines: [{ machine_id: 'm-c1', name: 'Counter 1 machine' }] });
    await open('T7');
    await press('*');
    expect($('.dk-machines')).toBeNull();
    for (const k of 'QA1234') await press(k);
    await press('Enter');
    await flush(10);
    expect(adds(data)).toHaveLength(1);
    expect(adds(data)[0]).toMatchObject({ mode_id: 'card', card_machine_id: 'm-c1', reference: 'QA1234' });
    expect($('.dk-done')).not.toBeNull();
  });

  it('more than one machine: the picker is on screen before Paid; Paid waits for a pick; the pick is sent and kept for this device', async () => {
    const machines = [
      { machine_id: 'm-c1', name: 'Counter 1 machine' },
      { machine_id: 'm-c2', name: 'Counter 2 machine' },
    ];
    const data = await desk('normal', {}, { cardMachines: machines });
    await open('T7');
    await press('*');
    expect($$('.dk-machines button').map((b) => b.textContent)).toEqual(['Counter 1 machine', 'Counter 2 machine']);
    expect($('.dk-machines')!.textContent).toContain('Pick the card machine');
    for (const k of 'QA1234') await press(k);
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    await press('Enter');
    expect(adds(data)).toHaveLength(0);
    m.click($$('.dk-machines button')[1]);
    await flush(4);
    expect($('.dk-machines button.is-sel')!.textContent).toBe('Counter 2 machine');
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBeNull();
    await press('Enter');
    await flush(10);
    expect(adds(data)[0]).toMatchObject({ card_machine_id: 'm-c2' });
    // the next card bill on this device: the machine it picked is already picked
    clock += 700;
    await press('Enter');
    await flush(8);
    await open('T9');
    await press('*');
    expect($('.dk-machines button.is-sel')!.textContent).toBe('Counter 2 machine');
  });

  it('a hub refusal "pick the card machine" never names a picker that is not on screen: the desk reads the machines again and shows it', async () => {
    const machines = [
      { machine_id: 'm-c1', name: 'Counter 1 machine' },
      { machine_id: 'm-c2', name: 'Counter 2 machine' },
    ];
    const data = createFixtureDesk({ now: NOW, cardMachines: machines });
    // the desk read the list before the owner set up the machines: none known, so it sends none
    let reads = 0;
    const real = data.cardMachines.bind(data);
    data.cardMachines = async () => (reads++ === 0 ? { ok: true, data: [] } : real());
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    await press('*');
    for (const k of 'QA1234') await press(k);
    await press('Enter');
    await flush(10);
    expect(adds(data)[0]!['card_machine_id']).toBeUndefined();
    expect($('.dk-machines')).not.toBeNull();
    expect($('.dk-pay')!.textContent).toContain('Pick the card machine');
    m.click($$('.dk-machines button')[0]);
    await flush(4);
    await press('Enter');
    await flush(10);
    expect(adds(data)[1]).toMatchObject({ card_machine_id: 'm-c1' });
    expect($('.dk-done')).not.toBeNull();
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
    expect($('.dk-done__hero')!.textContent).toContain('Paid · Rs 0');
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

  it('a hub that still sends paisa (3,811.50): the screen shows Rs 3,811.50 — never a rounded figure while another is sent', async () => {
    const data = createFixtureDesk({ now: NOW });
    withTotals(data, 'T7', { card: 381_150, easypaisa: 381_150, jazzcash: 381_150, bank_raast: 381_150 });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    await press('*');
    expect($$('.dk-method')[1]!.querySelector('.money')!.textContent).toBe('Rs 3,811.50');
    expect($('.dk-due .money')!.textContent).toBe('Rs 3,811.50');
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

describe('[05 v1.0.47 QA-23, F13] the card on the machine lives on the hub; after a reload the desk asks "Was the card charged?" first', () => {
  const sentOf = (data: ReturnType<typeof createFixtureDesk>, type: string) => data.sent().filter((x) => x.type === type).map((x) => x.payload);

  it('the card lane starts with StartCardPayment on this device’s machine; Card declined → not charged → CancelCardPayment', async () => {
    const data = await desk('normal', {}, { cardMachines: [{ machine_id: 'm-c1', name: 'Counter 1 machine' }] });
    await open('T2');
    await press('*');
    expect(sentOf(data, 'StartCardPayment')).toEqual([{ bill_ref: { bill_id: 'bill-seat-T2' }, split_no: 1, card_machine_id: 'm-c1' }]);
    const on = await data.bill({ bill_id: 'bill-seat-T2' });
    expect(on.ok && on.data.card_on_machine).toMatchObject({ device_name: 'Counter 1' });
    m.click(m.button('Card declined'));
    m.click($$('.tk-dlg__acts button')[0]);
    await flush(8);
    expect(sentOf(data, 'CancelCardPayment')).toEqual([{ bill_ref: { bill_id: 'bill-seat-T2' } }]);
  });

  it('with two machines the lane starts once the machine is picked', async () => {
    const data = await desk('normal', {}, { cardMachines: [{ machine_id: 'm-c1', name: 'Counter 1 machine' }, { machine_id: 'm-c2', name: 'Counter 2 machine' }] });
    await open('T7');
    await press('*');
    expect(sentOf(data, 'StartCardPayment')).toEqual([]);
    m.click($$('.dk-machines button')[0]);
    await flush(6);
    expect(sentOf(data, 'StartCardPayment')).toEqual([{ bill_ref: { bill_id: 'bill-seat-T7' }, split_no: 1, card_machine_id: 'm-c1' }]);
  });

  it('T2 was on this device’s card machine, then the page reloaded: "Was the card charged?" — Yes → the code and Paid', async () => {
    const data = createFixtureDesk({ now: NOW });
    data.setCardOnMachine('bill-seat-T2', { device_name: 'Counter 1', by_staff_name: 'Sana', since: NOW - 2 * 60_000 });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T2');
    expect($('.tk-dlg h2')!.textContent).toBe('Was the card charged?');
    expect($('.tk-dlg p')!.textContent).toBe('Sana put this bill on the card machine at 2:02 PM. Look at the machine or the slip before you do anything else.');
    expect($('.dk-pay .dk-method.is-sel')).toBeNull();
    m.click(m.button('Yes, it was charged'));
    await flush(6);
    expect($('.tk-dlg')).toBeNull();
    expect($('.dk-method.is-sel')!.textContent).toContain('Card');
    expect($('.dk-lane--on')!.textContent).toContain('2:00');
    expect(sentOf(data, 'StartCardPayment')).toEqual([]);
  });

  it('No, not charged → CancelCardPayment; the bill is back to "How are they paying?"', async () => {
    const data = createFixtureDesk({ now: NOW });
    data.setCardOnMachine('bill-seat-T7', { device_name: 'Counter 1', by_staff_name: 'Sana', since: NOW - 60_000 });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    m.click(m.button('No, not charged'));
    await flush(8);
    expect(sentOf(data, 'CancelCardPayment')).toEqual([{ bill_ref: { bill_id: 'bill-seat-T7' } }]);
    expect($('.tk-dlg')).toBeNull();
    expect($('.dk-q')!.textContent).toBe('How are they paying?');
    const v = await data.bill({ bill_id: 'bill-seat-T7' });
    expect(v.ok && v.data.card_on_machine).toBeNull();
  });

  it('a card on another device’s machine does not ask here', async () => {
    const data = createFixtureDesk({ now: NOW });
    data.setCardOnMachine('bill-seat-T7', { device_name: 'Counter 2', by_staff_name: 'Ali', since: NOW - 60_000 });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    expect($('.tk-dlg')).toBeNull();
  });
});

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
    // ⚠️ 05 v1.0.50 S2: Cash starts paying (StartPaying: the hold) before the money
    expect(data.sent().map((x) => x.type)).toEqual(['StartPaying', 'AddPayment', 'StartCardPayment']);
    expect(adds(data)[0]).toMatchObject({ mode_id: 'cash', amount_minor: 400_000, expected_due_minor: 662_400, tendered_minor: 400_000 });
    // the rest by card: the card panel at the hub's card due of what is left
    expect($('.dk-method.is-sel')!.textContent).toContain('Card');
    expect($('.dk-due .money')!.textContent).toBe('Rs 1,996');
    for (const k of 'QA1234') await press(k);
    await press('Enter');
    await flush(12);
    expect(adds(data)[1]).toMatchObject({ mode_id: 'card', amount_minor: 199_600 });
    // ⚠️ 05 v1.0.50 S2: the hold starts with the first method and ends with Paid
    expect(data.sent().map((x) => x.type)).toEqual(['StartPaying', 'AddPayment', 'StartCardPayment', 'AddPayment', 'CloseSplit', 'StopPaying']);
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
    await press('/');
    expect($('.dk-tot__r--big .money')!.textContent).toBe('Rs 4,280');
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

  it('with a shift open, this device is the shift view’s drawer_name: Counter 2’s card on its machine asks after a reload', async () => {
    const data = createFixtureDesk({ now: NOW });
    const real = data.shift.bind(data);
    data.shift = async () => {
      const r = await real();
      if (r.ok) r.data.drawer_name = 'Counter 2';
      return r;
    };
    data.setCardOnMachine('bill-seat-T7', { device_name: 'Counter 2', by_staff_name: 'Ali', since: NOW - 60_000 });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName={null} />);
    await flush(8);
    await open('T7');
    expect($('.tk-dlg h2')!.textContent).toBe('Was the card charged?');
  });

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

  it('the card-machine frames re-read the lists too (QA-10 CardPaymentStarted / CardPaymentCleared)', () => {
    expect(BILL_LIST_FRAMES.has('CardPaymentStarted')).toBe(true);
    expect(BILL_LIST_FRAMES.has('CardPaymentCleared')).toBe(true);
  });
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
    m.click($('.dk-paid'));
    await flush(12);
    m.click($$('.dk-seg button')[1]);
    await flush(10);
    const row = $$('.dk-list .dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7')!;
    expect(row.querySelector('.dk-row__r .money')!.textContent).toBe('Rs 4,942');
  });
});

describe('[05 v1.0.47 QA-29, F23] the cashier’s own waiting requests are listed with Take back', () => {
  it('a discount asked on T7 (R R): "Discount · Sana" waits in the list; Take back withdraws it and the list empties', async () => {
    const data = await flowsDesk('none');
    await open('T7');
    await press('R');
    await press('R');
    await flush(10);
    expect(data.openRequests().map((r) => r.kind)).toEqual(['discount']);
    expect($('[data-mine]')!.textContent).toContain('Discount · Sana');
    m.click(m.button('Take back', $('[data-mine]')!));
    await flush(10);
    expect(data.openRequests()).toEqual([]);
    expect($('[data-mine]')).toBeNull();
  });
});

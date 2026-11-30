import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, reprintCheckDue, type DeskScreenProps } from './DeskScreen';
import { createFixtureDesk, type FixtureOptions, type FixtureScenario } from './testing/desk-fake';
import { createFlowsFixture, type FlowsScenario } from './testing/flows-fake';
import type { FiscalStatusView } from '../billing/contracts';
import { liveDesk } from './data/live';
import { shiftSubOf } from './shell-ctx';

// 05 v1.0.48 QB-1 – QB-17 (desk part): the hostile Chrome QA round 2 findings on the cash desk
// (docs/reviews/05-desk-qa2.md), each test the report's steps on the desk's test fakes.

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
  act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await flush(6);
};
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(6);
  clock += 700; // past the 600 ms key lock
};
/** a person typing into a real input: each key goes to the focused field (keydown on it, then its value changes) */
const typeInto = async (el: HTMLInputElement, text: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  for (const ch of text) {
    act(() => {
      const ev = new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true });
      el.dispatchEvent(ev);
      if (!ev.defaultPrevented) {
        set.call(el, el.value + ch);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await flush(2);
  }
};
const adds = (data: ReturnType<typeof createFixtureDesk>) => data.sent().filter((x) => x.type === 'AddPayment').map((x) => x.payload as Record<string, unknown>);

describe('[05 v1.0.48 QB-5, R2-4] the search box is a real focused input', () => {
  it('type 11 in search → T11, not "Customer gave Rs 11"; "/" typed in it is text', async () => {
    await desk();
    await open('T7');
    await press('/');
    expect($('.dk-method.is-sel')!.textContent).toContain('Cash');
    const box = $('input[data-q]') as HTMLInputElement;
    expect(box).not.toBeNull();
    m.click(box.closest('.tk-search'));
    expect(document.activeElement).toBe(box);
    await typeInto(box, '11');
    expect(box.value).toBe('11');
    expect($('.tk-tendered')!.textContent).toContain('Rs 0');
    expect($$('.dk-list .dk-row .dk-id').map((x) => x.textContent)).toEqual(['T11']);
    await typeInto(box, '/');
    expect(box.value).toBe('11/');
    expect($('.dk-method.is-sel')!.textContent).toContain('Cash');
    // Enter in the field opens the top hit
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      set.call(box, '11');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush(2);
    act(() => void box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await flush(8);
    expect($('.dk-bh h1')!.textContent).toBe('Table 11');
    expect(box.value).toBe('');
  });

  it('Esc in the field clears it and gives the keys back to the desk', async () => {
    await desk();
    const box = $('input[data-q]') as HTMLInputElement;
    box.focus();
    await typeInto(box, 'T9');
    act(() => void box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await flush(4);
    expect(box.value).toBe('');
    expect(document.activeElement).not.toBe(box);
  });
});

describe('[05 v1.0.48 QB-4, R2-10] "Is that right?" whenever the change is over Rs 5,000, on every path', () => {
  it('21920 typed for 2,192 (the QA’s 28070 for 2,807) asks on the panel before Paid; Paid sends nothing until it is answered', async () => {
    const data = await desk();
    await open('T4+T5');
    await press('/');
    expect($('.dk-due .money')!.textContent).toBe('Rs 2,192');
    for (const k of '21920') await press(k);
    expect($('[data-cash-ask]')!.textContent).toContain('Is that right?');
    expect($('[data-cash-ask]')!.textContent).toContain('Rs 19,728');
    m.click($('.dk-paid'));
    await flush(8);
    expect($('.tk-dlg h2')!.textContent).toBe('Is that right?');
    expect(adds(data)).toEqual([]);
    await press('Escape');
    // "Yes" on the panel: Paid goes through with tender_confirmed
    m.click(m.button('Yes, give', $('[data-cash-ask]')!));
    await flush(4);
    expect($('[data-cash-ask]')).toBeNull();
    m.click($('.dk-paid'));
    await flush(12);
    expect(adds(data)[0]).toMatchObject({ tendered_minor: 2_192_000, tender_confirmed: true });
  });

  it('"No, fix the amount" on the panel clears what was typed', async () => {
    const data = await desk();
    await open('T4+T5');
    await press('/');
    for (const k of '21920') await press(k);
    m.click(m.button('No, fix the amount', $('[data-cash-ask]')!));
    await flush(4);
    expect($('.tk-tendered .money')!.textContent).toBe('Rs 0');
    expect($('[data-cash-ask]')).toBeNull();
    expect(adds(data)).toEqual([]);
  });

  it('a change of Rs 5,000 or less does not ask', async () => {
    await desk();
    await open('T4+T5');
    await press('/');
    for (const k of '7192') await press(k);
    expect($('[data-cash-ask]')).toBeNull();
  });
});

describe('[05 v1.0.48 QB-1, R2-1 R2-3 R2-12] one bill, one card machine — the hub’s lock on every counter', () => {
  const sentOf = (data: ReturnType<typeof createFixtureDesk>, type: string) => data.sent().filter((x) => x.type === type).map((x) => x.payload);
  const row = (id: string) => $$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id)!;

  it('card on Counter 2 → cash on Counter 1 refused: the tag (card price) on the rail, the bill says whose machine, Paid blocked', async () => {
    const data = createFixtureDesk({ now: NOW });
    data.setCardOnMachine('bill-seat-T7', { device_id: 'dev-c2', device_name: 'Counter 2', by_staff_name: 'Ali', since: NOW - 2 * 60_000 });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(10);
    // the tag survives a reload on the other counter: it comes from the open-bills row, with the card price
    expect(row('T7').querySelector('[data-card-on]')!.textContent).toBe('On Counter 2’s card machine');
    expect(row('T7').querySelector('.dk-row__r .money')!.textContent).toBe('Rs 5,996');
    await open('T7');
    const lock = 'This bill is on Counter 2’s card machine since 2:02 PM';
    expect($('.dk-pay')!.textContent).toContain(lock);
    await press('/');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    expect($('.dk-pay')!.textContent).toContain(lock);
    await press('Enter');
    m.click($('.dk-paid'));
    await flush(8);
    expect(adds(data)).toEqual([]);
  });

  // lane-e2e 1335cb42 (tablet-landscape, 05-desk-ui DU-10): the device "Tablet e2e" whose drawer reads another name
  // was told its own card start was another counter's — the holder is the lock's device_id, never its name
  it('this device’s own lock (same device_id, a device name unlike the drawer’s) is its own, never another counter’s', async () => {
    const data = createFixtureDesk({ now: NOW });
    data.setCardOnMachine('bill-seat-T7', { device_id: 'dev-me', device_name: 'Tablet e2e', by_staff_name: 'Sana', since: NOW - 60_000 });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" deviceId="dev-me" />);
    await flush(10);
    await open('T7');
    // this device's own card (QA-23, F13: after a reload it asks whether the card was charged) — never "another counter"
    expect($('[data-charged]')).not.toBeNull();
    expect(document.body.textContent).not.toContain('This bill is on');
  });

  it('a 409 CARD_ON_MACHINE (the lock came after the bill was read) says the same and blocks Paid', async () => {
    const data = createFixtureDesk({ now: NOW });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    data.setCardOnMachine('bill-seat-T7', { device_id: 'dev-c2', device_name: 'Counter 2', by_staff_name: 'Ali', since: NOW - 60_000 });
    m.click($('.dk-paid'));
    await flush(10);
    expect(adds(data)).toHaveLength(1);
    expect($('.dk-pay [role="alert"]')!.textContent).toContain('This bill is on Counter 2’s card machine since 2:03 PM');
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    expect(sentOf(data, 'CloseSplit')).toEqual([]);
  });

  it('the machine frees on close: T2 on Counter 1’s machine is paid elsewhere → "Card machine is with T2" goes, the picker is back', async () => {
    let live: (() => void) | null = null;
    const machines = [
      { machine_id: 'm-c1', name: 'Counter 1 machine' },
      { machine_id: 'm-c2', name: 'Counter 2 machine' },
    ];
    const data = await desk('normal', { subscribeLive: (cb) => ((live = cb), () => undefined) }, { cardMachines: machines });
    await open('T9');
    await press('*');
    m.click($$('.dk-machines button')[0]);
    await flush(6);
    expect(sentOf(data, 'StartCardPayment')).toHaveLength(1);
    await open('T7');
    await press('*');
    expect($('.dk-pay')!.textContent).toContain('Card machine is with T9');
    // T9 is closed on another counter (the hub clears the lock)
    data.internals().find({ seating_id: 'seat-T9' })!.closed = true;
    data.setCardOnMachine('bill-seat-T9', null);
    act(() => live?.());
    await flush(10);
    expect($('.dk-pay')!.textContent).not.toContain('Card machine is with T9');
    expect($('.dk-machines')).not.toBeNull();
  });

  it('the machine frees on a manager release (CancelCardPayment from the manager’s device): the bill stays open, the lane goes', async () => {
    let live: (() => void) | null = null;
    const data = await desk('normal', { subscribeLive: (cb) => ((live = cb), () => undefined) });
    await open('T9');
    await press('*');
    expect($$('.dk-row [data-card-timer]').length).toBe(1);
    await open('T7');
    await press('*');
    expect($('.dk-pay')!.textContent).toContain('Card machine is with T9');
    data.setCardOnMachine('bill-seat-T9', null);
    act(() => live?.());
    await flush(10);
    expect($('.dk-pay')!.textContent).not.toContain('Card machine is with T9');
    expect($('.dk-lane--on')).not.toBeNull();
  });

  it('charged on a paid bill → RecordStrayCardCharge; the screen says it was recorded and a manager was alerted to refund', async () => {
    const data = await desk();
    await open('T7');
    await press('*');
    for (const k of 'QA1234') await press(k);
    // meanwhile T7 was paid in cash on another counter
    const b = data.internals().find({ seating_id: 'seat-T7' })!;
    b.closed = true;
    data.setCardOnMachine('bill-seat-T7', null);
    await press('Enter');
    await flush(12);
    expect(sentOf(data, 'RecordStrayCardCharge')).toEqual([{ bill_ref: { bill_id: 'bill-seat-T7' }, amount_minor: 599_600, card_machine_id: 'card', reference: 'QA1234' }]);
    expect(m.text()).toContain('Card charge of Rs 5,996 recorded on a bill that was already paid. A manager was alerted to refund it.');
  });

  it('a Paid that cannot go on says why: the bill is already paid (no open part) and no card code was typed', async () => {
    const data = await desk();
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    data.internals().find({ seating_id: 'seat-T7' })!.closed = true;
    m.click($('.dk-paid'));
    await flush(10);
    expect($('.dk-pay [role="alert"]')!.textContent).toContain('Ali paid this at 2:04 PM on Counter 2');
  });
});

describe('[05 v1.0.48 QB-2, QB-12, R2-2 R2-7] returns: one number (the hub’s), refunded by the original modes, references asked', () => {
  const flowsDesk = async (flows: FlowsScenario) => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows });
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    return data;
  };
  const openPaid = async () => {
    m.click(m.button('Paid · my shift', $('.dk-seg')!));
    await flush(8);
    m.click($$('.dk-list .dk-row')[0]);
    await flush(10);
    clock += 700; // past the 600 ms key lock
  };
  /** the QA's Family 2: Rs 4,808 back — Rs 2,170 cash, Rs 2,638 card (DB-12 apportion) */
  const MIXED = [
    { mode_id: 'cash', amount_minor: 217_000 },
    { mode_id: 'card', amount_minor: 263_800 },
  ];

  it('Family 2 return: the sheet shows the hub’s preview (Rs 4,808, cash + card) before asking — never a local estimate', async () => {
    const data = await flowsDesk('paid_today');
    const asked: unknown[] = [];
    data.returnPreview = async (invoice_id, lines) => (asked.push({ invoice_id, lines }), { ok: true, data: { credit_minor: 480_800, refunds: MIXED } });
    await openPaid();
    m.click(m.button('Return an item', $('.dk-pay__f')!));
    await flush(6);
    const paye = $$('.tk-sheet .dk-ln').find((l) => l.querySelector('.n')!.textContent === 'Paye')!;
    m.click(paye.querySelectorAll('button')[1]!);
    await flush(8);
    expect(asked.at(-1)).toMatchObject({ invoice_id: 'inv-419', lines: [{ order_item_id: 'bill-seat-T7-l4', units: 1 }] });
    expect($('.tk-sheet .dk-kv--b .money')!.textContent).toBe('Rs 4,808');
    expect($('.tk-sheet [data-refunds]')!.textContent).toBe('Cash Rs 2,170 · Card refund Rs 2,638');
  });

  it('approved: "Credit note issued · give back Rs 4,808", cash in notes, the card part with its reference field; Enter sends the references', async () => {
    const data = await flowsDesk('returned');
    const v = await data.bill({ bill_id: 'bill-seat-T7' });
    if (!v.ok) throw new Error('no bill');
    const ret = (v.data as unknown as { returns: Array<{ credit_minor: number; refunds: unknown }> }).returns[0]!;
    ret.credit_minor = 480_800;
    ret.refunds = MIXED;
    const sent: unknown[] = [];
    const real = data.recordReturnRefund.bind(data);
    data.recordReturnRefund = async (p) => (sent.push(p), real(p));
    await openPaid();
    expect($('.dk-pay .tk-change--short')!.textContent).toBe('Credit note issued · give backRs 4,808');
    expect($('.dk-pay')!.textContent).not.toContain('nothing was taken');
    expect($$('.dk-pay [data-refund]').map((x) => x.querySelector('b')!.textContent)).toEqual(['Cash Rs 2,170', 'Card refund Rs 2,638']);
    const ref = $('.dk-pay input[data-ref-mode="card"]') as HTMLInputElement;
    expect(ref).not.toBeNull();
    // no reference yet: Gave back waits, and says why (the field is right there)
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    m.click($('.dk-paid'));
    await flush(4);
    expect(sent).toEqual([]);
    expect($('.dk-pay')!.textContent).toContain('Type the card refund’s reference');
    ref.focus();
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      set.call(ref, '48K291');
      ref.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush(2);
    act(() => void ref.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await flush(12);
    expect(sent).toEqual([{ return_id: 'ret-1', references: { card: '48K291' } }]);
  });

  it('a refused refund never says "Not paid — nothing was taken": the credit note stays, the refund is not recorded yet', async () => {
    const data = await flowsDesk('returned');
    data.recordReturnRefund = async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'SHIFT_NOT_OPEN', details: {} } });
    await openPaid();
    await press('Enter');
    await flush(10);
    const said = $('.dk-pay [role="alert"]')!.textContent!;
    expect(said).not.toContain('nothing was taken');
    expect(said).toContain('Credit note issued — the money is not given back yet');
  });

  it('Esc closes the give-back screen', async () => {
    await flowsDesk('returned');
    await openPaid();
    expect($('.dk-pay .tk-change--short')).not.toBeNull();
    await press('Escape');
    expect($('.dk-pay .tk-change--short')).toBeNull();
  });
});

describe('[05 v1.0.48 QB-8, R2-9 R2-16] the desk keeps the customer display to the bill being paid', () => {
  it('cash shows the amount (R2-16); the QR goes when the method changes; another bill picked clears the display', async () => {
    const data = await desk();
    await open('T7');
    await press('/');
    expect(data.lastPayAmount()).toMatchObject({ total_minor: 662_400 });
    expect(data.lastPayAmount()!.lines.map((l) => l.name)).toContain('Paye');
    await press('-');
    expect(data.lastPayQr()).toMatchObject({ mode_id: 'easypaisa', amount_minor: 599_600 });
    expect(data.lastPayAmount()).toBeNull();
    await press('*');
    expect(data.lastPayQr()).toBeNull();
    expect(data.lastPayAmount()).toMatchObject({ total_minor: 599_600 });
    await open('T9');
    expect(data.lastPayQr()).toBeNull();
    expect(data.lastPayAmount()).toBeNull();
  });
});

describe('[05 v1.0.48 QB-9, R2-11 R2-21] one PRA status everywhere; offline Paid is off and says so', () => {
  const fiscal = (over: Partial<FiscalStatusView>): FiscalStatusView => ({
    jurisdiction_id: 'pk-pb',
    adapter_key: 'pra',
    environment: 'production',
    adapter_health: 'ok',
    last_success_at: NOW - 60_000,
    pending_count: 0,
    oldest_pending_age_ms: null,
    rejected_count: 0,
    catch_up_window_ms: null,
    stuck: false,
    token_missing: [],
    tokens: [],
    ...over,
  });

  it('not_required footer: no PRA adapter → "PRA invoice: Not needed", as the receipt panel says — never "connected · invoice prints"', async () => {
    const data = createFixtureDesk({ now: NOW });
    data.fiscalStatus = async () => ({ ok: true, data: fiscal({ adapter_key: 'none' }) });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    expect($('.dk-fisc')!.textContent).toBe('PRA invoice: Not needed');
  });

  it('PRA connected only when the hub says so (adapter set, healthy, nothing waiting)', async () => {
    const data = createFixtureDesk({ now: NOW });
    data.fiscalStatus = async () => ({ ok: true, data: fiscal({}) });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    expect($('.dk-fisc')!.textContent).toBe('PRA connected · invoice number prints on the receipt');
  });

  it('a paid bill whose invoice is not_required: the footer reads "Not needed" whatever the adapter', async () => {
    const data = createFixtureDesk({ now: NOW });
    data.fiscalStatus = async () => ({ ok: true, data: fiscal({}) });
    // the close answers the invoice's PRA state: not_required (the receipt panel's "Not needed")
    const close = data.closeSplit.bind(data);
    data.closeSplit = async (x) => {
      const r = await close(x);
      return r.ok && 'invoice_ref' in r.data ? { ok: true, data: { ...r.data, fiscal_state: 'not_required' } } : r;
    };
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    m.click($('.dk-paid'));
    await flush(12);
    expect($('.dk-facts')!.textContent).toContain('Not needed');
    expect($('.dk-fisc')!.textContent).toBe('PRA invoice: Not needed');
  });

  it('offline footer: "Hub offline", never "PRA connected"; card Paid off with the reason on screen', async () => {
    const data = createFixtureDesk({ now: NOW });
    data.fiscalStatus = async () => ({ ok: true, data: fiscal({}) });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    await press('*');
    for (const k of 'QA1234') await press(k);
    m.render(<DeskScreen data={data} online={false} dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    expect($('.dk-fisc')!.textContent).toBe('Hub offline · PRA status not known');
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    expect($('.dk-pay')!.textContent).toContain('Hub offline — payments are off until it’s back');
    await press('Enter');
    expect(adds(data)).toEqual([]);
  });
});

// ⚠️ 05 v1.0.50 S6 supersedes QB-13 (R2-34): the Send now / Void / Pack choice is removed — Paid on a dine-in / parking
// bill fires every unsent line in the hub's closing transaction. The choice tests are rewritten to the new rule.
describe('[05 v1.0.50 S6, R2-34] a dine-in / parking bill with items not sent to the kitchen yet: Paid closes it and the hub fires them; no mark, no choice', () => {
  const NAAN = [{ order_item_id: 'bill-seat-T7-l2', name: 'Naan', units: 6 }];
  const sentOf = (data: ReturnType<typeof createFixtureDesk>, type: string) => data.sent().filter((x) => x.type === type).map((x) => x.payload as Record<string, unknown>);
  const payExact = async () => {
    await press('/');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    m.click($('.dk-paid'));
    await flush(8);
  };

  it('a takeaway with lines still planned (paid first) pays with no prompt; its lines stay planned', async () => {
    const data = createFixtureDesk({ now: NOW });
    data.setUnsent('bill-seat-50', [{ order_item_id: 'bill-seat-50-l0', name: 'Chicken Tikka', units: 1 }]);
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('50');
    await payExact();
    expect(data.sent().map((x) => x.type)).toEqual(['AddPayment', 'CloseSplit']);
    expect(sentOf(data, 'CloseSplit')[0]!['unsent']).toBeUndefined();
    expect($('.dk-done')).not.toBeNull();
    expect(data.unsentOf('bill-seat-50')).toHaveLength(1);
  });

  it('[05 v1.0.50 S6] dine-in T7 with 6 × Naan unsent: no rail mark, no banner, no dialog; Paid sends AddPayment + CloseSplit with no unsent field, the bill closes and the naan is fired', async () => {
    const data = createFixtureDesk({ now: NOW });
    data.setUnsent('bill-seat-T7', NAAN);
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    expect($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7')!.textContent).not.toContain('Not sent to the kitchen');
    await open('T7');
    expect(document.body.textContent).not.toContain('not sent to the kitchen yet');
    await payExact();
    expect(document.body.textContent).not.toContain('Send now');
    expect(document.body.textContent).not.toContain('Pack them');
    expect(data.sent().map((x) => x.type)).toEqual(['AddPayment', 'CloseSplit']);
    expect('unsent' in sentOf(data, 'AddPayment')[0]!).toBe(false);
    expect('unsent' in sentOf(data, 'CloseSplit')[0]!).toBe(false);
    expect($('.dk-done')).not.toBeNull();
    expect(data.unsentOf('bill-seat-T7')).toEqual([]);
  });
});

// ⚠️ 05 v1.0.50 S9 supersedes QB-14's scan banner ("Total changed since the check bill" at scan time): removed. Kept: the
// "Print the new check bill" prompt from the bill view's last check-bill total vs now; never on a paid bill or after a
// split part (R3-23).
describe('[05 v1.0.50 S9, R2-27, R3-23] the check bill on paper is out of date: the desk prompts a new one', () => {
  it('[05 v1.0.50 S9] scanning the old T7 code opens the bill with no scan banner', async () => {
    const data = createFixtureDesk({ now: NOW });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    const code = 'POSB:S' + 'bill-seat-T7'.slice(-8).toUpperCase();
    for (const k of code) await press(k);
    await press('Enter');
    await flush(8);
    expect($('.dk-bh h1')!.textContent).toBe('Table 7');
    expect($('[data-check-changed]')).toBeNull();
    expect($('[data-reprint-check]')).toBeNull();
  });

  it('approved void → prompt: the total changed after the check bill printed; "Print the new check bill" prints it', async () => {
    let live: (() => void) | null = null;
    const data = await desk('normal', { subscribeLive: (cb) => ((live = cb), () => undefined) });
    await open('T7');
    expect($('[data-reprint-check]')).toBeNull();
    // the manager approves a void of the Paye on their phone (a bill frame)
    const b = data.internals().find({ seating_id: 'seat-T7' })!;
    b.lines = b.lines.filter((l) => l[1] !== 'Paye');
    act(() => live?.());
    await flush(10);
    expect($('[data-reprint-check]')!.textContent).toContain('Print the new check bill');
    m.click(m.button('Print the new check bill', $('[data-reprint-check]')!));
    await flush(8);
    expect(data.sent().filter((x) => x.type === 'PrintCheckBill')).toEqual([{ type: 'PrintCheckBill', payload: { bill_ref: { bill_id: 'bill-seat-T7' } } }]);
    expect($('[data-reprint-check]')).toBeNull();
  });

  it('[05 v1.0.50 S9, R3-23] QA: paid T12 and a paid split part on T11 → no prompt, though their totals differ from the printed check bill; an open changed bill → due; reprinted → not', () => {
    const at = { total_minor: 308_600, printed_at: NOW };
    const open = { state: 'open' as const, splits: [{ state: 'open' as const }], check_bill: at, totals_default: { total_minor: 662_400 } };
    expect(reprintCheckDue(open as never)).toBe(true);
    expect(reprintCheckDue({ ...open, state: 'closed', splits: [{ state: 'closed' }] } as never)).toBe(false); // T12 paid
    expect(reprintCheckDue({ ...open, state: 'partly_paid', splits: [{ state: 'closed' }, { state: 'open' }] } as never)).toBe(false); // T11 split part
    expect(reprintCheckDue({ ...open, check_bill: { ...at, total_minor: 662_400 } } as never)).toBe(false); // reprinted
    expect(reprintCheckDue({ ...open, check_bill: null } as never)).toBe(false); // never printed
  });
});

describe('[05 v1.0.48 QB-17, R2-36] "Print again (DUPLICATE #n)" uses the slip’s counter: the first reprint is #1', () => {
  it('a bill never reprinted offers DUPLICATE #1; after one reprint #2', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'paid_today' });
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    m.click(m.button('Paid · my shift', $('.dk-seg')!));
    await flush(8);
    m.click($$('.dk-list .dk-row')[0]);
    await flush(10);
    expect($('.dk-pay__f button')!.textContent).toBe('Print again (DUPLICATE #1) P');
    m.click($('.dk-pay__f button'));
    await flush(10);
    expect($('.dk-pay__f button')!.textContent).toBe('Print again (DUPLICATE #2) P');
  });
});

describe('[05 v1.0.48 QB-11, R2-19] "Paid · my shift" lists only my shift’s bills (bills-today shift=mine)', () => {
  it('the segment reads bills-today with shift=mine', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'paid_today' });
    const asked: unknown[] = [];
    const real = data.billsToday.bind(data);
    data.billsToday = async (o) => (asked.push(o), real(o));
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    m.click(m.button('Paid · my shift', $('.dk-seg')!));
    await flush(8);
    expect(asked.at(-1)).toMatchObject({ state: 'paid', shift: 'mine' });
  });

  it('the live api sends shift=mine on the query string', async () => {
    const paths: string[] = [];
    const desk = liveDesk({
      transport: {
        query: async () => ({ ok: false, error: { kind: 'network' } }),
        page: async <T,>(path: string) => (paths.push(path), { ok: true as const, data: { data: { bills: [] } as T, next_cursor: null } }),
        command: async () => ({ ok: false, error: { kind: 'network' } }),
      },
      now: () => NOW,
    });
    await desk.billsToday({ state: 'paid', shift: 'mine' });
    expect(paths).toEqual(['/queries/bills-today?state=paid&shift=mine']);
  });
});

describe('[05 v1.0.48 QB-7, R2-8] an advance request says who it was sent to — never the recipient', () => {
  it('an advance for Nadia (a manager): "Sent to Imran · 0 min" — the raise’s sent_to, Nadia left out', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'none' });
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    m.click(m.button('Petty cash', $('.dk-dock')!));
    await flush(6);
    m.click(m.button('Staff advance', $('.tk-sheet .dk-seg')!));
    await flush(6);
    m.click(m.button('Nadia', $('.tk-sheet .dk-reasons--5')!));
    await flush(4);
    const amt = $$('.tk-sheet .dk-fld').find((f) => f.querySelector('label')!.textContent === 'Amount')!.querySelector('input') as HTMLInputElement;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      set.call(amt, '2000');
      amt.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush(4);
    m.click(m.button('Ask a manager', $('.tk-sheet__f')!));
    await flush(8);
    expect($('.tk-sheet .dk-wait b')!.textContent).toBe('Sent to Imran · 0 min');
    expect($('.tk-sheet .dk-wait b')!.textContent).not.toContain('Nadia');
  });
});

describe('[05 v1.0.48 QB-11, R2-30] "Your requests waiting" always shows the number of minutes', () => {
  it('just raised: "waiting 0 min"; 3 minutes later "waiting 3 min"', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'none' });
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    await press('R');
    await press('R');
    await flush(10);
    expect($('[data-mine] small')!.textContent).toBe('waiting 0 min');
    clock += 3 * 60_000;
    m.click(m.button('To pay', $('.dk-seg')!)); // a render on the new clock
    await flush(10);
    expect($('[data-mine] small')!.textContent).toBe('waiting 3 min');
  });
});

// ⚠️ 05 v1.0.50 S7 supersedes R2-20 (the one-tap removal and its after-print special case): removing the charge from one
// bill is a manager request with the reason the cashier picked, before or after the check bill.
describe('[05 v1.0.50 S7, R2-20] removing the service charge from one bill is a manager request (reason + note), before or after the check bill', () => {
  for (const id of ['T7', 'T3']) {
    it(`${id} (${id === 'T7' ? 'check bill printed' : 'still eating'}): More → Remove service charge (manager) asks why; "Service complaint" is sent as RemoveServiceCharge; a manager approves (toast); the charge stays meanwhile`, async () => {
      const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'none' });
      data.setServiceOn(`bill-seat-${id}`, true);
      m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
      await flush(8);
      await open(id);
      m.click(m.button('More', $('.dk-acts')!));
      await flush(4);
      m.click($('[data-svc-remove]')!);
      await flush(4);
      const dlg = $('[data-svc-reason]')!;
      expect([...dlg.querySelectorAll('.dk-reasons button')].map((b) => b.textContent)).toEqual(['Customer asked', 'Service complaint', 'Staff meal', 'Other']);
      expect(data.sent().filter((x) => x.type === 'RemoveServiceCharge')).toEqual([]);
      m.click(m.button('Service complaint', dlg));
      await flush(2);
      m.click(m.button('Remove', $('[data-svc-reason] .tk-dlg__acts')!));
      await flush(8);
      expect(data.sent().filter((x) => x.type === 'RemoveServiceCharge').map((x) => x.payload)).toEqual([{ bill_ref: { bill_id: `bill-seat-${id}` }, reason_code: 'service_complaint' }]);
      expect(data.sent().some((x) => x.type === 'SetServiceCharge')).toBe(false);
      expect($('[data-svc-reason]')).toBeNull();
      expect(document.body.textContent).toContain('A manager approves on their own phone');
      expect($('[data-svc-row]')!.textContent).toContain('Service charge 5%');
    });
  }

  it('no charge on the bill (the setting off): More has no Remove service charge', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'none' });
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    await open('T7');
    m.click(m.button('More', $('.dk-acts')!));
    await flush(4);
    expect($('[data-svc-remove]')).toBeNull();
  });
});

describe('[05 v1.0.48 QB-11, R2-22] the receipt line names this counter’s printer (the close’s receipt.printer_name)', () => {
  it('Counter 2’s close names "Counter 2 printer" — never a hard-coded "Counter 1"', async () => {
    const data = createFixtureDesk({ now: NOW });
    const close = data.closeSplit.bind(data);
    data.closeSplit = async (x) => {
      const r = await close(x);
      return r.ok && 'receipt' in r.data ? { ok: true, data: { ...r.data, receipt: { job_id: 'job-2', printer_name: 'Counter 2 printer' } } } : r;
    };
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 2" />);
    await flush(8);
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[0]);
    await flush(4);
    m.click($('.dk-paid'));
    await flush(12);
    expect($('.dk-facts')!.textContent).toContain('Receipt printing on Counter 2 printer');
    expect($('.dk-pay')!.textContent).not.toContain('Counter 1');
  });
});

describe('[05 v1.0.48 QB-11, R2-28] the header and the petty sheet name the drawer', () => {
  it('"Shift since 2:34 PM · Counter 1 drawer" from the shift view’s drawer_name; none known → "· drawer" as before', () => {
    const at = Date.UTC(2026, 10, 28, 9, 34);
    expect(shiftSubOf(null, { ok: true, data: { opened_at: at, drawer_name: 'Counter 1' } }, PKT)).toBe('Shift since 2:34 PM · Counter 1 drawer');
    expect(shiftSubOf(null, { ok: true, data: { opened_at: at } }, PKT)).toBe('Shift since 2:34 PM · drawer');
  });

  it('the petty sheet on Counter 2: "Since 12:45 PM · Counter 2 drawer · started with Rs 5,000"', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'none' });
    const real = data.shift.bind(data);
    data.shift = async () => {
      const r = await real();
      if (r.ok) r.data.drawer_name = 'Counter 2';
      return r;
    };
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName={null} />);
    await flush(8);
    m.click(m.button('Petty cash', $('.dk-dock')!));
    await flush(6);
    expect($('.tk-sheet__h small')!.textContent).toBe('Since 12:45 PM · Counter 2 drawer · started with Rs 5,000');
  });
});

describe('[05 v1.0.48 QB-11, R2-18] a held drawer is refused before the open-shift panel', () => {
  it('Zain on Counter 1 (Sana’s drawer): "Sana’s shift is open on this drawer" at once — no starting cash, no Open', async () => {
    const data = createFixtureDesk({ scenario: 'no_shift', now: NOW });
    data.shift = async () => ({ ok: false, error: { kind: 'api', status: 404, code: 'SHIFT_NOT_FOUND', details: { drawer_held_by: { staff_name: 'Sana', shift_id: 'SH-SANA' }, device_name: 'Counter 1' } } });
    let opens = 0;
    data.openShift = async () => (opens++, { ok: true, data: { shift_id: 's', opened_at: NOW } });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName={null} />);
    await flush(8);
    expect($('.dk-pay [role="alert"]')!.textContent).toBe('Sana’s shift is open on this drawer');
    expect(m.buttons().some((b) => (b.textContent ?? '').includes('Open shift with'))).toBe(false);
    expect($('.dk-pay .dk-pad')).toBeNull();
    expect(opens).toBe(0);
  });

  it('a free drawer (drawer_held_by null): the open-shift panel as before', async () => {
    const data = createFixtureDesk({ scenario: 'no_shift', now: NOW });
    data.shift = async () => ({ ok: false, error: { kind: 'api', status: 404, code: 'SHIFT_NOT_FOUND', details: { drawer_held_by: null } } });
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    expect(m.button('Open shift with')).not.toBeNull();
  });
});

describe('[05 v1.0.48 QB-11, R2-23] "Part cash, part card": typed digits go to the amount; the card remainder shows live', () => {
  it('T7: typing 4000 fills the amount (never the search); "then about Rs 2,375 by card" before the cash part is taken; Enter goes on', async () => {
    await desk();
    await open('T7');
    m.click(m.button('Part cash, part card'));
    await flush(4);
    for (const k of '4000') await press(k);
    expect(($('input[data-q]') as HTMLInputElement).value).toBe('');
    expect($('.dk-mixed .dk-due .money')!.textContent).toBe('Rs 4,000');
    expect($('.dk-mixed [data-rest]')!.textContent).toBe('Then about Rs 2,375 by card');
    await press('Backspace');
    expect($('.dk-mixed .dk-due .money')!.textContent).toBe('Rs 400');
    await press('0');
    await press('Enter');
    await flush(6);
    expect($('.dk-mixed')).toBeNull();
    expect($('.dk-due .money')!.textContent).toBe('Rs 4,000');
  });
});

describe('[05 v1.0.48 QB-11, R2-15] the tax lines follow the method the bill was paid by; a mixed bill shows both', () => {
  it('Family 2 paid cash + card: "Sales tax · cash 16%" Rs 689.66 and "Sales tax · card 5%" Rs 289.48 (the receipt’s split)', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'paid_today' });
    const real = data.bill.bind(data);
    data.bill = async (ref) => {
      const r = await real(ref);
      if (r.ok && r.data.state === 'closed') {
        const s = r.data.splits[0]!;
        const tax = s.totals.as_paid.taxes[0]!;
        s.totals = {
          ...s.totals,
          as_paid: {
            ...s.totals.as_paid,
            taxes: [
              { ...tax, payment_class: 'cash', rate_bp: 1600, tax_minor: 68_966 },
              { ...tax, payment_class: 'digital', rate_bp: 500, tax_minor: 28_948, mode_ids: ['card'] },
            ],
          },
        };
      }
      return r;
    };
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    m.click(m.button('Paid · my shift', $('.dk-seg')!));
    await flush(8);
    m.click($$('.dk-list .dk-row')[0]);
    await flush(10);
    const rows = $$('.dk-tot__r').filter((r) => r.textContent!.startsWith('Sales tax')).map((r) => r.textContent);
    expect(rows).toEqual(['Sales tax · cash 16%Rs 689.66', 'Sales tax · card 5%Rs 289.48']);
  });

  it('a bill paid in cash on another counter, opened with card picked: the label and figure are both cash (never card 5% with the cash figure)', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'paid_today' });
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    m.click(m.button('Paid · my shift', $('.dk-seg')!));
    await flush(8);
    m.click($$('.dk-list .dk-row')[0]);
    await flush(10);
    const rows = $$('.dk-tot__r').filter((r) => r.textContent!.startsWith('Sales tax')).map((r) => r.textContent);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/^Sales tax · cash 16%/);
  });
});

describe('[05 v1.0.48 QB-11, R2-26] tapping anywhere on the petty amount box focuses its field', () => {
  it('a tap on the box (not the field) puts the cursor in the amount', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: clock, flows: 'none' });
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
    await flush(8);
    m.click(m.button('Petty cash', $('.dk-dock')!));
    await flush(6);
    const box = $$('.tk-sheet .dk-fld').find((f) => f.querySelector('label')!.textContent === 'Amount')!.querySelector('.dk-in') as HTMLElement;
    (document.activeElement as HTMLElement | null)?.blur();
    m.click(box);
    expect(document.activeElement).toBe(box.querySelector('input'));
  });
});

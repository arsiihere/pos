import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, type DeskScreenProps } from './DeskScreen';
import { createFixtureDesk, type FixtureScenario } from './testing/desk-fake';

// 05 v1.0.43 DU-1 – DU-14, DU-27: every state of CHANGES §4 for the desk home / bill / pay (empty, normal, rush,
// offline, error, waiting, Urdu) on the PHASE 1 fixture adapter (frames' data: 2:04 PM, T7 Bilal Rs 6,624 / 5,996).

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

async function desk(scenario: FixtureScenario = 'normal', over: Partial<DeskScreenProps> = {}) {
  const data = createFixtureDesk({ scenario, now: NOW });
  m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" {...over} />);
  await flush(8);
  return data;
}
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const rowIds = () => $$('.dk-row .dk-id').map((e) => e.textContent);
const press = async (key: string) => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
  await flush(6);
};
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(6);
  clock += 700; // past the 600 ms key lock
};

describe('[05 v1.0.43 DU-2] rail · To pay (DeskHome)', () => {
  it('groups: waiting to pay oldest first, then waiting for a manager, then still eating', async () => {
    await desk();
    expect($$('.tk-sec').map((s) => s.textContent)).toEqual(['Waiting to pay · longest first8', 'Waiting for a manager1', 'Still eating · no bill asked1']);
    expect(rowIds().slice(0, 8)).toEqual(['T4+T5', '50', 'T7', 'LEA 4471', 'T9', 'T11', 'T2', '61']);
  });

  it('a row: title · who, type · age, chips, amount (amber ≥ 6 min, red ≥ 10)', async () => {
    await desk();
    const t4 = $$('.dk-row')[0]!;
    expect(t4.querySelector('.dk-row__m b')!.textContent).toBe('Table 4 + 5 · Hamza');
    expect(t4.textContent).toContain('asked 14 min');
    expect(t4.querySelector('.dk-age--hot')).not.toBeNull();
    expect(t4.textContent).toContain('Part paid');
    expect(t4.textContent).toContain('Already paid Rs 1,462');
    expect(t4.querySelector('.dk-row__r .money')!.textContent).toBe('Rs 2,192');
    const t7 = $$('.dk-row')[2]!;
    expect(t7.querySelector('.dk-age--warm')!.textContent).toBe('asked 9 min');
    expect($$('.dk-row')[6]!.textContent).toContain('Void waiting');
    expect($$('.dk-row')[5]!.textContent).toContain('Ready');
    expect($('.dk-row--wait')!.textContent).toContain('Waiting for manager');
    expect($('.dk-row--quiet')!.textContent).toContain('open 34 min');
  });

  it('the idle bill column, no method before a bill (DeskHome)', async () => {
    await desk();
    expect($('.dk-idle')!.textContent).toContain('Tap a bill, or type its number');
    expect($$('.dk-method').every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect($('.dk-paid')!.textContent).toContain('Pick cash, card or QR first');
  });

  it('takings strip: card · my shift, bills, still to pay; never the cash', async () => {
    await desk();
    expect($('.dk-take')!.textContent).toContain('Card · my shiftRs 48,200');
    expect($('.dk-take')!.textContent).toContain('Bills · my shift132');
    expect($('.dk-take')!.textContent).not.toContain('Cash in drawer');
  });

  it('reports the waiting count for the shell tab (02b v1.0.37 SH-1)', async () => {
    let n = -1;
    await desk('normal', { onCount: (x) => (n = x) });
    expect(n).toBe(9);
  });
});

describe('[05 v1.0.43 DU-6, DU-8] bill · pick a method (DeskBill)', () => {
  it('opens T7: header, actions, lines, tax by method; ⚠️ 05 v1.0.50 S7: no one-tap service charge row (the setting is off: no row at all)', async () => {
    await desk();
    await open('T7');
    expect($('.dk-bh h1')!.textContent).toBe('Table 7');
    expect($('.dk-bh__m')!.textContent).toContain('by Bilal');
    expect($('.dk-bh__m')!.textContent).toContain('Bill asked 1:55 PM');
    expect($$('.dk-acts .tk-btn').map((b) => b.textContent)).toEqual(['Split S', 'Discount', 'Check bill', 'More']);
    expect($$('.dk-ln').length).toBe(6);
    expect($('.dk-lines__h')!.textContent).toContain('15 items');
    expect($('.dk-svc__b')).toBeNull();
    expect($('[data-svc-row]')).toBeNull();
    // ⚠️ 05 v1.0.57 P3 (R6-25): no method picked → the cash tax line WITH its amount (never "16% · 5%" alone)
    expect($('.dk-tot')!.textContent).toContain('Sales tax · cash 16%Rs 914');
    expect($('.dk-tot')!.textContent).not.toContain('16% · 5%');
    expect($$('.dk-method').map((b) => b.querySelector('.money')!.textContent)).toEqual(['Rs 6,624', 'Rs 5,996', 'Rs 5,996']);
  });

  // ⚠️ 05 v1.0.50 S7 supersedes DB-6's one tap (DeskServiceCharge): the charge is the branch's setting
  it('[05 v1.0.50 S7] the branch charge on T7: a plain row (no add / remove tap), the method totals include it', async () => {
    const data = await desk();
    data.setServiceOn('bill-seat-T7', true);
    await open('T7');
    expect($('[data-svc-row]')!.textContent).toContain('Service charge 5%');
    expect($('[data-svc-row] button')).toBeNull();
    expect($$('.dk-method')[0]!.querySelector('.money')!.textContent).toBe('Rs 6,955');
  });
});

describe('[05 v1.0.43 DU-9, DU-12] cash (DeskPayCash, DeskPayCashShort, DeskPaid, DeskCashConfirm)', () => {
  // ⚠️ 05 v1.0.50 S4: the round-the-change helper is removed (was asserted here: "take Rs 24 more → give back Rs 3,400")
  it('notes, live change in notes, big-note hint; no round-the-change helper (05 v1.0.50 S4)', async () => {
    await desk();
    await open('T7');
    await press('/');
    expect($('.dk-due .money')!.textContent).toBe('Rs 6,624');
    expect($$('.tk-notes button').map((b) => b.textContent)).toEqual(['ExactRs 6,624', 'Rs 7,000', 'Rs 10,000', '']);
    m.click($$('.tk-notes button')[2]);
    await flush();
    expect($('.tk-change .money')!.textContent).toBe('Rs 3,376');
    expect($('.dk-give')!.textContent).toContain('3 × 1,000');
    expect($('.dk-give')!.textContent).toContain('Check the 5,000 note');
    expect($('.dk-tip')).toBeNull();
    expect($('.dk-pay')!.textContent).not.toContain('Round the change');
    expect($('.dk-tot__r--big')!.textContent).toBe('Total in cashRs 6,624');
  });

  it('short: Paid off with "Short by"', async () => {
    await desk();
    await open('T7');
    await press('/');
    for (const k of '6000') await press(k);
    expect($('.tk-change--short .money')!.textContent).toBe('Rs 624');
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    expect($('.dk-paid')!.textContent).toBe('Short by Rs 624');
  });

  it('Paid: change huge, the next bill on Enter only (never by itself while change is due)', async () => {
    const data = await desk();
    await open('T7');
    await press('/');
    for (const k of '10000') await press(k);
    await press('Enter');
    await flush(10);
    expect($('.dk-done__hero')!.textContent).toContain('Paid · Rs 6,624 · Cash');
    expect($('.dk-done__change .money')!.textContent).toBe('Rs 3,376');
    expect($('.dk-facts')!.textContent).toContain('AC1-S000419');
    expect($('.dk-next')!.textContent).toContain('press Enter when the change is in their hand');
    expect($('[data-next]')!.textContent).toContain('Next bill: T4+T5');
    expect(rowIds()).not.toContain('T7');
    expect((await data.billsToday({})).ok).toBe(true);
    clock += 700;
    await press('Enter');
    await flush(8);
    expect($('.dk-bh h1')!.textContent).toBe('Table 4 + 5');
    expect($('.dk-done')).toBeNull();
  });

  it('change above Rs 5,000 asks "Is that right?" with the safe button first (DG-8)', async () => {
    await desk();
    await open('T7');
    await press('/');
    for (const k of '66240') await press(k);
    await press('Enter');
    expect($('.tk-dlg h2')!.textContent).toBe('Is that right?');
    expect($('.tk-dlg p')!.textContent).toBe('Customer gave Rs 66,240 for Rs 6,624 — change Rs 59,616. That is more change than the biggest note.');
    expect($$('.tk-dlg__acts button').map((b) => b.textContent)).toEqual(['No, fix the amount', 'Yes, give Rs 59,616 change']);
    m.click($$('.tk-dlg__acts button')[1]);
    await flush(10);
    expect($('.dk-done__change .money')!.textContent).toBe('Rs 59,616');
  });

  it('keys are ignored for 600 ms after a bill opens', async () => {
    await desk();
    m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === 'T7'));
    await flush(6);
    await press('/');
    expect($('.dk-method.is-sel')).toBeNull();
    clock += 600;
    await press('/');
    expect($('.dk-method.is-sel')!.textContent).toContain('Cash');
  });
});

// ⚠️ 05 v1.0.50 S1: Card → code → Paid — no "on the machine" lane, no busy machine (frames DeskPayCard's machine lines
// and DeskCardBusy no longer match)
describe('[05 v1.0.43 DU-10; 05 v1.0.50 S1] card (DeskPayCard, DeskCardBadCode, CardDeclinedCheck)', () => {
  it('[05 v1.0.50 S1] Card → a 6-character code with letters, upper-cased → Paid; no machine lane', async () => {
    await desk();
    await open('T7');
    await press('*');
    expect($('.dk-lane')).toBeNull();
    expect($('.dk-due .money')!.textContent).toBe('Rs 5,996');
    for (const k of '48k2') await press(k);
    expect($('[data-code]')!.textContent).toBe('48K2');
    expect($('.dk-ref--err')).not.toBeNull();
    expect($('.dk-fld small')!.textContent).toBe('6 characters needed — you typed 4');
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    for (const k of '91') await press(k);
    expect($('.dk-ref--err')).toBeNull();
    await press('Enter');
    await flush(10);
    expect($('.dk-facts')!.textContent).toContain('Card · code 48K291');
  });

  it('[05 v1.0.50 S1] a second card bill right after another: no "machine is with T9", no busy; its own code pays it', async () => {
    await desk();
    await open('T9');
    await press('*');
    clock += 80_000;
    await open('T11');
    await press('*');
    expect(m.text()).not.toContain('Card machine is with');
    expect($$('.dk-row').find((r) => r.textContent?.includes('Owais'))!.textContent).not.toContain('On card machine');
    for (const k of 'AB1234') await press(k);
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBeNull();
  });

  it('"Card declined" asks whether the slip said APPROVED first', async () => {
    await desk();
    await open('T7');
    await press('*');
    m.click(m.button('Card declined'));
    expect($('.tk-dlg p')!.textContent).toBe('Did the slip say APPROVED? If yes, don’t charge again — type the code.');
  });
});

describe('[05 v1.0.43 DU-11] QR / wallet (DeskPayQR)', () => {
  it('pick the app, its QR goes to the customer screen, reference required, then To verify', async () => {
    const data = await desk('normal', { qrImage: () => <svg data-qr /> });
    await open('T7');
    await press('-');
    expect($$('.dk-reasons button').map((b) => b.textContent)).toEqual(['Easypaisa', 'JazzCash', 'Bank / Raast']);
    expect($('.dk-qrbox')!.textContent).toContain('Easypaisa QR on the customer screen');
    expect(data.lastShown()).toEqual({ kind: 'pay', mode_id: 'easypaisa', amount_minor: 599_600 });
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
    for (const k of 'TID7041') await press(k);
    // ⚠️ 12 v1.6 (owner D-12 2026-12-21; R3-16): no tax adapter → "Final bill", the rest small (was "Paid · to verify · print receipt")
    expect($('.dk-paid [data-final-bill]')!.textContent).toBe('Final bill');
    expect($('.dk-paid [data-final-sub]')!.textContent).toBe('to verify · print receipt');
    await press('Enter');
    await flush(10);
    expect($('.dk-done')).not.toBeNull();
    // QA7-2: Paid → "Thank you · Rs X" (the money the close took)
    expect(data.lastShown()).toMatchObject({ kind: 'paid' });
  });
});

describe('[05 v1.0.43 DU-3] search (DeskSearch, DeskSearchPhone)', () => {
  it('digits type into search; "7" finds T7, LEA 4471, 57; Enter opens the top match', async () => {
    await desk('search');
    await press('7');
    expect(($('[data-q]') as HTMLInputElement).value).toBe('7');
    expect($('.tk-sec')!.textContent).toBe('3 found');
    expect(rowIds()).toEqual(['T7', 'LEA 4471', '57']);
    await press('Enter');
    expect($('.dk-bh h1')!.textContent).toBe('Table 7');
    await press('Escape');
  });

  it('4 digits that match no bill look at the phone: "Phone ending 8812", masked', async () => {
    await desk('search');
    for (const k of '8812') await press(k);
    expect($('.tk-sec')!.textContent).toContain('Phone ending 8812');
    expect(rowIds()).toEqual(['57']);
    expect($('.dk-row')!.textContent).toContain('•••• 8812');
    expect($('.tk-hint')!.textContent).toBe('Last 4 digits, 03xx… or +92… all work');
  });
});

describe('[05 v1.0.43 DU-27] empty · rush · offline · error states', () => {
  it('empty (DeskEmpty)', async () => {
    await desk('empty');
    expect($('.tk-empty')!.textContent).toContain('No bills to pay');
    expect($('.dk-seg .tk-chip')!.textContent).toBe('0');
  });

  it('rush: dense rows (DeskRush); ⚠️ 05 v1.0.70 QA7-2 flake root cause: EVERY open bill is on the rail — no "{n} more" cut', async () => {
    const fx = await desk('rush');
    expect($('.dk-list--dense')).not.toBeNull();
    // the hub's open bills, every one listed (the asked ones past the 13th were behind "{n} more": a new token on a busy
    // hub — auto rush at 12 asked — was not on the rail)
    const all = (await fx.openBills()) as { ok: true; data: { bills: Array<{ identifier: string }> } };
    expect($$('.dk-row').length).toBe(all.data.bills.length);
    expect($$('.dk-row:not(.dk-row--quiet)').length).toBeGreaterThan(13);
    expect($('.tk-sec__end')?.textContent ?? '').not.toContain('more');
  });

  it('⚠️ 05 v1.0.68 QA7-2: clear search → full list (the not-asked bill found by the search stays on the rail)', async () => {
    await desk('rush');
    const before = rowIds();
    expect(before).toContain('T3');
    await press('3');
    expect(rowIds()).toContain('T3');
    // cleared by emptying the field (the e2e's fill(''))
    const q = $('[data-q]') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(q, '');
      q.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush(6);
    expect(rowIds()).toEqual(before);
    // and by Esc
    await press('3');
    await press('Escape');
    expect(($('[data-q]') as HTMLInputElement).value).toBe('');
    expect(rowIds()).toEqual(before);
  });

  it('offline: banner, list as of, money actions off (DeskOffline)', async () => {
    await desk('normal', { online: false });
    expect($('.tk-banner--danger')!.textContent).toContain('Hub offline — no money can be taken.');
    await open('T7');
    expect($$('.dk-method').every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect($('.dk-why--danger')!.textContent).toContain('Hub offline — payments are off until it’s back');
    expect($$('.dk-acts .tk-btn').every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
  });

  it('error: "Bills didn’t load" with Try again (DeskError)', async () => {
    const data = await desk('error');
    expect($('.tk-empty')!.textContent).toContain('Bills didn’t load');
    data.setScenario('normal');
    m.click(m.button('Try again'));
    await flush(6);
    expect($$('.dk-row').length).toBeGreaterThan(0);
  });
});

describe('[05 v1.0.43 DU-6, DU-12, DU-13] guards and errors', () => {
  it('void waiting: Paid off with the reason (DeskBlocked)', async () => {
    await desk();
    await open('T2');
    await press('/');
    expect($('.dk-why')!.textContent).toContain('Can’t close yet: 1 void is waiting for a manager');
    expect($('.dk-ln .tk-chip--warn')!.textContent).toBe('Void waiting');
  });

  it('the bill changed while paying: red banner with the new total, Paid off (DeskTotalChanged)', async () => {
    const data = await desk();
    await open('T7');
    await press('/');
    for (const k of '10000') await press(k);
    data.setScenario('total_changed');
    await press('Enter');
    // DU-32 (A-9): the hub's new figure in a neutral text — never "a void was approved" when the hub gave no reason
    expect($('.tk-banner--danger')!.textContent).toBe('Bill changed — now Rs 6,910. Nothing was taken; check the amount and take it again');
    expect($('.tk-banner--danger')!.textContent).not.toContain('void');
    expect($('.dk-paid')!.getAttribute('aria-disabled')).toBe('true');
  });

  it('already paid at another desk: nothing taken here (DeskPaidElsewhere)', async () => {
    const data = await desk();
    await open('T7');
    await press('/');
    for (const k of '10000') await press(k);
    data.setScenario('paid_elsewhere');
    await press('Enter');
    // 05 v1.0.45 DU-35 (05 v1.0.44 DB-39): who and when, from the refusal (⚠️ 05 v1.0.50 S2 (6): + void a card charged here)
    expect($('.tk-banner--danger')!.textContent).toBe('Ali paid this at 2:03 PM. If you charged a card, cancel that charge now.');
    expect($('.dk-bh__m .tk-chip--ok')!.textContent).toContain('Paid · Rs 6,624');
  });

  it('receipt did not print: Print on… (DeskPrintFailed)', async () => {
    const data = await desk();
    data.setScenario('print_failed');
    await flush(4);
    await open('T7');
    await press('*');
    for (const k of '48K291') await press(k);
    await press('Enter');
    await flush(10);
    expect($('.dk-facts')!.textContent).toContain('Receipt didn’t print — printer out of paper');
    expect(m.button('Print on…')).toBeTruthy();
  });

  it('no bill printer on the route: says so, not "out of paper" (DeskPrintFailed; DU-32, build-shots A-12)', async () => {
    const data = await desk();
    data.setScenario('no_printer');
    await flush(4);
    await open('T7');
    await press('*');
    for (const k of '48K291') await press(k);
    await press('Enter');
    await flush(10);
    expect($('.dk-facts')!.textContent).toContain('No bill printer is set up — show the screen to the customer');
    expect($('.dk-facts')!.textContent).not.toContain('out of paper');
    expect(m.button('Print on…')).toBeTruthy();
  });

  it('a receipt that printed: the printing line, no Print on… (DeskPaid)', async () => {
    // ⚠️ 05 v1.0.81 QA21-5: the printer has not answered yet (the fake's normal printer now prints at once)
    await desk('print_silent');
    await open('T7');
    await press('*');
    for (const k of '48K291') await press(k);
    await press('Enter');
    await flush(10);
    expect($('.dk-facts')!.textContent).toContain('Receipt printing');
    expect([...m.container.querySelectorAll('button')].some((b) => b.textContent === 'Print on…')).toBe(false);
  });

  it('no shift: the desk is the open-shift card (DeskNoShift)', async () => {
    await desk('no_shift');
    expect($('.dk-q')!.textContent).toBe('Open your shift to start taking money');
    expect($('.dk-chips .is-sel')!.textContent).toBe('Rs 5,000');
    m.click(m.button('Drawer is empty'));
    expect($('.dk-in .money')!.textContent).toBe('Rs 0');
    m.click(m.button('Open shift with'));
    await flush(8);
    expect($('.dk-q')!.textContent).toBe('How are they paying?');
  });

  it('drawer in another person’s shift: banner, cash off, card on (DeskDrawerOther)', async () => {
    await desk('drawer_other');
    expect($('.tk-banner--warn')!.textContent).toContain('This drawer is in Ali’s shift.');
    await open('T7');
    const [cash, card] = $$('.dk-method');
    expect(cash!.getAttribute('aria-disabled')).toBe('true');
    expect(cash!.textContent).toContain('Cash off · not your drawer');
    expect(card!.getAttribute('aria-disabled')).toBeNull();
  });

  it('day not started: payments off, the shell shows the day banner (DeskNoDay)', async () => {
    await desk('normal', { dayOpen: false });
    await open('T7');
    expect($$('.dk-method').every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    await press('/');
    expect($('.dk-method.is-sel')).toBeNull();
  });

  it('drawer over the limit: "Cash drop" banner, no amount (DeskCashDrop)', async () => {
    await desk('drop_prompt');
    expect($('.tk-banner--warn')!.textContent).toBe('Drawer is above the limit — do a cash drop to the safeCash drop');
  });

  it('a POSB: scan opens that bill from anywhere (DeskScanOpened)', async () => {
    await desk();
    const code = 'POSB:S' + 'bill-seat-T7'.slice(-8).toUpperCase();
    for (const k of code) await press(k);
    await press('Enter');
    await flush(8);
    expect($('.dk-scanflash')!.textContent).toBe('Scanned · T7 opened');
    expect($('.dk-bh h1')!.textContent).toBe('Table 7');
  });

  it('[05 v1.0.60 QA7-27; R7-27] a POSB: code that matches no bill says "Not found" — never silence', async () => {
    await desk();
    for (const k of 'POSB:SZZZZZZZZ') await press(k);
    await press('Enter');
    await flush(8);
    expect($('.dk-scanflash')).toBeNull();
    expect(document.body.textContent).toContain('Not found · POSB:SZZZZZZZZ');
  });
});

describe('[05 v1.0.43 DU-29] Urdu RTL (DeskUrdu)', () => {
  it('every desk string from the Urdu table; money stays LTR', async () => {
    setLanguage('ur');
    await desk();
    await open('T7');
    await press('/');
    expect($('.tk-sec')!.textContent).toContain('ادائیگی کے انتظار میں');
    expect($('.dk-due span')!.textContent).toContain('ادا کرنا ہے');
    expect($('.dk-due .money')!.getAttribute('dir')).toBe('ltr');
  });
});

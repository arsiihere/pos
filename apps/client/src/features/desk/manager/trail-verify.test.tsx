import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { createManagerFixture, type ManagerFixture } from '../testing/manager-fake';
import type { TrailRow } from '../data/manager-types';
import { MoneyTrail } from './MoneyTrail';
import { ToVerify } from './ToVerify';
import { ShellContext } from '../../staff/shell/hooks';

// 05 v1.0.43 DU-23 (frames MoneyTrail, ToVerify; CHANGES D-15, D-22, D-26; CHANGES §4 row To verify): the money trail
// with its flags (05 v1.0.41 DB-15) and filters by kind (incl. Service charge, Flags); To verify (DB-4) with Matched /
// Not received (VerifyPayment, DB-28: "Not received" raises the reopen request on the hub).

const PKT = 5 * 3_600_000;
const NOW = Date.UTC(2026, 10, 28, 9, 4);
let m: Mounted;
let data: ManagerFixture;
let nav: ReturnType<typeof vi.fn<(path: string) => void>>;
let toast: ReturnType<typeof vi.fn<(t: { text: string; tone: 'ok' | 'warn' }) => void>>;
beforeEach(() => {
  m = mount();
  nav = vi.fn<(path: string) => void>();
  toast = vi.fn<(t: { text: string; tone: 'ok' | 'warn' }) => void>();
  data = createManagerFixture();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const cells = (tr: HTMLElement) => [...tr.querySelectorAll('td')].map((c) => c.textContent);
function typeInto(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('[05 v1.0.43 DU-23; D-15, D-26] Money trail (frame MoneyTrail)', () => {
  async function trail(online = true, app = false) {
    const page = <MoneyTrail data={data} online={online} now={() => NOW} utcOffsetMs={PKT} onNavigate={nav} toast={toast} />;
    m.render(app ? <ShellContext.Provider value={{ config: { subscribe: () => () => {}, snapshot: () => ({ delivery: { rider_app_enabled: true } }) } } as never}>{page}</ShellContext.Provider> : page);
    await flush(8);
  }

  it('every money change: time · what (+ its flag) · bill · amount · reason · asked by (device) · approved by (device)', async () => {
    await trail();
    expect($('.dk-h h1')!.textContent).toBe('Money trail');
    expect($$('.dk-tbl th').map((h) => h.textContent)).toEqual(['Time', 'What', 'Bill', 'Amount', 'Reason', 'Asked by', 'Approved by']);
    const rows = $$('.dk-tbl tbody tr');
    expect(rows).toHaveLength(9);
    expect(cells(rows[0]!)).toEqual(['2:09 PM', 'Reopen⚑ after bill printed', 'T7 · AC1-S000419', 'Rs 1,682', 'Customer returned an item', 'SanaKiosk 1', 'ImranImran’s phone']);
    expect(cells(rows[2]!)).toEqual(['2:02 PM', 'Drawer opened', '—', '—', 'Change for a note', 'SanaKiosk 1', 'no approval needed']);
    expect(cells(rows[7]!)[1]).toBe('Payment removed⚑ payment removed');
  });

  it('filters by kind: the frame order; Flags keeps the flagged rows; Service charge its rows', async () => {
    await trail();
    expect($$('.dk-filters button').map((b) => b.textContent)).toEqual([
      'All', 'Flags', 'Discount', 'Free item', 'Void', 'Removed after check bill', 'Reopen', 'Returns', 'Payment removed', 'Service charge', 'Advances', 'Cash difference', 'Drawer opened',
    ]); // ⚠️ 05 v1.0.94 D7G-2: + Removed after check bill (after Void). ⚠️ 05 v1.0.48 QB-10: the filter holds the on AND off rows ("Service charge", was "Service charge off")
    expect($('.dk-filters .is-sel')!.textContent).toBe('All');
    m.click(m.button('Flags'));
    expect($$('.dk-tbl tbody tr').map((r) => r.querySelector('td')!.textContent)).toEqual(['2:09 PM', '1:48 PM', '12:20 PM']);
    m.click(m.button('Service charge'));
    expect($$('.dk-tbl tbody tr').map((r) => cells(r)[2])).toEqual(['T14 · +5%']);
    m.click(m.button('Discount'));
    expect($$('.dk-tbl tbody tr')).toHaveLength(2);
  });

  it('[05 v1.0.48 QB-10, R2-13 R2-20; QB-1] "Service charge on" and "Service charge off" each one row (the Service charge filter keeps both); the device column is the row’s device (⚠️ 05 v1.0.50 S1: the stray card charge row removed with the card machines)', async () => {
    const row = (over: Partial<TrailRow>): TrailRow => ({ id: 'X', at: NOW, kind: 'service', bill_id: 'B-12', bill: 'T12', amount_minor: 50_500, reason: '', asked: { name: 'Sana', device: 'Counter 1' }, approved: null, ...over });
    data.moneyTrail = async () => ({
      ok: true,
      data: [
        row({ id: 'ON2', on: true }),
        row({ id: 'OFF', on: false, reason: 'billing.sc.reason.service_complaint', approved: { name: 'Imran', device: null } }),
        row({ id: 'ON1', on: true }),
      ],
    });
    await trail();
    expect($$('.dk-tbl tbody tr').map((r) => cells(r).slice(1))).toEqual([
      ['Service charge on', 'T12', 'Rs 505', '', 'SanaCounter 1', 'no approval needed'],
      ['Service charge off', 'T12', 'Rs 505', 'Service complaint', 'SanaCounter 1', 'Imran'],
      ['Service charge on', 'T12', 'Rs 505', '', 'SanaCounter 1', 'no approval needed'],
    ]);
    m.click(m.button('Service charge'));
    expect($$('.dk-tbl tbody tr').map((r) => cells(r)[1])).toEqual(['Service charge on', 'Service charge off', 'Service charge on']);
  });

  it('[12r v0.12 DP-12, QA R-35] one payment counts once in By person, by the answer that stands, on its own line "Not received"; a charge taken off comes off the one who put it on', async () => {
    const row = (over: Partial<TrailRow>): TrailRow => ({ id: 'X', at: NOW, kind: 'not_received', bill_id: 'B-1', bill: 'D123', amount_minor: 157_500, reason: '', asked: { name: 'Hamza', device: 'Counter 1' }, approved: null, ...over });
    data.moneyTrail = async () => ({
      ok: true,
      data: [
        row({ id: 'A3', carried: 'Not received: the restaurant', stands: true }),
        row({ id: 'L', kind: 'rider_charge', on: false, item: 'R1', amount_minor: 174_000, reason: 'Kashif', asked: { name: 'Imran', device: null } }),
        row({ id: 'A2', carried: 'Not received: Kashif', stands: false }),
        row({ id: 'C', kind: 'rider_charge', on: true, item: 'R1', amount_minor: 174_000, reason: 'Kashif' }),
        row({ id: 'B', bill: 'D80', carried: 'Not received: Sana', stands: false }),
        row({ id: 'G', kind: 'door_back', amount_minor: 736_000, reason: 'The customer' }),
      ],
    });
    await trail(true, true);
    expect($$('.dk-tbl tbody tr').map((r) => [cells(r)[1], cells(r)[3]])).toEqual([
      ['Not received: the restaurant', 'Rs 1,575'],
      ["Rider's charge taken off", '−Rs 1,740'],
      ['Not received: Kashif', 'Rs 1,575'],
      ['Payment at the door charged to the rider', 'Rs 1,740'],
      ['Not received: Sana', 'Rs 1,575'],
      ['Payment at the door returned', 'Rs 7,360'],
    ]);
    expect($$('.dk-side [data-person]').map((p) => p.getAttribute('data-person'))).toEqual(['Hamza']);
    expect($$('.dk-side [data-person-kind]').map((k) => k.textContent)).toEqual(['Not receivedRs 1,575', 'Payment at the door charged to the riderRs 0', 'Payment at the door returnedRs 7,360']);
    // ⚠️ 12r v0.12 SW-3, SW-4: off, the side column has main's words; a door payment's answers still count once
    m.render(<></>);
    await trail();
    expect($$('.dk-side [data-person-kind]').map((k) => k.textContent)[0]).toBe('Payment removedRs 1,575');
  });

  it('[05 v1.0.47 QA-6, QA-12, QA-29; F33 F17 F18] Not received rows; the device column; the QA reason codes read as labels; the Payment removed filter keeps Not received', async () => {
    const row = (over: Partial<TrailRow>): TrailRow => ({ id: 'X', at: NOW, kind: 'void', bill_id: 'B-1', bill: 'T2', amount_minor: 90_000, reason: '', asked: { name: 'Sana', device: 'Counter 1' }, approved: null, ...over });
    data.moneyTrail = async () => ({
      ok: true,
      data: [
        row({ id: 'NR', kind: 'not_received', bill: 'Token 8', amount_minor: 168_000, reason: 'desk.nr.reason.not_in_account', asked: { name: 'Imran', device: 'Imran phone' } }),
        row({ id: 'V', reason: 'audit.reason.customer_changed_mind', approved: { name: 'Imran', device: null } }),
        row({ id: 'D', kind: 'discount', bill: 'T7', reason: 'disc.r.regular', amount_minor: 57_100 }),
      ],
    });
    await trail();
    const rows = $$('.dk-tbl tbody tr').map(cells);
    expect(rows[0]).toEqual(['2:04 PM', 'Not received', 'Token 8', 'Rs 1,680', 'Not in the account', 'ImranImran phone', 'no approval needed']);
    expect(rows[1]![4]).toBe('Customer changed mind');
    expect(rows[1]![5]).toBe('SanaCounter 1');
    expect(rows[2]![4]).toBe('Regular customer');
    expect(rows.flat().join(' ')).not.toMatch(/customer_changed_mind|regular_customer|not_in_account/);
    m.click(m.button('Payment removed'));
    expect($$('.dk-tbl tbody tr').map((r) => cells(r)[1])).toEqual(['Not received']);
  });

  it('by person: count and Σ of what each asked for', async () => {
    await trail();
    // ⚠️ 05 v1.0.65 QA10-18 (R10-18): the head is the name and the count; each kind is its own line, never netted
    expect($$('.dk-side [data-person] > .dk-kv:first-child').map((k) => k.textContent)).toEqual(['Sana· 4', 'Ali· 3', 'Zain· 1', 'Hamza· 1']);
    expect($$('.dk-side [data-person]').map((p) => [...p.querySelectorAll('[data-person-kind]')].map((k) => k.textContent))).toEqual([
      ['ReopenRs 1,682', 'DiscountRs 571', 'Drawer openedRs 0', 'Service chargeRs 380'],
      ['DiscountRs 24', 'Cash differenceRs 550', 'Payment removedRs 2,730'],
      ['VoidRs 900'],
      ['Free itemRs 430'],
    ]);
  });
});

describe('[05 v1.0.43 DU-23; DB-4, D-22] To verify (frame ToVerify)', () => {
  async function verify(online = true) {
    m.render(<ToVerify data={data} online={online} now={() => NOW} utcOffsetMs={PKT} onNavigate={nav} toast={toast} />);
    await flush(8);
  }

  it('wallet / bank payments: time, bill, wallet, reference, amount, taken by, state; Matched / Not received on the waiting ones', async () => {
    await verify();
    expect($$('.dk-tbl th').map((h) => h.textContent)).toEqual(['Time', 'Bill', 'Wallet', 'Reference', 'Amount', 'Taken by', 'State', 'What']);
    const rows = $$('.dk-tbl tbody tr');
    expect(rows).toHaveLength(6);
    expect(cells(rows[0]!)).toEqual(['2:06 PM', 'T7', 'Easypaisa', 'TID 7041 3392 18', 'Rs 5,996', 'Sana', 'To verify', 'Not receivedMatched']); // ⚠️ 05 v1.0.88 QA24-17: Not received first, Matched at the far end
    expect(rows[0]!.classList.contains('is-sel')).toBe(true);
    // ⚠️ 05 v1.0.86 QA23-12: an answered row keeps the buttons' room — hidden and inert — so no row moves
    expect(cells(rows[3]!).slice(6)).toEqual(['Matched', 'Not receivedMatched']);
    expect(cells(rows[5]!).slice(6)).toEqual(['Not received', 'Not receivedMatched']);
    for (const r of [rows[3]!, rows[5]!]) {
      expect(r.querySelector('.dk-ver-acts.is-done')!.getAttribute('aria-hidden')).toBe('true');
      expect([...r.querySelectorAll('button')].every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    }
    expect(rows[0]!.querySelector('.dk-ver-acts.is-done')).toBeNull();
    expect($('.dk-side .dk-card')!.textContent).toBe('To verifyEasypaisa· 1Rs 5,996JazzCash· 1Rs 1,270Bank / Raast· 1Rs 1,1543 to verify · Rs 8,420Not ticked by day close → carried to tomorrow’s list, never dropped.');
  });

  it('Matched → VerifyPayment verified; the list is read again', async () => {
    await verify();
    m.click(m.button('Matched', $$('.dk-tbl tbody tr')[0]!));
    await flush(6);
    expect(data.calls).toEqual([{ kind: 'VerifyPayment', payload: { payment_id: 'P-1', outcome: 'verified' } }]);
    expect(cells($$('.dk-tbl tbody tr')[0]!).slice(6)).toEqual(['Matched', 'Not receivedMatched']); // ⚠️ 05 v1.0.86 QA23-12: room kept (05 v1.0.88 QA24-17 order)
    expect($$('.dk-tbl tbody tr')[0]!.querySelector('.dk-ver-acts.is-done')).not.toBeNull();
  });

  it('[05 v1.0.47 QA-25, F28] Not received never applies on one tap: a confirm with the reason chips and a note; Cancel sends nothing', async () => {
    await verify();
    m.click(m.button('Not received', $$('.dk-tbl tbody tr')[1]!));
    await flush(2);
    expect(data.calls).toEqual([]);
    const dlg = $('[data-not-received]')!;
    expect(dlg.querySelector('h2')!.textContent).toBe('Not received — Rs 1,270 by JazzCash?');
    expect([...dlg.querySelectorAll('.dk-reasons button')].map((b) => b.textContent)).toEqual(['Not in the account', 'Wrong amount', 'Other']);
    // no reason picked: the confirm is off
    const confirm = m.button('Not received', dlg);
    expect(confirm.getAttribute('aria-disabled')).toBe('true');
    m.click(confirm);
    await flush(2);
    expect(data.calls).toEqual([]);
    m.click(m.button('Cancel', dlg));
    expect($('[data-not-received]')).toBeNull();
    expect(data.calls).toEqual([]);
  });

  // ⚠️ 05 v1.0.50 S5 (supersedes F27's "the payment is gone"): the hub marks the payment — it stays listed as Not received
  it('[05 v1.0.47 QA-25, F48; 05 v1.0.50 S5, F27] confirmed: VerifyPayment not_received with the reason (+ note); To verify reads the hub again — the payment stays, marked Not received; the waiting counts drop', async () => {
    await verify();
    expect($('.dk-side .dk-kv--b')!.textContent).toBe('3 to verify · Rs 8,420');
    m.click(m.button('Not received', $$('.dk-tbl tbody tr')[1]!));
    const dlg = $('[data-not-received]')!;
    m.click(m.button('Not in the account', dlg));
    typeInto(dlg.querySelector<HTMLInputElement>('#dk-nr-note')!, 'no SMS from JazzCash');
    m.click(m.button('Not received', dlg));
    await flush(8);
    expect(data.calls).toEqual([{ kind: 'VerifyPayment', payload: { payment_id: 'P-2', outcome: 'not_received', reason_code: 'not_in_account', note: 'no SMS from JazzCash' } }]);
    expect($('[data-not-received]')).toBeNull();
    const rows = $$('.dk-tbl tbody tr');
    expect(rows.map((r) => cells(r)[1])).toEqual(['T7', 'Token 55', 'T12', 'T3', 'Token 41', 'LEA 220']);
    expect(rows[1]!.textContent).toContain('Not received');
    // ⚠️ 05 v1.0.86 QA23-12: its buttons stay (hidden, inert) so the row keeps its height
    expect(rows[1]!.querySelector('.dk-ver-acts.is-done')).not.toBeNull();
    expect([...rows[1]!.querySelectorAll('button')].every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect($('.dk-side .dk-kv--b')!.textContent).toBe('2 to verify · Rs 7,150');
  });

  it('[05 v1.0.47 QA-29, F12] a live bill frame reads To verify again (no navigating away)', async () => {
    let fire: () => void = () => undefined;
    const live = (cb: () => void) => ((fire = cb), () => undefined);
    m.render(<ToVerify data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={nav} toast={toast} live={live} />);
    await flush(8);
    await data.verifyPayment({ payment_id: 'P-1', outcome: 'verified' }); // answered on another screen
    expect(cells($$('.dk-tbl tbody tr')[0]!)[6]).toBe('To verify');
    act(() => fire());
    await flush(8);
    expect(cells($$('.dk-tbl tbody tr')[0]!)[6]).toBe('Matched');
  });

  it('offline: the buttons are off, nothing sent (B12)', async () => {
    await verify(false);
    const b = m.button('Matched', $$('.dk-tbl tbody tr')[0]!);
    expect(b.getAttribute('aria-disabled')).toBe('true');
    m.click(b);
    await flush(2);
    expect(data.calls).toEqual([]);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { createManagerFixture, type ManagerFixture } from '../data/manager-fixture';
import { MoneyTrail } from './MoneyTrail';
import { ToVerify } from './ToVerify';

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

describe('[05 v1.0.43 DU-23; D-15, D-26] Money trail (frame MoneyTrail)', () => {
  async function trail(online = true) {
    m.render(<MoneyTrail data={data} online={online} now={() => NOW} utcOffsetMs={PKT} onNavigate={nav} toast={toast} />);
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
      'All', 'Flags', 'Discount', 'Free item', 'Void', 'Reopen', 'Returns', 'Payment removed', 'Service charge off', 'Advances', 'Cash difference', 'Drawer opened',
    ]);
    expect($('.dk-filters .is-sel')!.textContent).toBe('All');
    m.click(m.button('Flags'));
    expect($$('.dk-tbl tbody tr').map((r) => r.querySelector('td')!.textContent)).toEqual(['2:09 PM', '1:48 PM', '12:20 PM']);
    m.click(m.button('Service charge off'));
    expect($$('.dk-tbl tbody tr').map((r) => cells(r)[2])).toEqual(['T14 · +5%']);
    m.click(m.button('Discount'));
    expect($$('.dk-tbl tbody tr')).toHaveLength(2);
  });

  it('by person: count and Σ of what each asked for', async () => {
    await trail();
    expect($$('.dk-side .dk-kv').map((k) => k.textContent)).toEqual(['Sana· 4Rs 2,633', 'Ali· 3Rs 3,304', 'Zain· 1Rs 900', 'Hamza· 1Rs 430']);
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
    expect(cells(rows[0]!)).toEqual(['2:06 PM', 'T7', 'Easypaisa', 'TID 7041 3392 18', 'Rs 5,996', 'Sana', 'To verify', 'MatchedNot received']);
    expect(rows[0]!.classList.contains('is-sel')).toBe(true);
    expect(cells(rows[3]!).slice(6)).toEqual(['Matched', '']);
    expect(cells(rows[5]!).slice(6)).toEqual(['Not received', '']);
    expect($('.dk-side .dk-card')!.textContent).toBe('To verifyEasypaisa· 1Rs 5,996JazzCash· 1Rs 1,270Bank / Raast· 1Rs 1,1543 to verify · Rs 8,420Not ticked by day close → carried to tomorrow’s list, never dropped.');
  });

  it('Matched → VerifyPayment verified; Not received → flagged; the list is read again', async () => {
    await verify();
    m.click(m.button('Matched', $$('.dk-tbl tbody tr')[0]!));
    await flush(6);
    expect(data.calls).toEqual([{ kind: 'VerifyPayment', payload: { payment_id: 'P-1', outcome: 'verified' } }]);
    expect(cells($$('.dk-tbl tbody tr')[0]!).slice(6)).toEqual(['Matched', '']);
    m.click(m.button('Not received', $$('.dk-tbl tbody tr')[1]!));
    await flush(6);
    expect(data.calls[1]).toEqual({ kind: 'VerifyPayment', payload: { payment_id: 'P-2', outcome: 'flagged' } });
    expect(cells($$('.dk-tbl tbody tr')[1]!).slice(6)).toEqual(['Not received', '']);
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

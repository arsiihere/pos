// S35 f keeps node:* out of the browser code; this test reads the suppliers' CSS from disk (vitest gives an empty .css)
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import type { OwnerLoweredData, OwnerStatementData, OwnerSupplierRow, OwnerSuppliersData, SupplierLineWire } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { matchOwnerRoute } from '../../../app/router';
import { setLanguage } from '../../../i18n';
import { periodOf } from '../../suppliers/format';
import { GuardProvider } from '../guard';
import { button, click, fail, fakeApi, mount, ok, type Call, type Mounted } from '../test-api';
import { OwnerLowered, OwnerStatement, OwnerSuppliers } from './SupplierPages';

// 14 v0.3 §3.8, §3.10 (P-31 – P-33, P-39 – P-41; pictures 36, 37, 45, 46): the owner app's suppliers over a fake cloud.
let m: Mounted;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28, 14, 5) });
  sessionStorage.setItem('owner_access_token', 'A1');
  m = mount();
});
afterEach(() => {
  m.unmount();
  sessionStorage.clear();
  setLanguage('en');
  vi.useRealTimers();
});

const AT = new Date(2026, 11, 28, 14, 5).getTime();
const sup = (over: Partial<OwnerSupplierRow> = {}): OwnerSupplierRow => ({
  supplier_id: 'S1', name: 'Karim Traders', cadence: 'weekly', late_after_days: 7, active: true, balance_minor: 2_500_000, open_bills: 2, late_bills: 0, late_minor: 0, to_follow: 0, oldest_open: '2026-12-16', phone: '03001234567', same_name: false, ...over,
});
const list = (suppliers: OwnerSupplierRow[], over: Partial<OwnerSuppliersData> = {}): OwnerSuppliersData => ({ branch_id: 'B1', today: '2026-12-28', as_of: AT, state: 'ok', total_owed_minor: 46_500_000, total_advance_minor: 0, to_follow: 0, suppliers, ...over });
const row = (over: Partial<SupplierLineWire>): SupplierLineWire => ({
  line_id: 'L1', entry_id: 'E1', kind: 'paid', date: '2026-12-12', debt_minor: -2_750_000, balance_minor: -350_000, amount_minor: null, bill_id: null, bill_date: null, settle: null, source: 'owner', reason: null, what: null, note: null, reference: null,
  by_name: 'Hamza', recorded_at: AT, written_on: null, amount_written: null, approved: false, undoes: null, undone: false, paid: [], items: [], receipt_event_id: null, can_undo: null, can_correct: false, added_after: false, ...over,
});
const page = (rows: SupplierLineWire[]): OwnerStatementData => ({ supplier: { supplier_id: 'S1', name: 'Karim Traders', cadence: 'weekly', late_after_days: 7, active: true, phone: null }, today: '2026-12-28', as_of: AT, state: 'ok', from: '2026-12-01', to: '2026-12-28', before_minor: 1_050_000, after_minor: 2_500_000, balance_minor: 2_500_000, rows, bills: [{ bill_id: 'D1', date: '2026-12-16', amount_minor: 1_300_000, open_minor: 50_000, state: 'part_paid', late: false }] });

const words = (el: Element | null = m.container) => (el?.textContent ?? '').replace(/[\u2060\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
type Kind = 'list' | 'statement' | 'lowered';
async function show(kind: Kind, data: unknown, write: (c: Call) => Response = () => ok({})) {
  const { api, calls } = fakeApi((c) => (c.method === 'GET' ? ok(data) : write(c)));
  const p = { api, branchId: 'B1', branchIds: ['B1'], onBranch: () => {} };
  await m.render(<GuardProvider>{kind === 'list' ? <OwnerSuppliers {...p} /> : kind === 'lowered' ? <OwnerLowered {...p} /> : <OwnerStatement api={api} branchId="B1" supplierId="S1" />}</GuardProvider>);
  return calls;
}
const type = (name: string, value: string) =>
  act(() => {
    const el = m.container.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`)!;
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
const submit = async () => click(m.container.querySelector<HTMLElement>('[data-form="supplier"] [type="submit"]')!);

describe('14 v0.3 P-33 the owner app: Suppliers', () => {
  it('has three pages of one branch', () => {
    expect(matchOwnerRoute('/suppliers')).toEqual({ name: 'suppliers' });
    expect(matchOwnerRoute('/suppliers/lowered')).toEqual({ name: 'suppliers_lowered' });
    expect(matchOwnerRoute('/suppliers/S1')).toEqual({ name: 'supplier', id: 'S1' });
  });

  it('[P7-24] on a phone "Late" and "Not used now" stand on lines of their own', async () => {
    await show('list', list([sup({ late_bills: 1, active: false })]));
    const css = readFileSync(join(__dirname, '../../../../../../packages/ui-kit/components/suppliers-14.css'), 'utf8');
    const phone = css.slice(css.indexOf('@media (max-width: 700px)'));
    expect(m.container.querySelector('[data-supplier="S1"] .kh-red')?.classList.contains('kh-own')).toBe(true);
    expect(phone).toMatch(/\.kh-own \{ display: block; \}/);
    expect([...m.container.querySelectorAll('[data-supplier="S1"] .kh-under')].map(words)).toEqual(['Not used now']);
    expect(css).toMatch(/\.kh-under \{ display: block; \}/);
  });

  it('[P7-21] the internet is back: the page reads again by itself, the words about it go', async () => {
    let cut = true;
    const { api } = fakeApi(() => {
      if (cut) throw new TypeError('Failed to fetch');
      return ok(list([sup()]));
    });
    await m.render(
      <GuardProvider>
        <OwnerSuppliers api={api} branchId="B1" branchIds={['B1']} onBranch={() => {}} />
      </GuardProvider>,
    );
    expect(m.container.querySelector('[data-supplier]')).toBeNull();
    const said = m.container.querySelector('[role="alert"], .pos-banner--danger, .pos-banner--error')?.textContent;
    expect(said).toBeTruthy();
    cut = false;
    await act(() => vi.waitFor(() => expect(api.cloudDown()).toBe(false), { timeout: 3_000 }));
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    expect(m.container.querySelector('[data-supplier="S1"]')).not.toBeNull();
    expect(m.container.textContent).not.toContain(said);
  });

  it('whom we owe: the total with its time, the most first, late in words, an advance as an advance, one at the door to complete', async () => {
    await show('list', list([sup(), sup({ supplier_id: 'S2', name: 'Al-Noor', cadence: 'monthly', late_after_days: 30, balance_minor: 30_000_000, late_bills: 1 }), sup({ supplier_id: 'S3', name: 'Ali', balance_minor: -500_000 }), sup({ supplier_id: 'S4', name: 'Bashir', cadence: null, late_after_days: null, balance_minor: 0 })], { to_follow: 1 }));
    expect(words(m.container.querySelector('[data-part="total"]'))).toBe('We owe, as of 28 Dec, 2:05 PMRs 465,000+ 1 bill without an amount');
    const rows = [...m.container.querySelectorAll('[data-supplier]')];
    expect(rows.map((r) => r.getAttribute('data-supplier'))).toEqual(['S2', 'S1', 'S4', 'S3']);
    expect(words(rows[0]!)).toBe('Al-NoorMonthly, late after 30 days LateRs 300,000Open');
    expect(words(rows[3]!)).toContain('Rs 5,000 advance');
    expect(words(rows[3]!)).not.toMatch(/[-−]/);
    expect(words(m.container.querySelector('[data-incomplete="S4"]'))).toContain('Bashir: added at the door. Complete it: phone, how often, late after.');
  });

  it.each([['loading', 'Still loading'], ['behind', 'Some entries did not arrive']] as const)('[P-32] says when entries are missing: %s', async (state, text) => {
    await show('list', list([], { state }));
    expect(words(m.container.querySelector('[data-fresh]'))).toContain(text);
  });

  it('a new supplier: the late days follow how often, until typed; one key for a retry; a taken name stands under it', async () => {
    let answer: () => Response = () => fail(409, 'SUPPLIER_NAME_TAKEN');
    const calls = await show('list', list([]), () => answer());
    await click([...m.container.querySelectorAll('button')].find((b) => words(b) === '+ New supplier')!);
    type('name', ' Bashir ');
    await submit();
    expect(words()).toContain('Pick how often we pay.');
    type('cadence', 'weekly');
    expect(m.container.querySelector<HTMLInputElement>('[name="late"]')!.value).toBe('7');
    type('late', '10');
    type('cadence', 'monthly');
    expect(m.container.querySelector<HTMLInputElement>('[name="late"]')!.value).toBe('10');
    type('phone', '0300-123 4567');
    await submit();
    expect(words(m.container.querySelector('[name="name"]')!.closest('label'))).toContain('There is already a supplier with this name.');
    answer = () => ok({ supplier: {} });
    await submit();
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts.map((c) => c.body)).toEqual(Array(2).fill({ branch_id: 'B1', name: 'Bashir', phone: '03001234567', cadence: 'monthly', late_after_days: 10 }));
    expect(posts[0]!.key).toBe(posts[1]!.key);
    expect(m.container.querySelector('[data-form="supplier"]')).toBeNull();
  });

  it('[P-39 – P-41] the statement: brought forward, up and down apart, an advance in words, an undone row, one line opened, nothing to undo', async () => {
    const calls = await show('statement', page([
      row({}),
      row({ line_id: 'L2', entry_id: 'D1', kind: 'delivery', date: '2026-12-16', debt_minor: 1_400_000, balance_minor: 1_050_000, amount_minor: 1_400_000, source: null, items: [{ name: 'Rice', unit_name: 'kg', qty_num: 25, qty_den: 2 }], amount_written: { by_name: 'Bilal', written_on: '2026-12-17' } }),
      row({ line_id: 'L3', debt_minor: -100_000, balance_minor: 950_000, source: null, kind: 'reduced', reason: 'sent_back', amount_minor: 1_300_000, bill_date: '2026-12-16', date: '2026-12-20', note: '2 bags were wet', undone: true }),
    ]));
    expect(calls[0]!.url).toContain('supplier_id=S1&from=2026-12-01&to=2026-12-28');
    expect(words(m.container.querySelector('[data-before]'))).toBe('1 DecBalance before 1 DecRs 10,500');
    expect(words(m.container.querySelector('[data-line="L1"]'))).toBe('12 DecOwner paidDebt down 27,500Rs 3,500 advance');
    expect(words(m.container.querySelector('[data-line="L2"]'))).toBe('16 DecDelivery: Riceamount written on 17 DecDebt up 14,000Rs 10,500');
    expect(m.container.querySelector('[data-line="L3"]')!.className).toBe('is-gone');
    expect(words(m.container.querySelector('[data-line="L3"]'))).toContain('undone');
    await click(m.container.querySelector<HTMLElement>('[data-line="L3"] button')!);
    const detail = words(m.container.querySelector('[data-line-detail]'));
    expect(detail).toContain('Rs 1,000Debt down, 20 Dec');
    expect(detail).toContain('Written byHamza, 20 Dec, 2:05 PM');
    expect(detail).toContain('Bill of 16 Dec: Rs 14,000, now Rs 13,000');
    expect(detail).toContain('Reason2 bags were wet');
    expect(detail).toContain('Not changed by this entry');
    expect(m.container.querySelector('[data-line-detail] button')).toBeNull();
    await click(button(m.container, 'Back to the statement'));
    expect(m.container.querySelector('.kh-stm')).not.toBeNull();
  });

  it('[P-33] debt lowered: what, supplier, who, reason, amount; the period asked for', async () => {
    const data: OwnerLoweredData = { today: '2026-12-28', as_of: AT, state: 'ok', rows: [{ line_id: 'L1', what: 'owner_paid', supplier_id: 'S1', supplier_name: 'Al-Noor', amount_minor: 10_000_000, written_on: '2026-12-23', date: '2026-12-22', by_name: 'Bilal', note: 'given at the shop', undone: true }] };
    const calls = await show('lowered', data);
    expect(words(m.container.querySelector('[data-lowered]'))).toBe('Owner paid · Al-Noor (undone)23 Dec, Bilal: given at the shop (about 22 Dec)Rs 100,000');
    expect(words()).toContain('As of 28 Dec, 2:05 PM');
    type('period', 'last_month');
    await act(async () => {});
    expect(calls.at(-1)!.url).toContain('from=2026-11-01&to=2026-11-30');
  });

  it('an advance has its own head; the rows of another period never stand under the new one', async () => {
    let answers = true;
    const { api } = fakeApi(() => (answers ? ok({ ...page([row({})]), balance_minor: -500_000 }) : fail(503, 'UNKNOWN')));
    await m.render(
      <GuardProvider>
        <OwnerStatement api={api} branchId="B1" supplierId="S1" />
      </GuardProvider>,
    );
    expect(words()).toContain('They have money of ours, as of 28 Dec, 2:05 PMRs 5,000 advance');
    expect(words()).not.toContain('We owe');
    answers = false;
    type('period', 'last_month');
    await act(async () => {});
    expect(m.container.querySelector('[data-line]')).toBeNull();
    expect(m.container.querySelector('[name="period"]')).not.toBeNull();
  });

  it('periods are whole months, over a year end too', () => {
    expect(periodOf('last_month', '2027-01-05')).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
    expect(periodOf('three', '2027-01-05')).toMatchObject({ from: '2026-11-01', to: '2027-01-05' });
  });
});

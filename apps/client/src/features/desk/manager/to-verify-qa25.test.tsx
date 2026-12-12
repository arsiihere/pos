import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import type { ToVerifyRow } from '../data/types';
import { createManagerFixture, type ManagerFixture } from '../testing/manager-fake';
import { ToVerify } from './ToVerify';
import { PhoneToVerify } from '../devices/PhoneToVerify';
import { shownToVerify } from '../data/to-verify-shown';

// ⚠️ 05 v1.0.90 QA25-5 (docs/reviews/00-qa25.md): on To verify a row carried from an earlier day behaves exactly like
// today's rows — after Matched (or Not received) it stays in its place showing its result until the screen is left.
// The hub's list keeps today's answered rows but drops an earlier day's once answered (QA21-2 scope): the carried row
// left after Matched and the rows under it moved up under the finger.

const PKT = 5 * 3_600_000;
const NOW = Date.UTC(2026, 11, 12, 19, 5); // 13 Dec 00:05 PKT
let m: Mounted;
let data: ManagerFixture;
beforeEach(() => {
  m = mount();
  data = createManagerFixture();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];

const row = (o: Partial<ToVerifyRow> & Pick<ToVerifyRow, 'payment_id'>): ToVerifyRow => ({
  bill_id: `B-${o.payment_id}`,
  identifier: 'Token 2',
  mode_id: 'raast',
  mode_name: 'Raast',
  wallet: 'bank_raast',
  amount_minor: 100_000,
  reference: `R-${o.payment_id}`,
  taken_by_name: 'Ali',
  recorded_at: NOW - 3_600_000,
  state: 'unverified',
  by_name: null,
  at: null,
  shift_closed: false,
  ...o,
});

/** the hub's list (05 v1.0.81 QA21-2): today's rows in every state, an earlier day's only while still to verify; oldest first */
function hubLike(rows: ToVerifyRow[]) {
  const state = new Map(rows.map((r) => [r.payment_id, r]));
  const list = () => [...state.values()].filter((r) => r.from_business_date === undefined || r.state === 'unverified').sort((a, b) => a.recorded_at - b.recorded_at || (a.payment_id < b.payment_id ? -1 : 1));
  data.toVerify = (async () => ({ ok: true as const, data: list() })) as ManagerFixture['toVerify'];
  data.verifyPayment = (async (p: { payment_id: string; outcome: 'verified' | 'not_received' }) => {
    const r = state.get(p.payment_id)!;
    state.set(p.payment_id, { ...r, state: p.outcome, by_name: 'Imran', at: NOW });
    return { ok: true as const, data: {} };
  }) as unknown as ManagerFixture['verifyPayment'];
  return {
    toVerify: async (o: { state?: string; cursor?: string | null }) => ({ ok: true as const, data: { data: { payments: list().filter((r) => o.state !== 'unverified' || r.state === 'unverified') }, next_cursor: null } }),
    verifyPayment: data.verifyPayment,
  };
}

const CARRIED = row({ payment_id: 'P-OLD', identifier: 'Token 2 2026-12-11', from_business_date: '2026-12-11', recorded_at: NOW - 10 * 3_600_000, shift_closed: true });
const TODAY_A = row({ payment_id: 'P-A', identifier: 'T4', recorded_at: NOW - 1_800_000 });
const TODAY_B = row({ payment_id: 'P-B', identifier: 'T5', recorded_at: NOW - 900_000 });

const desk = async () => {
  hubLike([CARRIED, TODAY_A, TODAY_B]);
  m.render(<ToVerify data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
  await flush(8);
};
const rowsNow = () => $$('.dk-tbl tbody tr').map((tr) => ({ bill: tr.querySelectorAll('td')[1]!.textContent, state: tr.querySelector('.dk-ver-state')!.textContent }));

describe('[05 v1.0.90 QA25-5] To verify (desk): a carried row answered here stays in its place with its result', () => {
  it('Matched on the carried row: it stays first, "Matched"; the rows under it keep their places; the total drops', async () => {
    await desk();
    expect(rowsNow()).toEqual([
      { bill: 'Token 2 · from 11 Dec', state: 'To verify' },
      { bill: 'T4', state: 'To verify' },
      { bill: 'T5', state: 'To verify' },
    ]);
    m.click(m.button('Matched', $$('.dk-tbl tbody tr')[0]!));
    await flush(8);
    expect(rowsNow()).toEqual([
      { bill: 'Token 2 · from 11 Dec', state: 'Matched' },
      { bill: 'T4', state: 'To verify' },
      { bill: 'T5', state: 'To verify' },
    ]);
    // exactly like today's answered row: its buttons' room kept, hidden and inert
    expect($$('.dk-tbl tbody tr')[0]!.querySelector('.dk-ver-acts')!.className).toContain('is-done');
    expect($('.dk-side .dk-kv--b')!.textContent).toBe('2 to verify · Rs 2,000');
    // today's row answered next: the same
    m.click(m.button('Matched', $$('.dk-tbl tbody tr')[1]!));
    await flush(8);
    expect(rowsNow().map((r) => r.state)).toEqual(['Matched', 'Matched', 'To verify']);
  });

  it('Not received on the carried row: it stays, "Not received"', async () => {
    await desk();
    m.click(m.button('Not received', $$('.dk-tbl tbody tr')[0]!));
    await flush(2);
    const dlg = $('[data-not-received]')!;
    m.click(m.button('Wrong amount', dlg));
    m.click(m.button('Not received', dlg));
    await flush(8);
    expect(rowsNow()[0]).toEqual({ bill: 'Token 2 · from 11 Dec', state: 'Not received' });
    expect(rowsNow()).toHaveLength(3);
  });

  it('left and opened again: only what the hub lists (the carried row answered is gone, today\'s stays)', async () => {
    await desk();
    m.click(m.button('Matched', $$('.dk-tbl tbody tr')[0]!));
    await flush(8);
    m.unmount();
    m = mount();
    m.render(<ToVerify data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    expect(rowsNow().map((r) => r.bill)).toEqual(['T4', 'T5']);
  });
});

describe('[05 v1.0.90 QA25-5] To verify (phone): the same rule', () => {
  it('Matched on the carried card: it stays in its place, "Matched"', async () => {
    const api = hubLike([CARRIED, TODAY_A, TODAY_B]);
    m.render(<PhoneToVerify api={api as never} online utcOffsetMs={PKT} onInbox={() => undefined} toast={() => undefined} />);
    await flush(8);
    const ids = () => $$('.ph-b > .ph-card').map((c) => c.getAttribute('data-payment'));
    expect(ids()).toEqual(['P-B', 'P-A', 'P-OLD']);
    m.click($$('.ph-b > .ph-card')[2]!.querySelector('.tk-btn--ok'));
    await flush(8);
    expect(ids()).toEqual(['P-B', 'P-A', 'P-OLD']);
    expect($$('.ph-b > .ph-card')[2]!.querySelector('.dk-ver-done')!.textContent).toBe('Matched');
  });
});

describe('[05 v1.0.90 QA25-5] shownToVerify: the one rule of both screens', () => {
  it('keeps a row answered here that the list dropped, with its result, in the given order; the hub\'s own row wins', () => {
    const answered = new Map([
      ['P-OLD', { row: CARRIED, outcome: 'verified' as const }],
      ['P-A', { row: TODAY_A, outcome: 'not_received' as const }],
    ]);
    const hub = [{ ...TODAY_A, state: 'not_received' as const, by_name: 'Imran' }, TODAY_B];
    const asc = (a: ToVerifyRow, b: ToVerifyRow) => a.recorded_at - b.recorded_at;
    const out = shownToVerify(hub, answered, asc);
    expect(out.map((r) => [r.payment_id, r.state])).toEqual([
      ['P-OLD', 'verified'],
      ['P-A', 'not_received'],
      ['P-B', 'unverified'],
    ]);
    expect(out[1]!.by_name).toBe('Imran');
  });
});

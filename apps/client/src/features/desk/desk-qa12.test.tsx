import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { DeskScreen } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';
import { searchGiveBacks, searchRows } from './model';
import type { DeskRow } from './data/types';
import { DESK_STRINGS } from './strings.gen';
import type { GiveBackView } from '../billing/contracts';

// ⚠️ 05 v1.0.70 (QA round 12, docs/reviews/00-qa12.md, desk lane): the desk's QA12 rules.

const NOW = Date.UTC(2026, 11, 7, 11, 0);
const gb = (o: Partial<GiveBackView> = {}): GiveBackView => ({
  return_id: 'RET1', bill_id: 'B_T1', identifier: 'T1', order_type: 'dine_in', invoice_id: 'I1', invoice_ref: 'QAS000001',
  credit_invoice_id: 'C1', credit_invoice_ref: 'QAC000001', refund_minor: 19_800, returned_at: NOW - 60_000,
  requester_name: 'Zain', approver_name: 'Imran', ...o,
});

describe('[05 v1.0.70 QA12-3 MAJOR] an approved return\'s give-back is always on To pay, for any cashier', () => {
  let m: Mounted | null = null;
  afterEach(() => {
    m?.unmount();
    m = null;
  });

  it('the To pay rail lists "Give back Rs 198 · QAC000001" first, with its bill and who approved it', async () => {
    const data = createFixtureDesk({ scenario: 'normal', now: NOW });
    const real = data.openBills.bind(data);
    data.openBills = async () => {
      const r = await real();
      return r.ok ? { ok: true, data: { ...r.data, give_backs: [gb()] } } : r;
    };
    m = mount();
    m.render(<DeskScreen data={data} online dayOpen now={() => NOW} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" />);
    await flush(8);
    const row = document.querySelector('[data-give-back="RET1"]');
    expect(row?.textContent).toContain('Give back Rs 198 · QAC000001');
    expect(row?.textContent).toContain('Bill QAS000001 · approved by Imran');
    expect(row?.textContent).toContain('T1');
    // first on the list: before the asked bills
    const list = document.querySelector('.dk-list')!;
    expect(list.firstElementChild?.hasAttribute('data-give-backs')).toBe(true);
  });

  it('no give-back → no group', async () => {
    const data = createFixtureDesk({ scenario: 'normal', now: NOW });
    m = mount();
    m.render(<DeskScreen data={data} online dayOpen now={() => NOW} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" />);
    await flush(8);
    expect(document.querySelector('[data-give-backs]')).toBeNull();
    void act;
  });

  it('searchable by table, token, bill number and credit note number (one rule with the rail rows)', () => {
    const list = [gb(), gb({ return_id: 'RET2', bill_id: 'B_TK', identifier: '#4', order_type: 'takeaway', invoice_ref: 'QAS000007', credit_invoice_ref: 'QAC000002' })];
    const ids = (q: string) => searchGiveBacks(list, q).map((g) => g.return_id);
    expect(ids('')).toEqual(['RET1', 'RET2']);
    expect(ids('T1')).toEqual(['RET1']);
    expect(ids('token 4')).toEqual(['RET2']);
    expect(ids('QAS000001')).toEqual(['RET1']);
    expect(ids('qac000002')).toEqual(['RET2']);
    expect(ids('zzz')).toEqual([]);
  });
});

describe('[05 v1.0.70 QA12-5 MINOR] the search: the hint is R11-1\'s rule; a bill number is not a phone', () => {
  it('the hint reads "Enter opens an exact match"', () => {
    expect(DESK_STRINGS['desk.keys.open'][0]).toBe('opens an exact match');
  });
  it('"QAS000001" never lists Token 1 by its phone\'s last 4 ("0001"); a phone query still does', () => {
    const tok = { identifier: '#1', order_type: 'takeaway', place_name: null, phone_last4: '0001' } as unknown as DeskRow;
    expect(searchRows([tok], 'QAS000001').hits).toEqual([]);
    expect(searchRows([tok], '0300 0000001').hits).toEqual([tok]);
  });
});

describe('[05 v1.0.70 QA12-17 NIT] no "Hub offline" flash before the first data', () => {
  let m: Mounted | null = null;
  afterEach(() => {
    m?.unmount();
    m = null;
  });

  it('right after sign-in (socket not up yet, first read pending): the rail says loading, no offline banner; then the bills', async () => {
    const data = createFixtureDesk({ scenario: 'normal', now: NOW });
    const real = data.openBills.bind(data);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    data.openBills = async () => {
      await gate;
      return real();
    };
    m = mount();
    m.render(<DeskScreen data={data} online={false} dayOpen now={() => NOW} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" />);
    await flush(4);
    expect(document.querySelector('[data-rail-loading]')).not.toBeNull();
    expect(document.querySelector('.tk-banner--danger')).toBeNull();
    expect(document.body.textContent).not.toContain('Hub offline');
    act(() => release());
    m.render(<DeskScreen data={data} online dayOpen now={() => NOW} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" />);
    await flush(8);
    expect(document.querySelector('[data-rail-loading]')).toBeNull();
    expect(document.querySelectorAll('.dk-list .dk-row').length).toBeGreaterThan(0);
  });
});

import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush } from '../../../../../test/dom';
import { REFETCH_MS } from '../lists/OpenOrders';
import { screenHarness, sl, view } from './screen-harness';
import { aRow, at } from './test-fixtures';

// ⚠️ 02b v1.0.75 DL-1 (08e QA round, P9-69): a token's open drawer reads its bill again when another device changes it.

vi.mock('../../tables/lock/useTableLock', () => ({ useTableLock: () => ({ banner: null, canSend: true, release: async () => {} }) }));
vi.mock('../../tables/lock/LockBanner', () => ({ LockBanner: () => null }));
vi.mock('../../tables/offline/OfflineBar', () => ({ OfflineBar: () => null }));
vi.mock('../../../../app/router', async (orig) => ({ ...(await orig<object>()), navigate: () => {} }));

const tick = async (ms: number) => {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await flush();
};
const totals = (total_minor: number) => ({ subtotal_minor: total_minor, discount_minor: 0, service_charge_minor: 0, taxes: [], rounding_minor: 0, total_minor });
const owes = (minor: number) => ({
  bill_id: 'B48', state: 'open', order_type: 'takeaway', identifier: '48', lines: [], as_of_seq: 1, currency: { code: 'PKR', exponent: 2 }, service_charge: { rate_bp: 0, removed: false }, discount: null, open_requests: [], prints: [], blocks: [], reopen_count: 0, check_printed_at: null, buyer: { required: false, threshold_minor: null, waived: false },
  splits: [{ split_no: 1, state: 'open', plan: null, payments: [], invoice: null, balance_minor: minor, totals: { cash: totals(minor), digital: totals(minor), as_paid: totals(minor) } }],
  totals_default: totals(minor),
});
const paid = (minor: number) => ({ ...owes(0), state: 'closed', splits: [{ split_no: 1, state: 'closed', balance_minor: 0, totals: { as_paid: { total_minor: minor } }, invoice: null }], totals_default: { total_minor: 0 } });

describe('[02b v1.0.75 DL-1; QA P9-69] the open drawer follows its bill', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] }));
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  const start = async (first: unknown) => {
    const rows = [aRow({ order_id: 'O48', token: 48, root_order_id: 'O48', ready: { n: 1, m: 1 }, promise_ms: at(13, 12) })];
    const views: Record<string, ReturnType<typeof view>> = { O48: view('O48', [sl('O48', 'A', 'Karahi', 'done')]) };
    const bills: Record<string, unknown> = { O48: first };
    const h = screenHarness({ rows, views, bills });
    const m = h.render();
    await flush();
    m.click(m.container.querySelector('.tk-rt__open'));
    await flush();
    let seq = 1;
    const event = (event_type: string, payload: Record<string, unknown>) =>
      act(() => h.live.frame({ type: 'event', seq: ++seq, event: { event_id: `E${seq}`, event_type, schema_version: 1, payload } } as never));
    /** another device adds Naan to the token */
    const add = async (now: Record<string, unknown>) => {
      rows.push(aRow({ order_id: 'O49', token: 48, root_order_id: 'O48', placed_at: at(13, 10), ready: { n: 0, m: 1 }, promise_ms: at(13, 40) }));
      views['O49'] = view('O49', [sl('O49', 'B', 'Naan', 'cooking')]);
      Object.assign(bills, now);
      event('OrderPlaced', { order_id: 'O49' });
      await tick(REFETCH_MS + 1);
      await tick(REFETCH_MS + 1);
    };
    return { h, m, bills, event, add, drawer: () => m.container.querySelector('.tk-drawer')?.textContent ?? '' };
  };

  it('an addition from another device: the new amount and the new dish', async () => {
    const x = await start(owes(65_000));
    expect(x.drawer()).toContain('650');
    await x.add({ O48: owes(90_000), O49: owes(90_000) });
    expect(x.drawer()).toContain('900');
    expect(x.drawer()).not.toContain('650');
    expect(x.drawer()).toContain('Naan');
    x.m.unmount();
  });

  it('a paid token gets an addition: the drawer says what is due, not "Paid", and Take payment opens the new bill', async () => {
    const x = await start(paid(65_000));
    expect(x.drawer()).toContain('Paid');
    await x.add({ O49: { ...owes(25_000), bill_id: 'B49' } });
    expect(x.drawer()).toContain('250');
    x.m.click(x.m.button('Take payment', x.m.container.querySelector('.tk-drawer')!));
    await flush();
    expect(x.m.container.querySelector('.tk-paypanel')?.textContent).toContain('250');
    expect(x.h.queries.at(-1)).toMatch(/order_id=O49|fiscal/);
    x.m.unmount();
  });

  it.each([['a discount', 'DiscountApplied'], ['a void', 'ItemVoided']])('%s from another device: the new amount', async (_what, type) => {
    const x = await start(owes(65_000));
    x.bills['O48'] = owes(60_000);
    x.event(type, { bill_id: 'B48', order_id: 'O48' });
    await tick(REFETCH_MS + 1);
    expect(x.drawer()).toContain('600');
    expect(x.drawer()).not.toContain('650');
    x.m.unmount();
  });

  it('the pay panel open: an addition, then a discount: the amount to pay is the new one each time', async () => {
    const x = await start(owes(65_000));
    x.m.click(x.m.button('Take payment', x.m.container.querySelector('.tk-drawer')!));
    await flush();
    const panel = () => x.m.container.querySelector('.tk-paypanel')?.textContent ?? '';
    expect(panel()).toContain('650');
    await x.add({ O48: owes(90_000), O49: owes(90_000) });
    expect(panel()).toContain('900');
    x.bills['O48'] = x.bills['O49'] = owes(80_000);
    x.event('DiscountApplied', { bill_id: 'B48' });
    await tick(REFETCH_MS + 1);
    expect(panel()).toContain('800');
    x.m.unmount();
  });
});

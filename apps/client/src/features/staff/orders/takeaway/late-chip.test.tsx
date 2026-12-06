import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../test/dom';
import { ShellContext } from '../../shell/hooks';
import { createTokenBook, type TokenBook } from './book';
import type { QueueToken } from './queue-model';
import { screenHarness, sl, view } from './screen-harness';
import { aRow, at } from './test-fixtures';
import { TokenView } from './TokenView';

// ⚠️ 03a v1.2.18 LN-1 / LN-6 (QA2 D2-1; lane lead H-7): the token's Late chip is @pos/domain waiterLate over the hub's
// per-order `in_flight` (any order of the token) and the shown Ready by — the same rule as the tile, the sheet and the
// round line. The harness clock reads 1:20 PM.

vi.mock('../../tables/lock/useTableLock', () => ({ useTableLock: () => ({ banner: null, canSend: true, release: async () => {} }) }));
vi.mock('../../tables/lock/LockBanner', () => ({ LockBanner: () => null }));
vi.mock('../../tables/offline/OfflineBar', () => ({ OfflineBar: () => null }));
vi.mock('../../../../app/router', async (orig) => ({ ...(await orig<object>()), navigate: () => {} }));

const P = at(13, 10); // the shown Ready by, 10 min before the harness clock

let v: Mounted | null = null;
let book: TokenBook | null = null;
afterEach(() => {
  v?.unmount();
  v = null;
  book?.dispose();
  book = null;
  document.body.innerHTML = '';
});

const token: QueueToken = { key: '2026-11-24:60', token: 60, order_ids: ['O60'], newest_order_id: 'O60', customer_name: null, phone: null, placed_at: at(13, 0), promise_ms: P, ready: { n: 0, m: 1 }, paid: false, part: false, summary: '', pickup_at_ms: null, effective_pickup_at_ms: null, pickup_order_ids: [] };

async function open(in_flight: boolean | undefined): Promise<Mounted> {
  const body = { ...view('O60', [sl('O60', 'A', 'Karahi', 'cooking')]), promise_ms: P, ...(in_flight === undefined ? {} : { in_flight }) };
  const h = screenHarness({ views: { O60: body }, bills: { O60: { bill_id: null, state: 'projected', splits: [], totals_default: { total_minor: 4_000 } } } });
  (h.shell.orders as { openOrders: unknown }).openOrders = vi.fn(async () => ({ ok: true, data: { orders: [aRow({ order_id: 'O60', token: 60, promise_ms: P, ready: { n: 0, m: 1 } })] } }));
  book = createTokenBook(h.shell.live);
  v = mount();
  v.render(
    <ShellContext.Provider value={h.shell}>
      <TokenView token={token} book={book} onClose={() => {}} onHandOver={() => {}} />
    </ShellContext.Provider>,
  );
  await flush();
  return v;
}
const chip = (m: Mounted) => m.container.querySelector('[data-late-ready]');

describe('[03a v1.2.18 LN-6] the token\'s Late chip = waiterLate(any order in flight, Ready by, now)', () => {
  it('[03a v1.2.18 LN-6 (H-7)] the hub says in flight and now is past Ready by → Late', async () => {
    expect(chip(await open(true))).not.toBeNull();
  });
  it('[03a v1.2.18 LN-6 (H-7)] the hub says not in flight (planned, not fired) → no Late chip though Ready by is past', async () => {
    expect(chip(await open(false))).toBeNull();
  });
  it('[03a v1.2.18 LN-6 (H-7)] an older hub (no in_flight): a line still cooking past Ready by → Late, as before', async () => {
    expect(chip(await open(undefined))).not.toBeNull();
  });
});

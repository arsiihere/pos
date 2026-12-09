import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOW } from '../../../test/alert-rows';
import { flush, mount, reply, type Mounted } from '../../../test/dom';
import type { SocketLike } from '../alerts/socket';
import { fakeTimers, recordingSink } from '../alerts/test-fakes';
import type { Device, PageMeta } from './api';
import type { Draft, DraftStore } from './orders/contracts';
import { DraftStoreContext } from './orders/order-screen/OrderScreen';
import { StaffApp } from './StaffApp';

vi.mock('./orders/order-screen/OrderScreen', async (orig) => ({
  ...(await orig<typeof import('./orders/order-screen/OrderScreen')>()),
  OrderScreen: () => <div data-probe="order-screen" />,
}));
vi.mock('./tables/map/DineFloor', () => ({ DineFloor: () => <div data-probe="floor" /> }));
vi.mock('./tables/map/TableMap', () => ({ TableMap: () => <div data-probe="floor" /> }));

// ⚠️ 02a v1.1.23 DN-74 (lead ruling on the lane-05/net-flake report): after sign-in the tablet opens a restored unsent
// order by itself only if the person has not acted since the sign-in finished; else it never moves them.

class FakeSocket implements SocketLike {
  readyState = 0;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number; reason: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  send(): void {}
  close(): void {
    this.readyState = 3;
  }
}

const META: PageMeta = { tenantId: 'TEN-1', branchId: 'BR-1', branchName: 'Gulberg', hubNowMs: NOW, utcOffsetMs: 0 };
const TABLET: Device = { token: 'DEV-TOK', id: 'D-T1', type: 'tablet' };
const KEPT: Draft = {
  draft_id: 'DR-1',
  device_id: 'D-T1',
  staff_id: 'S-BILAL',
  order_type: 'dine_in',
  table_id: 'TBL-7',
  table_name: 'T7',
  free_table: true,
  party_size: 2,
  cart: { lines: [] },
  updated_at: NOW,
  held: false,
  inflight: { command_id: 'CMD-1', payload: { order_id: 'ORD-1' } } as unknown as Draft['inflight'],
};
const ORDER_ROUTE = '#/order/dine_in/TBL-7?free=1&guests=2';

let m: Mounted | undefined;
beforeEach(() => {
  window.location.hash = '';
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => m?.unmount());

/** a hub whose session read waits until `answer()` (the landing is due when it answers) */
function hub() {
  let answer: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (answer = resolve));
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0]!;
    switch (`${init?.method ?? 'GET'} ${path}`) {
      case 'GET /queries/staff-roster':
        return reply(200, { data: { staff: [{ staff_id: 'S-BILAL', display_name: 'Bilal', locked_until: null }], active_session: null } });
      case 'POST /auth/pin':
        return reply(200, { data: { session_token: 'SESS-1', session_id: 'X1', staff_id: 'S-BILAL', display_name: 'Bilal', role_ids: [], idle_ttl_ms: 600_000 } });
      case 'GET /queries/session':
        await gate;
        return reply(200, { data: { permissions: { 'take-order': { grant: 'allowed', scope: 'branch' } } } });
      case 'GET /queries/alerts-inbox':
        return reply(200, { data: { alerts: [] }, meta: { next_cursor: null } });
      case 'GET /queries/branch-config':
        return reply(200, { data: { config_version: 1, snapshot_hash: 'h', snapshot: {}, hub_time: { now_ms: NOW, utc_offset_ms: 0 } } });
      default:
        return reply(200, { data: {} });
    }
  });
  return { fetch, answer: () => answer() };
}

function store(drafts: Draft[]): DraftStore {
  return { put: async () => undefined, list: async (d, s) => drafts.filter((x) => x.device_id === d && x.staff_id === s), remove: async () => undefined };
}

async function load(fetch: (u: string, i?: RequestInit) => Promise<Response>, drafts: Draft[]) {
  const timers = fakeTimers();
  m = mount();
  m.render(
    <DraftStoreContext.Provider value={store(drafts)}>
      <StaffApp device={TABLET} meta={META} fetch={fetch} createSocket={() => new FakeSocket()} sink={recordingSink(timers)} timers={timers} />
    </DraftStoreContext.Provider>,
  );
  await flush(10);
}
async function pin(): Promise<void> {
  m!.click(m!.button('Bilal'));
  const keys = m!.container.querySelector('.pin__keys')!;
  for (const d of '1234') m!.click([...keys.querySelectorAll('button')].find((b) => b.textContent === d));
  m!.click([...keys.querySelectorAll('button')].find((b) => b.textContent === 'Sign in'));
  await flush(6);
}

describe('[02a v1.1.23 DN-74] after sign-in a restored unsent order opens by itself only if the person has not acted', () => {
  it('no tap, no navigation since the sign-in: the landing opens the kept order (never the floor)', async () => {
    const h = hub();
    await load(h.fetch, [KEPT]);
    await pin();
    h.answer();
    await flush(12);
    expect(window.location.hash).toBe(ORDER_ROUTE);
  });

  it('the person moved first (to the floor): the landing never takes them away — they stay where they are', async () => {
    const h = hub();
    await load(h.fetch, [KEPT]);
    await pin();
    window.location.hash = '#/inbox';
    await flush(4);
    h.answer();
    await flush(12);
    expect(window.location.hash).toBe('#/inbox');
  });

  it('a tap first (no navigation): still never moved', async () => {
    const h = hub();
    await load(h.fetch, [KEPT]);
    await pin();
    const before = window.location.hash;
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    h.answer();
    await flush(12);
    expect(window.location.hash).toBe(before);
    expect(window.location.hash).not.toBe(ORDER_ROUTE);
  });

  it('no restored unsent order: the landing as before', async () => {
    const h = hub();
    await load(h.fetch, []);
    await pin();
    window.location.hash = '#/inbox';
    h.answer();
    await flush(12);
    expect(window.location.hash).not.toBe('#/inbox');
    expect(window.location.hash).not.toBe(ORDER_ROUTE);
  });
});

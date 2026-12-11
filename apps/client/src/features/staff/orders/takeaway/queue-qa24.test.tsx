import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLanguage } from '../../../../i18n';
import { flush, mount, type Mounted } from '../../../../../test/dom';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus } from '../../shell/live';
import { createPermissions } from '../../shell/permissions';
import { createToastBus } from '../../shell/toast';
import type { CatchUpOrder, OpenOrder } from '../contracts';
import { OpenOrdersRow } from '../lists/OpenOrdersRow';
import { createTokenBook, type TokenBook } from './book';
import { buildQueue, knownOrders, type QueueToken } from './queue-model';
import { QueueRail } from './QueueRail';
import { screenHarness, sl, view } from './screen-harness';
import { aCaught, aLine, aRow, at } from './test-fixtures';
import { TokenView } from './TokenView';

// ⚠️ 05 v1.0.88 QA24-14 (docs/reviews/00-qa24.md): Token 6 of Kheer only (a counter station, "Ready at once") read
// "Ready now" on its receipt but "Ready by 11:58 PM" on its sheet and the time on its tile. The hub's one rule
// (`counterOnlyLines`: the receipt's, the slip's) is the open-orders row's `ready_now`; every token screen reads it.

vi.mock('../../tables/lock/useTableLock', () => ({ useTableLock: () => ({ banner: null, canSend: true, release: async () => {} }) }));
vi.mock('../../tables/lock/LockBanner', () => ({ LockBanner: () => null }));
vi.mock('../../tables/offline/OfflineBar', () => ({ OfflineBar: () => null }));
vi.mock('../../../../app/router', async (orig) => ({ ...(await orig<object>()), navigate: () => {} }));

const NOW = at(13, 20);
const PROMISE = at(13, 58);

let v: Mounted | null = null;
let book: TokenBook | null = null;
afterEach(() => {
  v?.unmount();
  v = null;
  book?.dispose();
  book = null;
  setLanguage('en');
  document.body.innerHTML = '';
});

const kheer = (order_id: string, token: number, o: Partial<OpenOrder> = {}) => aRow({ order_id, token, ready: { n: 0, m: 1 }, promise_ms: PROMISE, ready_now: true, ...o });
const model = (rows: OpenOrder[]) => buildQueue(knownOrders(rows, new Map(), () => undefined), NOW);
const all = (rows: OpenOrder[]) => [...model(rows).ready, ...model(rows).cooking, ...model(rows).later];

describe('[05 v1.0.88 QA24-14] the token reads "Ready now" when the hub says every order of it is counter items only', () => {
  it('the queue model: ready_now only when every order of the token is (an addition with a kitchen line keeps the time)', () => {
    expect(all([kheer('O6', 6)])[0]!.ready_now).toBe(true);
    expect(all([kheer('O6', 6, { ready_now: false })])[0]!.ready_now).toBe(false);
    expect(all([kheer('O6', 6, { ready_now: undefined })])[0]!.ready_now, 'an older hub').toBe(false);
    expect(all([kheer('O6', 6, { placed_at: at(13, 0) }), kheer('O6b', 6, { placed_at: at(13, 5), ready_now: false })])[0]!.ready_now).toBe(false);
  });

  function railShell(rows: OpenOrder[], caught: CatchUpOrder[]): Shell {
    const live = createLiveBus();
    live.frame({ type: 'catch_up', as_of_seq: 1, state: { orders: { orders: caught, zone_stock: [] } } });
    return {
      api: { query: vi.fn(async () => ({ ok: false, error: { kind: 'network' } })), page: vi.fn(), command: vi.fn() },
      device: { token: 'D', id: 'dev-1', type: 'cashier_kiosk' },
      orders: { openOrders: vi.fn(async () => ({ ok: true, data: { orders: rows } })), orderContact: vi.fn() },
      live,
      permissions: createPermissions({}),
      toasts: createToastBus(),
      enqueue: Object.assign(async () => ({ status: 'needs_hub' }), { pendingFor: () => 0, pendingCount: () => 0, subscribe: () => () => {} }),
      clock: { nowMs: () => NOW, utcOffsetMs: 0 },
      me: { staff_id: 'sana', name: 'Sana' },
      online: true,
      phone: false,
      portrait: false,
    } as unknown as Shell;
  }

  it('the cooking tile and the part-given tile: "Ready now", never "1:58 PM"; a kitchen token keeps its time', async () => {
    const rows = [kheer('O6', 6), aRow({ order_id: 'O7', token: 7, ready: { n: 0, m: 1 }, promise_ms: PROMISE }), kheer('O8', 8, { ready: { n: 1, m: 2 } })];
    const caught = [aCaught('O6', 6, [aLine('O6', 'O6a', 'Kheer')]), aCaught('O7', 7, [aLine('O7', 'O7a', 'Karahi')]), aCaught('O8', 8, [aLine('O8', 'O8a', 'Kheer', { served_at: at(13, 15) }), aLine('O8', 'O8b', 'Kheer')])];
    const shell = railShell(rows, caught);
    book = createTokenBook(shell.live);
    v = mount();
    v.render(
      <ShellContext.Provider value={shell}>
        <QueueRail variant="column" book={book} selected={null} onOpen={() => {}} heldCount={0} />
      </ShellContext.Provider>,
    );
    await flush();
    const rowOf = (token: number) => [...v!.container.querySelectorAll<HTMLElement>('.tk-qr')].find((r) => r.querySelector('.tk-tok')?.textContent === String(token))!;
    const tileOf = (token: number) => [...v!.container.querySelectorAll<HTMLElement>('.tk-rt')].find((r) => r.querySelector('.tok')?.textContent === String(token))!;
    expect(rowOf(6).querySelector('[data-ready-now]')?.textContent).toBe('Ready now');
    expect(rowOf(6).textContent).not.toContain('1:58 PM');
    expect(rowOf(7).querySelector('[data-ready-now]')).toBeNull();
    expect(rowOf(7).textContent).toContain('1:58 PM');
    expect(tileOf(8).querySelector('[data-ready-now]')?.textContent).toBe('Ready now');
    expect(tileOf(8).textContent).not.toContain('1:58 PM');
  });

  it('the token sheet: the "Ready by" fact reads "Ready now" (QA: "Ready by 11:58 PM")', async () => {
    const q: QueueToken = { key: '2026-11-24:6', token: 6, order_ids: ['O6'], newest_order_id: 'O6', customer_name: null, phone: null, placed_at: at(13, 0), promise_ms: PROMISE, ready_now: true, ready: { n: 0, m: 1 }, paid: true, part: false, summary: '' };
    const h = screenHarness({ views: { O6: { ...view('O6', [sl('O6', 'A', 'Kheer', 'added')]), promise_ms: PROMISE } }, bills: { O6: { bill_id: 'B6', state: 'closed', splits: [], totals_default: { total_minor: 0 } } }, rows: [kheer('O6', 6)] });
    book = createTokenBook(h.shell.live);
    v = mount();
    v.render(
      <ShellContext.Provider value={h.shell}>
        <TokenView token={q} book={book} onClose={() => {}} onHandOver={() => {}} />
      </ShellContext.Provider>,
    );
    await flush();
    const fact = v.container.querySelector<HTMLElement>('.tk-facts .tk-fact')!;
    expect(fact.querySelector('small')?.textContent).toBe('Ready by');
    expect(fact.querySelector('b')?.textContent).toBe('Ready now');
    expect(v.container.textContent).not.toContain('1:58 PM');
  });

  it('All orders: the row reads "Ready now" where a kitchen order reads its time', () => {
    const facts = { customer: null, placer: null } as never;
    v = mount();
    v.render(
      <>
        <OpenOrdersRow order={kheer('O6', 6, { order_type: 'takeaway' })} facts={facts} utcOffsetMs={0} onOpen={() => {}} />
        <OpenOrdersRow order={aRow({ order_id: 'O7', token: 7, ready: { n: 0, m: 1 }, promise_ms: PROMISE })} facts={facts} utcOffsetMs={0} onOpen={() => {}} />
      </>,
    );
    const rs = [...v.container.querySelectorAll<HTMLElement>('.oo__r b')].map((b) => b.textContent);
    expect(rs).toEqual(['Ready now', '1:58 PM']);
  });
});

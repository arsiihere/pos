import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../../test/dom';
import { ShellContext, type Shell } from '../../../shell/hooks';
import { createLiveBus } from '../../../shell/live';
import { createRushSlot } from '../../../shell/rush-slot';
import { UNDO_MS } from '../../takeaway/handover';
import type { BoardDelivery, DeliveryBoardData } from './board-model';
import { NARROW_KIOSK_QUERY } from '../../../shell/layout';
import { DeliveryBoard } from './DeliveryBoard';

// ⚠️ 12 v1.4 §8 Delivery — Board (§11 task 11; frames Board, BoardPicked, LoadCheck, LoadCheckMixed, SendUndo,
// BoardRush, BoardEmpty): Q1 read and re-read on `delivery_board_changed`; sections; pick; the load check; #2 after the
// 5 s Undo; a refusal per bag (R-2); rush at 10 (12-Q40 (15)); the empty board; the portrait tabs.

const MIN = 60_000;
const NOW = 1_797_000_000_000;
const ready = { points_ready: 1, points: 1 };
const d = (order_id: string, o: Partial<BoardDelivery> = {}): BoardDelivery => ({
  order_id,
  bill_key: `delivery:${order_id}`,
  token_label: order_id,
  state: 'waiting',
  area_name: 'Garden Block',
  pay_plan: 'cod',
  paid: false,
  cash_due_minor: 100_000,
  promised_at: NOW + 15 * MIN,
  late: false,
  ready,
  ...o,
});
const owais = { staff_id: 'S_O', name: 'Owais' };
const stop = (order_id: string, state = 'out') => ({ order_id, token_label: order_id, area_name: 'Garden Block', promised_at: NOW, state });
const BOARD: DeliveryBoardData = {
  deliveries: [
    d('D22', { ready: { points_ready: 0, points: 1 } }),
    d('D24', { ready: { points_ready: 1, points: 2 }, area_name: 'Old Town' }),
    d('D16', { cash_due_minor: 174_000 }),
    d('D18', { paid: true, cash_due_minor: 0 }),
    d('D19', { pay_plan: 'prepaid', area_name: 'Canal Road', promised_at: NOW + 30 * MIN }),
    d('D17', { area_name: 'Lake View', late: true, promised_at: NOW - 2 * MIN }),
    d('D11', { state: 'came_back', area_name: 'Old Town', came_back_reason: 'wrong_address', cash_due_minor: 120_000 }),
    d('D10', { state: 'delivered', rider: owais, trip_id: 'T1', promised_at: NOW - 5 * MIN }),
    d('D12', { state: 'out', rider: owais, trip_id: 'T1' }),
  ],
  // ⚠️ 12 v1.5 DR-2 / DR-15: the riders of the day — Owais out (trip in dispatch order), Asad marked in and free,
  // Kashif not in; only a marked-in free rider is a Send button (12-Q45)
  riders: [
    { staff_id: 'S_O', name: 'Owais', state: 'out', in_since: NOW - 90 * MIN, out_deliveries: 1, out_since: NOW - 25 * MIN, trip: { trip_id: 'T1', dispatched_at: NOW - 25 * MIN, stops: [stop('D10', 'delivered'), stop('D12')], back_by: NOW + 16 * MIN }, to_hand_in_minor: 284_000 },
    { staff_id: 'S_A', name: 'Asad', state: 'free', in_since: NOW - 18 * MIN, out_deliveries: 0, to_hand_in_minor: 0 },
    { staff_id: 'S_K', name: 'Kashif', state: 'not_in', out_deliveries: 0, to_hand_in_minor: 0 },
  ],
  paused_areas: [{ area_id: 'A4', until_ms: NOW + 60 * MIN }],
};

const SNAPSHOT = { delivery: { rider_app_enabled: true, areas: [{ area_id: 'A1', name: 'Garden Block', travel_ms: 15 * MIN, is_active: true }, { area_id: 'A4', name: 'Old Town', travel_ms: 20 * MIN, is_active: true }] } };

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
  vi.useRealTimers();
  window.localStorage.clear();
});

function harness(o: { board?: () => unknown; dispatch?: (p: unknown) => unknown; command?: (type: string, p: unknown) => unknown; portrait?: boolean; phone?: boolean; may?: (p: string) => boolean; deviceType?: string } = {}) {
  const live = createLiveBus();
  const queries: string[] = [];
  const commands: Array<{ type: string; payload: unknown }> = [];
  const toasts: Array<{ text: string; sub?: string; tone?: string; action?: { label: string; run(): void } }> = [];
  const left: unknown[] = [];
  const waits: string[] = [];
  const rush = createRushSlot();
  const slots: unknown[] = [];
  const shell = {
    device: { token: 'tok', id: 'DV1', type: o.deviceType ?? 'cashier_kiosk' },
    live,
    api: {
      query: async (path: string) => {
        queries.push(path);
        return o.board?.() ?? { ok: true, data: BOARD };
      },
      command: async (type: string, payload: unknown) => {
        commands.push({ type, payload });
        if (type !== 'DispatchTrip') return o.command?.(type, payload) ?? { ok: true, data: { changed: true } };
        return o.dispatch?.(payload) ?? { ok: true, data: { trip_id: (payload as { trip_id: string }).trip_id, printed: true } };
      },
    },
    config: { subscribe: () => () => {}, snapshot: () => SNAPSHOT },
    clock: { nowMs: () => NOW, utcOffsetMs: 5 * 60 * MIN },
    toasts: { show: (x: (typeof toasts)[number]) => toasts.push(x), current: () => null, clear() {}, subscribe: () => () => {}, waitsFor: () => waits, left: (...x: unknown[]) => void left.push(x) },
    rush,
    contextSlot: { set: (v: unknown) => slots.push(v), get: () => null, subscribe: () => () => {} },
    phone: o.phone ?? false,
    portrait: o.portrait ?? false,
    permissions: { allowed: o.may ?? (() => true) },
  } as unknown as Shell;
  return { shell, live, queries, commands, toasts, left, waits, rush, slots };
}

async function render(h: ReturnType<typeof harness>, props: Parameters<typeof DeliveryBoard>[0] = {}) {
  m = mount();
  m.render(
    <ShellContext.Provider value={h.shell}>
      <DeliveryBoard {...props} />
    </ShellContext.Provider>,
  );
  await flush();
  return m;
}

const q = (sel: string) => m!.container.querySelector<HTMLElement>(sel);
const qa = (sel: string) => [...m!.container.querySelectorAll<HTMLElement>(sel)];

describe('[12 §8 Board] sections', () => {
  it('kitchen (n of m ready), ready by area (came back first, late, Not paid greyed), the road lane; the bar context', async () => {
    const h = harness();
    await render(h);
    expect(h.queries).toEqual(['/queries/delivery-board']);
    expect(qa('.dl-kit .dl-k').map((e) => e.dataset['order'])).toEqual(['D22', 'D24']);
    expect(q('.dl-kit [data-order="D24"]')!.textContent).toContain('1 of 2 ready');
    expect(qa('.dl-rdy .dl-bag').map((e) => e.dataset['order'])).toEqual(['D11', 'D17', 'D16', 'D18', 'D19']);
    expect(q('[data-order="D11"]')!.textContent).toContain('Wrong address');
    expect(q('[data-order="D17"]')!.textContent).toContain('Late 2 min');
    expect(q('[data-order="D19"]')!.className).toContain('dl-bag--off');
    expect(q('[data-area="Garden Block"]')!.textContent).toContain('15 min ride');
    expect(qa('.dl-road .dl-stop').map((e) => e.textContent)).toEqual(['D10', 'D12']);
    expect(q('.dl-road [data-rider="S_O"]')!.textContent).toContain('Back about'); // ⚠️ 12 v1.5 DR-2: back-by over "Out since"
    expect(h.slots.at(-1)).toMatchObject({ label: 'Delivery board', sub: '9 open · 1 late', screen: 'delivery' });
  });

  it('reads Q1 again on delivery_board_changed (debounced), not on another frame', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const h = harness();
    await render(h);
    act(() => {
      h.live.frame({ type: 'delivery_board_changed', bill_keys: ['delivery:D16'] });
      h.live.frame({ type: 'delivery_board_changed', bill_keys: ['delivery:D18'] });
      h.live.frame({ type: 'bill_hold', bill_id: 'B1' });
    });
    await act(async () => void vi.advanceTimersByTime(200));
    await flush();
    expect(h.queries).toEqual(['/queries/delivery-board', '/queries/delivery-board']);
  });

  it('empty board', async () => {
    const h = harness({ board: () => ({ ok: true, data: { deliveries: [], riders: [] } }) });
    await render(h, { onNewOrder: () => {} });
    expect(m!.text()).toContain('No deliveries yet');
    expect(m!.text()).toContain('New order');
  });
});

describe('[12 §8 Board, G-B17, G-B18, G-B16, #2] pick, load check, send with undo', () => {
  it('pick an area, the picked bar; a rider lane offers Send; the load check warns; the trip goes after 5 s', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const h = harness();
    await render(h);
    m!.click(m!.button('Pick 2'));
    expect(q('.dl-sum')!.textContent).toContain('2 picked');
    expect(q('.dl-sum')!.textContent).toContain('Rs 1,740');
    m!.click(q('[data-order="D11"]'));
    m!.click(m!.button('Send 3 bags with Asad'));
    const sheet = document.querySelector<HTMLElement>('.dl-load')!;
    expect(sheet.textContent).toContain('Load Asad’s bag');
    expect(sheet.textContent).toContain('2 areas on one trip: Old Town, Garden Block');
    expect(sheet.textContent).toContain('D17 for Lake View is late and still here');
    m!.click(m!.button('More change money', sheet));
    m!.click(m!.button('More change money', sheet));
    expect(sheet.textContent).toContain('Brings back');
    expect(sheet.textContent).toContain('Rs 3,940');
    m!.click(m!.button('Send Asad', sheet));
    expect(document.querySelector('.dl-load')).toBeNull();
    expect(h.toasts.at(-1)).toMatchObject({ text: 'Asad goes with D11 D16 D18', sub: 'Slips print in 5 s' });
    // ⚠️ Changed by 12r QA R-52 (lead 2026-12-30): the bags stay, on their way, until the hub said yes; nothing is sent before the Undo time
    const going = q('[data-order="D16"]') as HTMLButtonElement;
    expect([going.className.includes('dl-bag--going'), going.disabled]).toEqual([true, true]);
    expect(h.commands).toEqual([]);
    await act(async () => void vi.advanceTimersByTime(UNDO_MS));
    await flush();
    expect(h.commands).toHaveLength(1);
    expect(h.commands[0]).toMatchObject({ type: 'DispatchTrip', payload: { rider_staff_id: 'S_A', order_ids: ['D11', 'D16', 'D18'], float_minor: 100_000 } });
    expect(h.toasts.at(-1)!.text).toBe('Asad is on the road with D11 D16 D18');
  });

  it('Undo: never sent; a refusal names the bag and the reason', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const h = harness({ dispatch: (p) => ({ ok: false, error: { kind: 'api', status: 409, code: 'DELIVERY_NOT_DISPATCHABLE', details: { order_id: (p as { order_ids: string[] }).order_ids[0], reason: 'not_ready' } } }) });
    await render(h);
    m!.click(q('[data-order="D16"]'));
    m!.click(m!.button('Send 1 bag with Asad'));
    m!.click(m!.button('Send Asad', document.querySelector('.dl-load')!));
    act(() => h.toasts.at(-1)!.action!.run());
    await act(async () => void vi.advanceTimersByTime(UNDO_MS));
    expect(h.commands).toEqual([]);
    expect(q('[data-order="D16"]')).not.toBeNull();
    m!.click(q('[data-order="D16"]'));
    m!.click(m!.button('Send 1 bag with Asad'));
    m!.click(m!.button('Send Asad', document.querySelector('.dl-load')!));
    expect(q('[data-order="D16"]')!.className).toContain('dl-bag--going');
    await act(async () => void vi.advanceTimersByTime(UNDO_MS));
    await flush();
    expect(h.toasts.at(-1)).toMatchObject({ tone: 'warn', text: 'D16 cannot go: not ready yet', stay: true });
    // 12r QA R-52: it never left its place, and it can be picked again
    expect(q('[data-order="D16"]')!.className).not.toContain('dl-bag--going');
    m!.click(q('[data-order="D16"]'));
    expect(q('.dl-sum')!.textContent).toContain('1 picked');
  });

  it.each([
    [{ kind: 'network' }, 'Not sent — the hub did not answer. A delivery is never sent later: send it again when the hub is back.'],
    [{ kind: 'api', status: 409, code: 'SHIFT_NOT_OPEN', details: { reason: 'drawer_of_other', staff_name: 'Sana' } }, "This drawer is Sana's — take cash on your own drawer, or ask for a handover"],
  ])('[12r R-66, R-67] a send that did not go says that he was not sent, or whose drawer it is', async (error, text) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const h = harness({ dispatch: () => ({ ok: false, error }) });
    await render(h);
    m!.click(q('[data-order="D16"]'));
    m!.click(m!.button('Send 1 bag with Asad'));
    m!.click(m!.button('Send Asad', document.querySelector('.dl-load')!));
    await act(async () => void vi.advanceTimersByTime(UNDO_MS));
    await flush();
    expect(h.toasts.at(-1)).toMatchObject({ tone: 'warn', text, stay: true });
  });

  it('[12r QA R-73] not sent: the message names the bags; sent after all, or seen on the road, it is taken back', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let up = false;
    let out = false;
    const h = harness({
      board: () => ({ ok: true, data: out ? { ...BOARD, deliveries: BOARD.deliveries.map((x) => (x.order_id === 'D16' ? { ...x, state: 'out' as const, rider: owais } : x)) } : BOARD }),
      dispatch: () => (up ? { ok: true, data: { trip_id: 'T', printed: true } } : { ok: false, error: { kind: 'network' } }),
    });
    await render(h);
    const send = async () => {
      m!.click(q('[data-order="D16"]'));
      m!.click(m!.button('Send 1 bag with Asad'));
      m!.click(m!.button('Send Asad', document.querySelector('.dl-load')!));
      await act(async () => void vi.advanceTimersByTime(UNDO_MS));
      await flush();
    };
    await send();
    expect(h.toasts.at(-1)).toMatchObject({ stay: true, about: { orders: [{ id: 'D16', token: 'D16' }], until: 'gone' } });
    up = true;
    h.left.length = 0;
    await send();
    expect(h.left).toEqual([[['D16'], 'sent']]);
    out = true;
    h.waits.push('D16', 'D18');
    act(() => h.live.frame({ type: 'delivery_board_changed', bill_keys: ['delivery:D16'] }));
    await act(async () => void vi.advanceTimersByTime(1_000));
    await flush();
    expect(h.left.at(-1)).toEqual([['D16'], 'gone']);
  });

  it('[12r QA R-73] another counter was faster: the refusal names the rider who has the bag', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let gone = false;
    const taken = { ...BOARD, deliveries: BOARD.deliveries.map((x) => (x.order_id === 'D16' ? { ...x, state: 'out' as const, rider: owais, trip_id: 'T9' } : x)) };
    const h = harness({
      board: () => ({ ok: true, data: gone ? taken : BOARD }),
      dispatch: () => ((gone = true), { ok: false, error: { kind: 'api', status: 409, code: 'DELIVERY_NOT_DISPATCHABLE', details: { order_id: 'D16', reason: 'already_out' } } }),
    });
    await render(h);
    m!.click(q('[data-order="D16"]'));
    m!.click(m!.button('Send 1 bag with Asad'));
    m!.click(m!.button('Send Asad', document.querySelector('.dl-load')!));
    await act(async () => void vi.advanceTimersByTime(UNDO_MS));
    await flush();
    expect(h.toasts.at(-1)).toMatchObject({ tone: 'warn', text: 'D16 cannot go: it is on the road with Owais', stay: true });
  });

  it('a bag that cannot go opens the drawer slot (lane DETAIL)', async () => {
    const h = harness();
    
    await render(h, { renderDrawer: (id, close) => <button type="button" data-drawer={id} onClick={close}>drawer {id}</button> });
    m!.click(q('[data-order="D19"]'));
    expect(q('[data-drawer="D19"]')).not.toBeNull();
    m!.click(q('[data-drawer="D19"]'));
    expect(q('[data-drawer]')).toBeNull();

  });
});

describe('[12-Q40 (15)] rush and [G-B25] portrait tabs', () => {
  it('rush at 10 open deliveries on the shell pill', async () => {
    const many = Array.from({ length: 10 }, (_, i) => d(`D${30 + i}`));
    const h = harness({ board: () => ({ ok: true, data: { deliveries: many, riders: [] } }) });
    await render(h);
    expect(h.rush.get()).toMatchObject({ on: true, count: 10 });
    expect(q('[data-rush]')).not.toBeNull();
  });

  it('[12 v1.5 §8 frames Board_1920 / Board_1280 / Board_800; e2e 12-delivery-b] the layout class: kiosk dl--k, landscape tablet dl--l, portrait dl--p', async () => {
    const kiosk = harness();
    await render(kiosk);
    expect(q('.dl.dl-s--board')!.className).toMatch(/\bdl--k\b/);
    m!.unmount();
    const tablet = harness({ deviceType: 'tablet' });
    await render(tablet);
    expect(q('.dl.dl-s--board')!.className).toMatch(/\bdl--l\b/);
    expect(q('.dl.dl-s--board')!.className).not.toMatch(/\bdl--k\b/);
    m!.unmount();
    const portrait = harness({ deviceType: 'tablet', portrait: true });
    await render(portrait);
    expect(q('.dl.dl-s--board')!.className).toMatch(/\bdl--p\b/);
  });

  it('[12 v1.6; QA P9-45, P9-55] a phone has the tabs too; a counter window too narrow for three columns takes the two-column layout', async () => {
    const phone = harness({ deviceType: 'phone', phone: true });
    await render(phone);
    expect(q('.dl.dl-s--board')!.className).toMatch(/\bdl--p\b/);
    expect(q('.dl-tabs')).not.toBeNull();
    m!.unmount();
    const wide = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: query === NARROW_KIOSK_QUERY, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    try {
      const kiosk = harness();
      await render(kiosk);
      expect(q('.dl.dl-s--board')!.className).toMatch(/\bdl--l\b/);
    } finally {
      window.matchMedia = wide;
    }
  });

  it('portrait: Kitchen · Ready · Road tabs, one section at a time', async () => {
    const h = harness({ portrait: true });
    await render(h);
    expect(q('.dl-rdy')!.hidden).toBe(false);
    expect(q('.dl-kit')!.hidden).toBe(true);
    m!.click(m!.button('Road'));
    expect(q('.dl-road')!.hidden).toBe(false);
    expect(q('.dl-rdy')!.hidden).toBe(true);
  });
});

describe('[12 v1.5 §8, DR-1, DR-2, DR-5, DR-15, 12-Q45; tests 75, 79] the board v1.5', () => {
  const rich = (): DeliveryBoardData => ({
    ...BOARD,
    deliveries: BOARD.deliveries.map((x) =>
      x.order_id === 'D16'
        ? { ...x, customer_name: 'Rania Khan', items_count: 4, address_text: 'House 12, Street 4', landmark: 'near the mosque', phone: '0300 1234567' }
        : x.order_id === 'D11'
          ? { ...x, came_back_at: NOW - 12 * MIN }
          : x.order_id === 'D22'
            ? { ...x, ready_eta_ms: NOW + 4 * MIN }
            : x,
    ),
  });

  it('the card: D-number, full name (QA bug 21: callers ask by name, DR-1 sends it full), items, address and phone; Back for n min; ready in n min', async () => {
    const h = harness({ board: () => ({ ok: true, data: rich() }) });
    await render(h);
    const card = q('[data-order="D16"]')!.textContent!;
    expect(card).toContain('D16');
    expect(card).toContain('Rania Khan · 4 items');
    expect(card).toContain('House 12, Street 4, near the mosque');
    expect(card).toContain('0300 1234567');
    expect(q('[data-order="D11"]')!.textContent).toContain('Back for 12 min');
    expect(q('.dl-kit [data-order="D22"]')!.textContent).toContain('ready in 4 min');
  });

  it('lanes: out with back-by and cash to hand in, free "In since"; Send only on the marked-in free rider', async () => {
    const h = harness();
    await render(h);
    expect(qa('.dl-road .dl-lane').map((e) => [e.dataset['rider'], e.dataset['state']])).toEqual([
      ['S_O', 'out'],
      ['S_A', 'free'],
    ]);
    expect(q('.dl-road [data-rider="S_O"]')!.textContent).toContain('Has Rs 2,840 to hand in');
    expect(q('.dl-road [data-rider="S_A"]')!.textContent).toContain('In since');
    expect(q('.dl-road [data-rider="S_A"]')!.textContent).toContain('Free to go');
    m!.click(q('[data-order="D16"]'));
    expect(m!.buttons().filter((b) => (b.textContent ?? '').startsWith('Send 1 bag')).map((b) => b.textContent)).toEqual(['Send 1 bag with Asad']);
  });

  it('Who is in today: mark Kashif in (#15); a rider on a trip refused (RIDER_ON_TRIP) is said', async () => {
    const h = harness({ command: (type, p) => (type === 'SetRiderAttendance' && (p as { rider_staff_id: string }).rider_staff_id === 'S_O' ? { ok: false, error: { kind: 'api', status: 409, code: 'RIDER_ON_TRIP', details: {} } } : { ok: true, data: { changed: true } }) });
    await render(h);
    m!.click(q('[data-open="riders"]'));
    const sheet = document.querySelector<HTMLElement>('.dl-riders')!;
    expect([...sheet.querySelectorAll<HTMLElement>('[data-rider]')].map((e) => [e.dataset['rider'], e.dataset['state']])).toEqual([
      ['S_O', 'out'],
      ['S_A', 'free'],
      ['S_K', 'not_in'],
    ]);
    m!.click(m!.button('Mark in', sheet.querySelector<HTMLElement>('[data-rider="S_K"]')!));
    await flush();
    expect(h.commands.at(-1)).toMatchObject({ type: 'SetRiderAttendance', payload: { rider_staff_id: 'S_K', present: true } });
    expect(h.queries).toHaveLength(2); // read again after the mark
    m!.click(m!.button('Mark out', document.querySelector<HTMLElement>('.dl-riders [data-rider="S_O"]')!));
    await flush();
    expect(h.commands.at(-1)).toMatchObject({ type: 'SetRiderAttendance', payload: { rider_staff_id: 'S_O', present: false } });
    expect(h.toasts.at(-1)).toMatchObject({ tone: 'warn', text: 'This rider is still on a trip. Settle it first.' });
  });

  it('Who is in today without dispatch-delivery: read only', async () => {
    const h = harness({ may: (p) => p !== 'dispatch-delivery' });
    await render(h);
    m!.click(q('[data-open="riders"]'));
    expect(document.querySelector('.dl-riders')!.querySelectorAll('button.tk-btn')).toHaveLength(0);
  });

  it('Areas: a paused area says until when and opens again; pause another for 1 hour (#12)', async () => {
    const h = harness();
    await render(h);
    m!.click(q('[data-open="areas"]'));
    const sheet = document.querySelector<HTMLElement>('.dl-areas')!;
    expect(sheet.querySelector('[data-area-id="A1"]')!.textContent).toContain('15 min ride');
    expect(sheet.querySelector('[data-area-id="A4"]')!.textContent).toContain('Paused until');
    m!.click(m!.button('Pause 1 hour', sheet.querySelector<HTMLElement>('[data-area-id="A1"]')!));
    await flush();
    expect(h.commands.at(-1)).toEqual({ type: 'SetDeliveryAreaPause', payload: { area_id: 'A1', until_ms: NOW + 60 * MIN } });
    expect(h.toasts.at(-1)!.text).toContain('Garden Block is paused until');
    m!.click(m!.button('Open again', document.querySelector<HTMLElement>('.dl-areas [data-area-id="A4"]')!));
    await flush();
    expect(h.commands.at(-1)).toEqual({ type: 'SetDeliveryAreaPause', payload: { area_id: 'A4', until_ms: null } });
  });

  it('Areas without pause-delivery-area: no pause buttons', async () => {
    const h = harness({ may: (p) => p !== 'pause-delivery-area' });
    await render(h);
    m!.click(q('[data-open="areas"]'));
    expect(document.querySelector('.dl-areas')!.querySelectorAll('button.tk-btn')).toHaveLength(0);
  });

  it('find by phone: the match with its state and door time; it opens the drawer', async () => {
    const h = harness({ board: () => ({ ok: true, data: rich() }) });
    await render(h, { renderDrawer: (id) => <div data-drawer={id} /> });
    const input = q('.dl-find input') as HTMLInputElement;
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(input, '4567');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(qa('[data-found]').map((e) => e.dataset['found'])).toEqual(['D16']);
    expect(q('[data-found="D16"]')!.textContent).toContain('Ready to go');
    expect(q('[data-found="D16"]')!.textContent).toContain('At the door by');
    m!.click(q('[data-found="D16"]'));
    expect(q('[data-drawer="D16"]')).not.toBeNull();
  });
});

// ⚠️ 12 v1.5 §8 Board, DR-2: the rider-lane time axis (frames Board_1920_en, Board_1280_en, BoardRoad_800_en,
// Board_1920_ur). One window now − 65 … now + 45 min: Owais out at now − 25 (36.36 %), back-by now + 16 (73.64 %);
// D10 promised now − 5 (54.55 %), D12 now + 15 (72.73 %); home right of D12 (wide + 8 %).
describe('[12 v1.5 §8 Board, DR-2] the rider-lane time axis', () => {
  const pct = (el: HTMLElement | null) => Number(el!.dataset['pct']);
  it('kiosk: axis ticks with the now label, the now line, the trip bar and leg, stops at their promise, home after the last stop', async () => {
    const h = harness();
    await render(h);
    expect(q('.dl-road .dl-axis .dl-axis__now')!.textContent).toMatch(/\d{1,2}:\d{2}/);
    expect(qa('.dl-road .dl-axis i').length).toBeGreaterThan(3);
    expect(pct(q('.dl-road .dl-now i'))).toBeCloseTo(59.0909, 3);
    const lane = q('.dl-road [data-rider="S_O"]')!;
    expect(pct(lane.querySelector('.dl-bar'))).toBeCloseTo(36.3636, 3);
    expect(Number(lane.querySelector<HTMLElement>('.dl-bar')!.dataset['width'])).toBeCloseTo(37.2727, 3);
    expect(lane.querySelector('.dl-leg')!.textContent).toMatch(/\d{1,2}:\d{2}/);
    const stops = [...lane.querySelectorAll<HTMLElement>('.dl-lane__t > .dl-stop')];
    expect(stops.map((s) => s.textContent)).toEqual(['D10', 'D12']);
    expect(pct(stops[0]!)).toBeCloseTo(54.5454, 3);
    expect(pct(stops[1]!)).toBeCloseTo(72.7272, 3);
    expect(pct(lane.querySelector('.dl-home'))).toBeCloseTo(80.7272, 3);
    expect(lane.querySelector('.dl-toks')).toBeNull();
    // a stop on the axis is still one tap that opens its delivery
    m!.unmount();
    await render(harness(), { renderDrawer: (id) => <i data-drawer={id} /> });
    m!.click(qa('.dl-road [data-rider="S_O"] .dl-stop')[1]!);
    expect(q('[data-drawer="D12"]')).not.toBeNull();
  });

  it('a free rider has no track; behind back-by the bar runs to now, marked over, home at now', async () => {
    const behind: DeliveryBoardData = { ...BOARD, riders: BOARD.riders.map((r) => (r.staff_id === 'S_O' ? { ...r, trip: { ...r.trip!, back_by: NOW - 14 * MIN } } : r)) };
    const h = harness({ board: () => ({ ok: true, data: behind }) });
    await render(h);
    expect(q('.dl-road [data-rider="S_A"] .dl-bar')).toBeNull();
    const lane = q('.dl-road [data-rider="S_O"]')!;
    expect(lane.querySelector('.dl-bar')!.className).toContain('dl-bar--over');
    expect(Number(lane.querySelector<HTMLElement>('.dl-bar')!.dataset['width'])).toBeCloseTo(59.0909 - 36.3636, 3);
    expect(pct(lane.querySelector('.dl-home'))).toBeCloseTo(Math.max(59.0909, 72.7272 + 8), 3);
  });

  it('landscape tablet and portrait: the compact gaps (13 % between stops, 11.5 % to home)', async () => {
    const close: DeliveryBoardData = { ...BOARD, deliveries: BOARD.deliveries.map((x) => (x.order_id === 'D10' ? { ...x, promised_at: NOW + 14 * MIN } : x)) };
    for (const o of [{ deviceType: 'tablet' }, { deviceType: 'tablet', portrait: true }]) {
      const h = harness({ ...o, board: () => ({ ok: true, data: close }) });
      await render(h);
      const stops = qa('.dl-road [data-rider="S_O"] .dl-lane__t > .dl-stop');
      expect(pct(stops[1]!) - pct(stops[0]!)).toBeCloseTo(13, 6);
      expect(pct(q('.dl-road [data-rider="S_O"] .dl-home')) - pct(stops[1]!)).toBeCloseTo(11.5, 6);
      m!.unmount();
      m = null;
    }
  });
});

// 12 delivery QA ui (owner QA 2026-12-20, bugs 15, 19, 21; 12 v1.6 §8 Board "late red"): a late kitchen card says so,
// the kitchen estimate turns into "n min behind" instead of vanishing, a paused area shows on the board, "No rider is in
// yet" reads as a warning, the find result is one compact strip
describe('[12 v1.6 §8 Board; QA bugs 15, 19, 21] kitchen cards, paused areas, the no-rider warning', () => {
  const kitchenBoard = (): DeliveryBoardData => ({
    deliveries: [
      d('D30', { ready: { points_ready: 0, points: 1 }, late: true, promised_at: NOW - 31 * MIN, customer_name: 'QA One' }),
      d('D31', { ready: { points_ready: 0, points: 1 }, ready_eta_ms: NOW - 3 * MIN }),
      d('D32', { ready: { points_ready: 0, points: 1 }, ready_eta_ms: NOW + 6 * MIN }),
    ],
    riders: [],
    paused_areas: [{ area_id: 'A4', until_ms: NOW + 60 * MIN }],
  });

  it('a late kitchen card is marked "Late n min"; the full name shows', async () => {
    await render(harness({ board: () => ({ ok: true, data: kitchenBoard() }) }));
    const card = q('.dl-kit [data-order="D30"]')!;
    expect(card.className).toContain('dl-k--late');
    expect(card.textContent).toContain('Late 31 min');
    expect(card.textContent).toContain('QA One');
    expect(q('.dl-kit [data-order="D32"]')!.className).not.toContain('dl-k--late');
  });

  it('past its ready estimate a card says how far behind the kitchen is; before it, "ready in"', async () => {
    await render(harness({ board: () => ({ ok: true, data: kitchenBoard() }) }));
    expect(q('.dl-kit [data-order="D31"] [data-ready-behind]')!.textContent).toBe('Kitchen 3 min behind');
    expect(q('.dl-kit [data-order="D32"]')!.textContent).toContain('ready in 6 min');
  });

  it('a paused area shows on the board until when', async () => {
    await render(harness({ board: () => ({ ok: true, data: kitchenBoard() }) }));
    expect(q('.dl-paused')!.getAttribute('role')).toBe('status');
    expect(q('.dl-paused')!.textContent).toContain('Old Town paused until');
  });

  it('"No rider is in yet" is a warning banner', async () => {
    await render(harness({ board: () => ({ ok: true, data: kitchenBoard() }) }));
    const idle = qa('.dl-road .dl-idle').find((e) => e.textContent!.includes('No rider is in yet'))!;
    expect(idle.className).toContain('dl-idle--warn');
    expect(idle.getAttribute('role')).toBe('status');
  });
});

// 12 delivery QA ui (owner QA round 2, bug 37): "No rider is in yet" showed while Asad was marked in and on the road.
// With riders in but none free the board says every rider is out; the "mark riders in" text only when nobody is in.
describe('[12 v1.6 §8 Board, DR-15; QA bug 37] no free rider vs no rider in', () => {
  it('riders in, all on a trip → "Every rider is out", not "No rider is in yet"', async () => {
    const data: DeliveryBoardData = {
      deliveries: [d('D14', { state: 'out', rider: { staff_id: 'S_A', name: 'Asad' }, trip_id: 'T9' })],
      riders: [
        { staff_id: 'S_A', name: 'Asad', state: 'out', in_since: NOW - 60 * MIN, out_deliveries: 1, out_since: NOW - 5 * MIN, trip: { trip_id: 'T9', dispatched_at: NOW - 5 * MIN, stops: [{ order_id: 'D14', token_label: 'D14', area_name: 'DHA', promised_at: NOW + 20 * MIN, state: 'out' }], back_by: NOW + 30 * MIN } },
        { staff_id: 'S_K', name: 'Kashif', state: 'not_in', out_deliveries: 0 },
      ],
    };
    await render(harness({ board: () => ({ ok: true, data }) }));
    const road = q('.dl-road')!.textContent!;
    expect(road).not.toContain('No rider is in yet');
    expect(road).toContain('Every rider is out');
  });

  it('nobody in → "No rider is in yet"', async () => {
    const data: DeliveryBoardData = { deliveries: [], riders: [{ staff_id: 'S_K', name: 'Kashif', state: 'not_in', out_deliveries: 0 }] };
    await render(harness({ board: () => ({ ok: true, data }) }));
    expect(q('.dl-road')!.textContent).toContain('No rider is in yet');
  });
});

// 12 delivery QA ui (owner QA round 2, bug 38): a Ready bag's tap picks it for a trip, so it needs its own way into
// the delivery — an "Open" button on the bag (a came-back bag too); a pick still toggles
describe('[12 v1.6 §8 Board; QA bug 38] ready and came-back bags open without search', () => {
  it('a pickable Ready bag has Open (opens the drawer); tapping the bag still picks it', async () => {
    await render(harness(), { renderDrawer: (id) => <i data-drawer={id} /> });
    const open = q('[data-open-bag="D17"]')!;
    expect(open.getAttribute('aria-label')).toBe('Open D17');
    m!.click(open);
    expect(q('[data-drawer="D17"]')).not.toBeNull();
    expect(q('[data-order="D17"]')!.getAttribute('aria-pressed')).toBe('false');
  });

  it('a came-back bag opens too', async () => {
    await render(harness(), { renderDrawer: (id) => <i data-drawer={id} /> });
    m!.click(q('[data-open-bag="D11"]'));
    expect(q('[data-drawer="D11"]')).not.toBeNull();
  });

  it('no drawer slot → no Open button', async () => {
    await render(harness());
    expect(q('[data-open-bag]')).toBeNull();
  });
});

// ⚠️ 12 v1.6 (QA, owner 2026-12-21 21:15, D-24 → R3-26): a delivery the kitchen dropped (03a §3.3 abandon, Q1
// `kitchen_dropped`) is in "Needs a look" at the bottom of the board, not in the kitchen nor its count; its card says
// "Dropped by the kitchen — no tap for 4 h" (the branch's hours); Dispatch picks it for a rider's Send (#2), Cancel opens
// the delivery on its Cancel (D-5 / D-6). Resend to the kitchen is not offered (no existing path: owner decision).
describe('[12 v1.6 D-24; QA R3-26] Needs a look', () => {
  const H4 = 4 * 60 * MIN;
  const DROPPED: DeliveryBoardData = {
    ...BOARD,
    deliveries: [
      ...BOARD.deliveries,
      d('D4', { ready: { points_ready: 0, points: 1 }, late: true, promised_at: NOW - 200 * MIN, kitchen_dropped: { no_tap_ms: H4 } }),
    ],
  };
  const board = () => ({ ok: true, data: DROPPED });

  it('the card is in Needs a look with the configured hours; In the kitchen does not list or count it', async () => {
    await render(harness({ board }));
    const look = q('[data-needs-look]')!;
    expect(look.textContent).toContain('Needs a look');
    expect(look.querySelector('[data-order="D4"]')!.textContent).toContain('Dropped by the kitchen — no tap for 4 h');
    const kit = q('.dl-kit')!;
    expect(kit.querySelector('[data-order="D4"]')).toBeNull();
    expect(kit.querySelector('h2 .dl-n')!.textContent).toBe('2'); // D22, D24 — not D4
    expect(look.querySelector('.dl-n')!.textContent).toBe('1');
    expect(look.textContent).not.toContain('Resend');
  });

  it('Dispatch picks it; the rider Send sends it (#2 DispatchTrip)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const h = harness({ board });
    await render(h);
    m!.click(m!.button('Dispatch', q('[data-needs-look]')!));
    expect(q('.dl-sum')!.textContent).toContain('1 picked');
    m!.click(m!.button('Send 1 bag with Asad'));
    m!.click(m!.button('Send Asad', document.querySelector('.dl-load')!));
    await act(async () => void vi.advanceTimersByTime(UNDO_MS));
    await flush();
    expect(h.commands[0]).toMatchObject({ type: 'DispatchTrip', payload: { rider_staff_id: 'S_A', order_ids: ['D4'] } });
  });

  it('Cancel opens the delivery on its Cancel; without dispatch-delivery no Dispatch', async () => {
    const seen: Array<[string, string | undefined]> = [];
    await render(harness({ board, may: (p) => p !== 'dispatch-delivery' }), { renderDrawer: (id, _close, start) => (seen.push([id, start]), <i data-drawer={id} />) });
    const look = q('[data-needs-look]')!;
    expect(look.textContent).not.toContain('Dispatch');
    m!.click(m!.button('Cancel', look));
    expect(q('[data-drawer="D4"]')).not.toBeNull();
    expect(seen.at(-1)).toEqual(['D4', 'cancel']);
  });
});

// ⚠️ 12 v1.6 (QA, owner D-28, R3-15): a delivery carried from an earlier business day says "Carried" on every tag of the
// board — the kitchen card, the ready bag, the road stop and the send toasts — whatever the date; today's "D2" as it is
describe('[12 v1.6 D-28 R3-15] a carried delivery\'s tag', () => {
  it('"D1 2026-12-21" reads "D1 · Carried · 21 Dec" on the card, the bag, the stop and the toasts; never the raw date', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const board: DeliveryBoardData = {
      ...BOARD,
      deliveries: [
        d('K1', { token_label: 'D1 2026-12-21', ready: { points_ready: 0, points: 1 } }),
        d('R1', { token_label: 'D3 2026-12-21' }),
        d('R2', { token_label: 'D2' }),
        d('O1', { token_label: 'D5 2026-12-21', state: 'out', rider: owais, trip_id: 'T1' }),
      ],
      riders: [
        { ...BOARD.riders[0]!, trip: { ...BOARD.riders[0]!.trip!, stops: [{ ...stop('O1'), token_label: 'D5 2026-12-21' }] } },
        ...BOARD.riders.slice(1),
      ],
    };
    const h = harness({ board: () => ({ ok: true, data: board }) });
    await render(h);
    expect(q('.dl-kit [data-order="K1"]')!.textContent).toContain('D1 · Carried · 21 Dec');
    // QA R3-26 minor (f149d0d17): the long tag wrapped in the big number font — only "D1" is big, the carry line is small
    const tok = q('.dl-kit [data-order="K1"] .tok')!;
    expect(tok.querySelector('.tok-carry')?.textContent).toContain('Carried · 21 Dec');
    expect(tok.firstChild?.textContent).toBe('D1');
    expect(q('.dl-rdy [data-order="R2"] .tok-carry')).toBeNull();
    expect(q('.dl-rdy [data-order="R1"]')!.textContent).toContain('D3 · Carried · 21 Dec');
    expect(q('.dl-rdy [data-order="R2"]')!.textContent).toContain('D2');
    expect(q('.dl-rdy [data-order="R2"]')!.textContent).not.toContain('Carried');
    expect(qa('.dl-road .dl-stop').map((e) => e.textContent)).toEqual(['D5 · Carried · 21 Dec']);
    expect(m!.container.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    m!.click(q('[data-order="R1"]'));
    m!.click(m!.button('Send 1 bag with Asad'));
    m!.click(m!.button('Send Asad', document.querySelector('.dl-load')!));
    expect(h.toasts.at(-1)!.text).toBe('Asad goes with D3 · Carried · 21 Dec');
    await act(async () => void vi.advanceTimersByTime(UNDO_MS));
    await flush();
    expect(h.toasts.at(-1)!.text).toBe('Asad is on the road with D3 · Carried · 21 Dec');
  });
});

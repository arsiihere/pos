import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MIN, NOW, row } from '../../../../../test/alert-rows';
import { flush, mount, reply, type Mounted } from '../../../../../test/dom';
import type { SocketLike } from '../../../alerts/socket';
import { fakeTimers, recordingSink } from '../../../alerts/test-fakes';
import { setLanguage } from '../../../../i18n';
import type { AlertRow } from '../../../alerts/store';
import type { SeatingLine } from '../../orders/contracts';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus } from '../../shell/live';
import { createPermissions } from '../../shell/permissions';
import { createToastBus } from '../../shell/toast';
import { StaffApp } from '../../StaffApp';
import type { Enqueue, EnqueueResult, MapTile } from '../contracts';
import { WaiterReady, readySub } from './WaiterReady';

// ⚠️ 01d v1.3.25 DN-16 (desk lead D4; frames WaiterReady, WaiterReady Urdu, WaiterEmpty at 390×844): the waiter
// phone's Food ready list and "I served".

const ME = { staff_id: 'S-OWAIS', name: 'Owais' };
const BILAL = { staff_id: 'S-BILAL', name: 'Bilal' };

function tile(table_id: string, name: string, holder: { staff_id: string; name: string } | null, joined: string[] = []): MapTile {
  return {
    table_id,
    name,
    seats: 4,
    archived: false,
    state: 'SEATED',
    seating_id: `SEAT-${table_id}`,
    party_size: 2,
    primary_table_id: table_id,
    joined_table_names: joined,
    holder,
    assignee: null,
    lock: null,
    opened_at: NOW - 30 * MIN,
    bill_requested_at: null,
    live_order_count: 1,
  } as MapTile;
}

const MAP = {
  as_of_seq: 3,
  floors: [
    {
      floor_id: 'F-G',
      name: 'Ground',
      archived: false,
      zones: [{ zone_id: null, name: null, tables: [tile('TG2', 'G2', BILAL), tile('TF6', 'F6', ME), tile('T5', '5', BILAL, ['5', '6'])] }],
    },
  ],
};

type Line = { name: string; quantity: number };
function ready(alert_id: string, identifier: string, lines: Line[], over: Partial<AlertRow> = {}): AlertRow {
  return row({
    alert_id,
    kind: 'ready_to_serve',
    family: 'action',
    set: 'recipient',
    lock: { kind_label_key: 'alert.ready_to_serve.lock', table_code: null, point_code: 'Pass' },
    card: {
      kind_label_key: 'alert.ready_to_serve.card',
      table_code: null,
      point_code: 'Pass',
      details: { identifier, lines: lines.map((l) => ({ ...l, state: 'ready' })) },
    },
    target: { type: 'order', order_id: `O-${alert_id}` },
    ...over,
  });
}

const G2 = ready('G2', 'G2', [
  { name: 'Chicken tikka', quantity: 1 },
  { name: 'Naan', quantity: 2 },
]);
const F6 = ready('F6', 'F6', [{ name: 'Handi chicken', quantity: 1 }, { name: 'Naan', quantity: 1 }], { raised_at: NOW - 1 * MIN });

function sline(order_item_id: string, over: Partial<SeatingLine> = {}): SeatingLine {
  return {
    order_item_id,
    order_id: 'O-G2',
    parent_order_item_id: null,
    line_kind: 'item',
    item_id: `I-${order_item_id}`,
    deal_id: null,
    name: order_item_id,
    sale_unit: 'piece',
    quantity: 1,
    units: 1,
    live_units: 1,
    comped_units: 0,
    removed_units: 0,
    voided_units: 0,
    returned_units: 0,
    refundable_minor: 50_000,
    comp_minor: 0,
    comp_voided_minor: 0,
    removed_minor: 0,
    refund_minor: 0,
    line_total_minor: 50_000,
    billed_minor: 50_000,
    return_of: null,
    served_from_zone_id: null,
    zone_served: false,
    added_at: NOW - 20 * MIN,
    served_at: null,
    served_source: null,
    is_food: true,
    kitchen_note: null,
    stage: 'done',
    fired: true,
    ...over,
  };
}

function orderOf(lines: SeatingLine[]) {
  return {
    ok: true as const,
    data: {
      kind: 'order' as const,
      order: { order_id: 'O-G2', order_type: 'dine_in', seating_id: 'SEAT-TG2', placed_by: { staff_id: BILAL.staff_id, name: 'Bilal' }, placed_at: NOW - 20 * MIN, follow_up: false, cancelled: false, billed: false, has_phone: false, promise_ms: null, lines },
    },
  };
}

function makeShell(o: { online?: boolean; lines?: SeatingLine[]; enqueue?: EnqueueResult } = {}) {
  const live = createLiveBus();
  live.frame({ type: 'catch_up', as_of_seq: 3, state: { tables: MAP } } as never);
  const orderView = vi.fn(async () => orderOf(o.lines ?? []));
  const send = vi.fn(async () => o.enqueue ?? ({ status: 'sent', result: { served: 2, skipped: [] } } as EnqueueResult));
  const enqueue = Object.assign(send, { pendingFor: () => 0, pendingCount: () => 0, subscribe: () => () => {} });
  const toasts = createToastBus();
  const shell = {
    device: { token: 'D', id: 'D-PH', type: 'phone' },
    live,
    orders: { orderView },
    tables: { tableMap: vi.fn(async () => ({ ok: true, data: MAP })) },
    permissions: createPermissions({ 'mark-served': { grant: 'allowed', scope: 'branch' } }),
    toasts,
    enqueue: enqueue as unknown as Enqueue,
    clock: { nowMs: () => NOW, utcOffsetMs: 0 },
    me: ME,
    online: o.online ?? true,
    phone: true,
    portrait: false,
  } as unknown as Shell;
  return { shell, orderView, send };
}

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
  setLanguage('en');
});

function render(rows: readonly AlertRow[], o: Parameters<typeof makeShell>[0] = {}) {
  const s = makeShell(o);
  m = mount();
  m.render(
    <ShellContext.Provider value={s.shell}>
      <WaiterReady rows={rows} />
    </ShellContext.Provider>,
  );
  const plain = (t: string | null | undefined) => (t ?? '').replace(/[⁦-⁩]/g, '');
  const rowsShown = () =>
    [...m!.container.querySelectorAll('.dn-nyr')].map((e) => `${plain(e.querySelector('.dn-code')?.textContent)}|${plain(e.querySelector('b')?.textContent)}|${plain(e.querySelector('small')?.textContent)}`);
  const serve = () => m!.container.querySelector<HTMLButtonElement>('.dn-pbar button');
  const note = () => plain(m!.container.querySelector('.dn-pbar small')?.textContent);
  return { ...s, m, rowsShown, serve, note };
}

describe('[01d v1.3.25 DN-16] the waiter phone’s Food ready', () => {
  it('DN-16a: a row names its table (the alert’s identifier), Σ details.lines quantity dishes, and whose table from the map', () => {
    const one = ready('X9', 'X9', [{ name: 'Daal', quantity: 1 }], { raised_at: NOW - 30 * 1000 });
    const merged = ready('T56', 'T5 + T6', [{ name: 'Karahi', quantity: 1 }], { raised_at: NOW });
    const v = render([G2, F6, one, merged]);
    expect(v.rowsShown()).toEqual([
      'G2|3 dishes · Bilal’s table|Chicken tikka, 2 Naan · at the pass',
      'F6|2 dishes · your table|Handi chicken, Naan · at the pass',
      // no tile of that name on the map → no holder part; one dish is "1 dish"
      'X9|1 dish|Daal · at the pass',
      // a merged seating: the tile whose label is "T5 + T6"
      'T5+T6|1 dish · Bilal’s table|Karahi · at the pass',
    ]);
  });

  it('DN-16b: one row per OPEN ready_to_serve alert of the store, oldest first (closed rows and other kinds are left out)', () => {
    const older = ready('OLD', 'F6', [{ name: 'Tea', quantity: 1 }], { raised_at: NOW - 9 * MIN });
    const closed = ready('CLS', 'G2', [{ name: 'Tea', quantity: 1 }], { raised_at: NOW - 20 * MIN, state: 'closed', close_reason: 'done' });
    const other = row({ alert_id: 'V1', raised_at: NOW - 30 * MIN });
    const v = render([G2, F6, closed, other, older]);
    expect(v.rowsShown().map((r) => r.split('|')[2])).toEqual(['Tea · at the pass', 'Chicken tikka, 2 Naan · at the pass', 'Handi chicken, Naan · at the pass']);
    expect(v.serve()!.textContent).toBe('I served F6 · 1 dish');
  });

  it('DN-16c: empty → "Nothing at the pass" / "When food is ready for your floors it rings here with the table number." and no button', () => {
    const v = render([]);
    expect(v.m.container.querySelector('.tk-empty b')!.textContent).toBe('Nothing at the pass');
    expect(v.m.container.querySelector('.tk-empty p')!.textContent).toBe('When food is ready for your floors it rings here with the table number.');
    expect(v.serve()).toBeNull();
  });

  it('DN-16d: "I served G2 · 3 dishes" reads order-view of the alert’s order once and sends MarkServed for its ready, unserved, live, weighed lines', async () => {
    const lines = [
      sline('L1'),
      sline('L2'),
      sline('L3', { stage: 'cooking' }),
      sline('L4', { stage: 'served', served_at: NOW - MIN }),
      sline('L5', { live_units: 0, removed_units: 1 }),
      sline('L6', { line_total_minor: null, quantity: null }),
      sline('L7', { stage: 'added', fired: false }),
    ];
    const v = render([G2, F6], { lines });
    expect(v.serve()!.textContent).toBe('I served G2 · 3 dishes');
    expect(v.note()).toBe('Bilal sees “Served by Owais”');
    v.m.click(v.serve());
    await flush();
    expect(v.orderView.mock.calls).toEqual([['O-G2']]);
    expect(v.send).toHaveBeenCalledTimes(1);
    const [type, payload, meta] = v.send.mock.calls[0] as unknown as [string, unknown, { label: string; table_id?: string; seating_id?: string }];
    expect(type).toBe('MarkServed');
    expect(payload).toEqual({ lines: [{ order_id: 'O-G2', order_item_ids: ['L1', 'L2'] }] });
    expect(meta).toMatchObject({ seating_id: 'SEAT-TG2', table_id: 'TG2' });
  });

  it('DN-16e: nothing left to serve (served elsewhere meanwhile) → no command; the row says "Already served"', async () => {
    const v = render([G2], { lines: [sline('L1', { stage: 'served', served_at: NOW - MIN })] });
    v.m.click(v.serve());
    await flush();
    expect(v.orderView).toHaveBeenCalledTimes(1);
    expect(v.send).not.toHaveBeenCalled();
    expect(v.rowsShown()[0]).toBe('G2|3 dishes · Bilal’s table|Already served');
  });

  it('DN-16f: 409 ITEM_WRONG_STAGE { stage: weight_pending } → "Weigh first — then mark it served"; offline the button is off with "Needs the hub"', async () => {
    const refused: EnqueueResult = { status: 'refused', error: { kind: 'api', status: 409, code: 'ITEM_WRONG_STAGE', details: { order_item_id: 'L1', stage: 'weight_pending' } } as never };
    const v = render([G2], { lines: [sline('L1')], enqueue: refused });
    v.m.click(v.serve());
    await flush();
    expect(v.send).toHaveBeenCalledTimes(1);
    expect(v.rowsShown()[0]).toBe('G2|3 dishes · Bilal’s table|Weigh first — then mark it served');
    v.m.unmount();
    m = null;

    const off = render([G2], { online: false, lines: [sline('L1')] });
    expect(off.serve()!.disabled).toBe(true);
    expect(off.note()).toBe('Needs the hub');
    off.m.click(off.serve());
    await flush();
    expect(off.orderView).not.toHaveBeenCalled();
    expect(off.send).not.toHaveBeenCalled();
  });

  it('WaiterReady Urdu: the row, the empty state and the button read the strings table', () => {
    setLanguage('ur');
    const v = render([G2, F6]);
    expect(v.rowsShown()[0]).toBe('G2|3 ڈشیں · Bilal کی میز|Chicken tikka، 2 Naan · پاس پر');
    expect(v.rowsShown()[1]).toBe('F6|2 ڈشیں · آپ کی میز|Handi chicken، Naan · پاس پر');
    expect(v.serve()!.textContent!.replace(/[⁦-⁩]/g, '')).toBe('میں نے G2 کو دے دیا · 3 ڈشیں');
    v.m.unmount();
    m = null;
    const e = render([]);
    expect(e.m.container.querySelector('.tk-empty b')!.textContent).toBe('پاس پر کچھ نہیں');
  });
});

// The shell: a phone reaches Food ready from its map (#/ready); the page reads the store's rows, the bar says "Food ready".
class FakeSocket implements SocketLike {
  readyState = 0;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number; reason: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  send(): void {}
  close(): void {}
}

describe('[01d v1.3.25 DN-16 (b)] Food ready in the phone shell', () => {
  it('the phone map’s Food ready chip (count of open ready rows) opens #/ready: the rows and the bar title "Food ready"', async () => {
    window.location.hash = '';
    window.localStorage.clear();
    window.sessionStorage.clear();
    const realMedia = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width: 760px'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    const ALLOWED = { grant: 'allowed', scope: { kind: 'branch' } };
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      switch (`${init?.method ?? 'GET'} ${url.split('?')[0]}`) {
        case 'GET /queries/staff-roster':
          return reply(200, { data: { staff: [{ staff_id: ME.staff_id, display_name: ME.name, locked_until: null }], active_session: null } });
        case 'POST /auth/pin':
          return reply(200, { data: { session_token: 'SESS-1', session_id: 'X1', staff_id: ME.staff_id, display_name: ME.name, role_ids: [], idle_ttl_ms: 600_000 } });
        case 'GET /queries/session':
          return reply(200, { data: { permissions: { 'mark-served': ALLOWED }, device: { device_id: 'D-PH', screens: ['dine_in'], access: 'listed', point_id: null } } });
        case 'GET /queries/alerts-inbox':
          return reply(200, { data: { alerts: [] }, meta: { next_cursor: null } });
        case 'GET /queries/table-map':
          return reply(200, { data: MAP });
        case 'GET /queries/branch-config':
          return reply(200, { data: { config_version: 1, snapshot_hash: 'h', snapshot: {}, hub_time: { now_ms: NOW, utc_offset_ms: 0 } } });
        default:
          return reply(404, { error: { code: 'NOT_FOUND', details: {} } });
      }
    });
    const sockets: FakeSocket[] = [];
    const timers = fakeTimers();
    try {
      m = mount();
      m.render(
        <StaffApp
          device={{ token: 'DEV-TOK', id: 'D-PH', type: 'phone' }}
          meta={{ tenantId: 'TEN-1', branchId: 'BR-1', branchName: 'Gulberg', hubNowMs: NOW, utcOffsetMs: 0 }}
          fetch={fetch}
          createSocket={() => {
            const s = new FakeSocket();
            sockets.push(s);
            return s;
          }}
          sink={recordingSink(timers)}
          timers={timers}
        />,
      );
      await flush();
      if (m.container.querySelector('.pin__keys') === null) m.click(m.button(ME.name));
      const keys = m.container.querySelector('.pin__keys')!;
      for (const d of '1234') m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === d));
      m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === 'Sign in'));
      await flush(8);
      const alerts = { alerts: [G2, F6].map((r) => ({ ...r, seen_by_me: false, from_business_day: null })) };
      for (const s of sockets) {
        s.readyState = 1;
        act(() => s.onopen?.({}));
        act(() => s.onmessage?.({ data: JSON.stringify({ type: 'catch_up', as_of_seq: 3, state: { tables: MAP, alerts } }) }));
      }
      act(() => void (window.location.hash = '#/tables'));
      await flush(6);
      const chip = m.container.querySelector<HTMLElement>('[data-ready]')!;
      expect(chip.textContent).toBe('Food ready 2');
      m.click(chip);
      await flush(6);
      expect(window.location.hash).toBe('#/ready');
      expect([...m.container.querySelectorAll('.dn-wr .dn-nyr .dn-code')].map((e) => e.textContent)).toEqual(['G2', 'F6']);
      expect(m.container.querySelector('.dn-wr .dn-pbar button')!.textContent).toBe('I served G2 · 3 dishes');
      expect(m.container.querySelector('h1')!.textContent).toBe('Food ready');
    } finally {
      window.matchMedia = realMedia;
      window.location.hash = '';
    }
  });
});

describe('[GAPS DN-G30] the line under "Food ready"', () => {
  const two = {
    ...MAP,
    floors: [
      ...MAP.floors,
      { floor_id: 'F-F', name: 'Family Hall', archived: false, zones: [{ zone_id: 'Z1', name: 'Hall', tables: [tile('TF1', 'F1', ME)] }] },
      { floor_id: 'F-R', name: 'Rooftop', archived: false, zones: [{ zone_id: null, name: null, tables: [tile('TR1', 'R1', BILAL)] }] },
    ],
  };
  afterEach(() => setLanguage('en'));

  it('my name, then the floors I hold a table on, in map order: "Owais · Ground + Family Hall"', () => {
    expect(readySub(two, ME.staff_id, 'Owais')).toBe('Owais · Ground + Family Hall');
    expect(readySub(two, BILAL.staff_id, 'Bilal')).toBe('Bilal · Ground + Rooftop');
  });

  it('no table held, no map or no staff id → the name alone', () => {
    expect(readySub(two, 'S-NOBODY', 'Sana')).toBe('Sana');
    expect(readySub(null, ME.staff_id, 'Owais')).toBe('Owais');
    expect(readySub(two, null, 'Owais')).toBe('Owais');
  });
});

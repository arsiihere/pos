import type { AlertLinkTarget } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOW, requestRow } from '../../../test/alert-rows';
import { flush, mount, reply, type Mounted } from '../../../test/dom';
import type { Device, PageMeta } from '../staff/api';
import type { OrderViewBody } from '../staff/orders/contracts';
import type { TableMapBody } from '../staff/tables/contracts';
import { StaffApp } from '../staff/StaffApp';
import type { SocketLike } from './socket';
import { fakeTimers, recordingSink } from './test-fakes';
import { NeedsRow } from '../staff/tables/map/FloorNeeds';

// ⚠️ 01d v1.3.36 QA23-3 (manager-qa23): one rule (the shell's answerHere) says whether the signed-in person answers a
// request here. The card's Open of a free-item request whose frame carries no answers (a lock-only view) while the
// hub's requests-to-answer lists it as answerable opens Approve / Reject over the table's sheet — on the floor and with
// a sheet open. The floor's "Floor now" row says "Tap to answer" there. End to end: e2e/05-manager-qa23.spec.ts.

vi.mock('../staff/tables/map/TableMap', () => ({
  TableMap: () => <div className="map"><div data-table="T4" /></div>,
}));
vi.mock('../staff/tables/sheet/TableSheet', () => ({
  TableSheet: ({ seating_id }: { table_id: string; seating_id: string | null }) => (
    <div data-seating={seating_id ?? ''}>
      <div className="ol" data-line="L1" />
    </div>
  ),
}));

let scrolled: Element[] = [];
beforeEach(() => {
  scrolled = [];
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this);
  };
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  window.history.replaceState(null, '', '#/requests');
  // a phone keeps its sign-in for the tab (05 v1.0.50 QD-13): every case signs in afresh
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

const LINE_T: AlertLinkTarget = { type: 'order_line', order_id: 'O1', order_item_id: 'L1' };

const MAP: TableMapBody = {
  as_of_seq: 1,
  floors: [
    {
      floor_id: 'F1',
      name: 'Main',
      archived: false,
      zones: [
        {
          zone_id: null,
          name: null,
          tables: [
            {
              table_id: 'T4', name: 'T4', seats: 4, archived: false, state: 'SEATED', seating_id: 'S4', party_size: 2, primary_table_id: 'T4',
              joined_table_names: [], holder: null, assignee: null, lock: null, opened_at: 0, bill_requested_at: null, live_order_count: 1,
            },
          ],
        },
      ],
    },
  ],
};

function body(over: Partial<OrderViewBody> = {}): OrderViewBody {
  return {
    order_id: 'O1',
    placed_by: { staff_id: 'ST-1', name: 'Hamza' },
    placed_at: 0,
    follow_up: false,
    cancelled: false,
    billed: false,
    has_phone: false,
    promise_ms: null,
    lines: [
      {
        order_item_id: 'L1', order_id: 'O1', parent_order_item_id: null, line_kind: 'item', item_id: 'I1', deal_id: null, name: 'Karahi', sale_unit: 'piece',
        quantity: 2, units: 2, live_units: 2, comped_units: 0, removed_units: 0, voided_units: 0, returned_units: 0, refundable_minor: 0, comp_minor: 0,
        comp_voided_minor: 0, removed_minor: 0, refund_minor: 0, line_total_minor: 0, billed_minor: 0, return_of: null, served_from_zone_id: null,
        zone_served: false, added_at: 0, served_at: null, served_source: null, is_food: true, kitchen_note: null, stage: 'cooking', fired: true,
      },
    ],
    order_type: 'dine_in',
    seating_id: 'S4',
    ...over,
  };
}

// ------------------------------------------------------------------------------------------------ the shell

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
  frame(obj: unknown): void {
    this.readyState = 1;
    this.onmessage?.({ data: JSON.stringify(obj) });
  }
}

const META: PageMeta = { tenantId: 'TEN-1', branchId: 'BR-1', branchName: 'Gulberg', hubNowMs: NOW, utcOffsetMs: 0 };
const TABLET: Device = { token: 'DEV-TOK', id: 'D-T3', type: 'tablet' };

// ⚠️ 05 v1.0.86 QA23-4: the hub's business day and its inbox list (what the next read returns)
const hubDay: { day: unknown; inbox: unknown[] } = { day: null, inbox: [] };
beforeEach(() => {
  hubDay.day = null;
  hubDay.inbox = [];
});

function shellHub(requests: unknown[], view: (url: string) => Response | Promise<Response>) {
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0]!;
    const method = init?.method ?? 'GET';
    calls.push({ method, path, body: init?.body === undefined ? undefined : JSON.parse(init.body as string) });
    switch (`${method} ${path}`) {
      case 'GET /queries/staff-roster':
        return reply(200, { data: { staff: [{ staff_id: 'S-IMRAN', display_name: 'Imran', locked_until: null }], active_session: null } });
      case 'POST /auth/pin':
        return reply(200, { data: { session_token: 'SESS-1', session_id: 'X1', staff_id: 'S-IMRAN', display_name: 'Imran', role_ids: [], idle_ttl_ms: 600_000 } });
      case 'GET /queries/session':
        return reply(200, { data: { permissions: { 'approve-void': { grant: 'allowed' } } } });
      case 'GET /queries/alerts-inbox':
        return reply(200, { data: { alerts: hubDay.inbox }, meta: { next_cursor: null } });
      case 'GET /queries/business-day':
        return reply(200, { data: { day: hubDay.day } });
      case 'GET /queries/branch-config':
        return reply(200, { data: { config_version: 1, snapshot_hash: 'h', snapshot: {}, hub_time: { now_ms: NOW, utc_offset_ms: 0 } } });
      case 'GET /queries/requests-to-answer':
        return reply(200, { data: { requests } });
      case 'GET /queries/my-requests':
        return reply(200, { data: { requests: [] } });
      case 'GET /queries/table-map':
        return reply(200, { data: MAP });
      case 'GET /queries/order-view':
        return view(url);
      case 'POST /commands/answer-request':
        return reply(200, { data: { result: { alert_id: 'R1', decision: 'approve', answered_at: NOW } } });
      case 'POST /commands/mark-alerts-seen':
        return reply(200, { data: { command_id: 'C', event_ids: [], result: { seen: [] } } });
      default:
        return reply(404, { error: { code: 'NOT_FOUND', message: `${method} ${path}`, details: {} } });
    }
  });
  return { fetch, calls };
}

let mm: Mounted | null = null;
afterEach(() => {
  mm?.unmount();
  mm = null;
});

async function shell(requests: unknown[], view: (url: string) => Response | Promise<Response>, dev: Device = TABLET) {
  const sockets: FakeSocket[] = [];
  window.location.hash = '';
  const h = shellHub(requests, view);
  const timers = fakeTimers();
  mm = mount();
  mm.render(
    <StaffApp
      device={dev}
      meta={META}
      fetch={h.fetch}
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
  const m = mm;
  if ((m.container.textContent ?? '').includes('Imran')) m.click(m.button('Imran'));
  const keys = m.container.querySelector('.pin__keys')!;
  for (const d of '1234') m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === d));
  m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === 'Sign in'));
  await flush(8);
  for (const s of sockets) s.frame({ type: 'catch_up', as_of_seq: 0, state: {} });
  await flush(4);
  window.location.hash = '#/requests';
  await flush(8);
  return { h, m, sockets };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function approveWithPin(m: Mounted): Promise<void> {
  m.click(m.button('Approve'));
  const keys = m.container.querySelector('.pin__keys')!;
  for (const d of '1234') m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === d));
  m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === 'Approve'));
  await flush(8);
}
describe('[01d v1.3.36 QA23-3] a free-item card answers on the approver\'s phone, whatever its frame carries', () => {
  const PHONE: Device = { token: 'DEV-TOK', id: 'D-P1', type: 'phone' };
  const comp = requestRow({
    alert_id: 'R1',
    kind: 'comp',
    family: 'action',
    target: LINE_T,
    lock: { kind_label_key: 'alert.comp.lock', table_code: 'T4', point_code: null, requester_name: 'Bilal' },
    card: { kind_label_key: 'alert.comp.card', table_code: 'T4', point_code: null, requester_name: 'Bilal', device_name: null, details: { item: 'Halwa Puri', quantity: 1, amount: 45_000, reason: 'late' } },
  });
  // the lock-only view of the same request (no answers, can_answer false): the tap rule alone would open the table only
  const lockOnly = { ...comp, answers: [], can_answer: false, state: 'open', close_reason: null, decision: null, by_name: null, silent: false };
  for (const where of ['#/tables', '#/tables/T4?seating_id=S4']) {
    it(`on ${where}: Open → Approve / Reject on top; the answer is for that request`, async () => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
      const { h, m, sockets } = await shell([comp], () => reply(200, { data: body() }), PHONE);
      window.location.hash = where;
      await flush(8);
      for (const s of sockets) s.frame({ type: 'alert', alert: lockOnly });
      await flush(8);
      m.click(m.button('Open', m.container.querySelector('.abns [data-alert="R1"]')!));
      await flush(8);
      await wait(60);
      await flush(8);
      expect(window.location.hash).toBe('#/tables/T4?seating_id=S4');
      const sheet = m.container.querySelector('.dlg[aria-modal="true"]');
      expect(sheet?.textContent).toContain('Halwa Puri');
      expect(m.button('Approve', sheet!)).toBeTruthy();
      expect(m.button('Reject', sheet!)).toBeTruthy();
      await approveWithPin(m);
      expect(h.calls.filter((c) => c.path === '/commands/answer-request').map((c) => (c.body as { payload: { alert_id: string } }).payload.alert_id)).toEqual(['R1']);
    });
  }

  it('"Floor now": an approval this person answers here reads "Tap to answer"; elsewhere "Answered on the manager\'s own device"', () => {
    const item = { key: 'approval:R1', kind: 'approval' as const, table_id: 'T4', seating_id: 'S4', name: 'T4', minutes: 1, who: 'Bilal', approval: 'comp' as const, alert_id: 'R1' };
    const m1 = mount();
    m1.render(<NeedsRow item={{ ...item, answerable: true }} asOf={null} onOpen={() => {}} />);
    const here = m1.container.querySelector('[data-kind="approval"] small')?.textContent;
    m1.unmount();
    const m2 = mount();
    m2.render(<NeedsRow item={item} asOf={null} onOpen={() => {}} />);
    const elsewhere = m2.container.querySelector('[data-kind="approval"] small')?.textContent;
    m2.unmount();
    expect(here).toBe('Tap to answer');
    expect(elsewhere).not.toBe('Tap to answer');
  });
});

describe('[05 v1.0.86 QA23-4] Start day re-reads the inbox: the new business day\'s list, never Day 1\'s', () => {
  const PHONE: Device = { token: 'DEV-TOK', id: 'D-P1', type: 'phone' };
  const day = (date: string, opened_at: number, closed_at: number | null) => ({ business_date: date, opened_at, closed_at, prev_closed_at: null, z_no: null });
  const closedRow = (alert_id: string, raised_at: number) => ({ ...requestRow({ alert_id, raised_at }), state: 'closed', close_reason: 'answered', decision: 'approve', by_name: 'Imran', closed_at: raised_at + 60_000, moved_to_name: null, for_staff_name: null });

  it('Day 1 closed → "· closed" header; BusinessDayOpened → the inbox and its day are read again, Day 1\'s rows leave', async () => {
    const day1Open = NOW - 10 * 3_600_000;
    hubDay.day = day('2026-11-13', day1Open, NOW - 60 * 60_000);
    hubDay.inbox = [closedRow('D1-ROW', day1Open + 60 * 60_000)];
    const { h, m, sockets } = await shell([], () => reply(200, { data: body() }), PHONE);
    window.location.hash = '#/inbox';
    await flush(8);
    const reads = () => h.calls.filter((c) => c.path === '/queries/alerts-inbox').length;
    const before = reads();
    expect(m.container.querySelector('[data-business-date]')?.textContent).toContain('· closed');
    expect(m.container.querySelector('[data-alert="D1-ROW"]')).not.toBeNull();
    // Start day (Day 2) on the desk: the hub's list is now Day 2's (empty so far)
    hubDay.day = day('2026-11-13', NOW - 5 * 60_000, null);
    hubDay.inbox = [];
    for (const s of sockets) s.frame({ type: 'event', seq: 50, event: { event_id: 'E50', event_type: 'BusinessDayOpened', schema_version: 1, payload: {} } });
    await flush(12);
    expect(reads()).toBeGreaterThan(before);
    expect(m.container.textContent).not.toContain('· closed');
    expect(m.container.querySelector('[data-alert="D1-ROW"]')).toBeNull();
  });
});

describe('[14 P-24, P7-28] a supplier payment that was answered', () => {
  it('the live result carries no name: the inbox is read once, and its row then says the supplier', async () => {
    const { h, m, sockets } = await shell([], () => reply(200, { data: body() }));
    window.location.hash = '#/inbox';
    await flush(8);
    const reads = () => h.calls.filter((c) => c.path === '/queries/alerts-inbox').length;
    const before = reads();
    const lock = { kind_label_key: 'alert.request_result.lock', table_code: null, point_code: null, requester_name: 'Imran' };
    const result = {
      alert_id: 'RES', kind: 'request_result', family: 'info', step: 0, escalation: false, set: 'recipient', for_staff_id: null, lock, raised_at: NOW, outcome: 'rejected', by_name: 'Hamza',
      request_label_key: 'alert.petty_cash.lock', card: { ...lock, kind_label_key: 'alert.request_result.card', device_name: null, details: { amount: 1_200_000 } },
    };
    const money = { direction: 'out', supplier: { name: 'Karim Traders', owed_minor: 100, bills: [] } };
    hubDay.inbox = [{ ...result, money, seen_by_me: false, moved_to_name: null, for_staff_name: null, state: 'open', close_reason: null }];
    for (const s of sockets) s.frame({ type: 'alert', alert: result });
    await flush(12);
    expect(reads()).toBe(before + 1);
    expect(m.container.querySelector('[data-alert="RES"]')?.textContent).toContain('Karim Traders');
  });

  it('a request that comes while the inbox is open names its supplier there too, before the answer; its close asks for no second read', async () => {
    const { h, m, sockets } = await shell([], () => reply(200, { data: body() }));
    window.location.hash = '#/inbox';
    await flush(8);
    const reads = () => h.calls.filter((c) => c.path === '/queries/alerts-inbox').length;
    const before = reads();
    const lock = { kind_label_key: 'alert.petty_cash.lock', table_code: null, point_code: null, requester_name: 'Usman' };
    const asked = requestRow({ alert_id: 'ASK', kind: 'petty_cash', lock, card: { ...lock, kind_label_key: 'alert.petty_cash.card', device_name: null, details: { amount: 1_200_000, reason: 'supplier_payment' } } });
    const frame: Record<string, unknown> = { ...asked };
    for (const k of ['can_answer', 'seen_by_me', 'from_business_day']) delete frame[k];
    hubDay.inbox = [{ ...frame, money: { direction: 'out', supplier: { name: 'Karim Traders', owed_minor: 100, bills: [] } }, seen_by_me: false, moved_to_name: null, for_staff_name: null, state: 'open', close_reason: null }];
    const card = () => m.container.querySelector('.lcard [data-alert="ASK"]')?.textContent ?? '';
    for (const s of sockets) s.frame({ type: 'alert', alert: frame });
    await flush(12);
    expect(card()).toContain('Karim Traders');
    expect(card()).toContain('Pay a supplier from the counter');
    expect(reads()).toBe(before + 1);
    for (const s of sockets) s.frame({ type: 'alert_closed', alert_id: 'ASK', reason: 'answered', decision: 'reject', by_name: 'Hamza' });
    await flush(12);
    expect(card()).toContain('Karim Traders · Rs 12,000');
    expect(reads()).toBe(before + 1);
  });
});

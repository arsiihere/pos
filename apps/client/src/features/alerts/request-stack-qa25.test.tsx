import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIN, NOW, requestRow } from '../../../test/alert-rows';
import { flush, mount, reply, type Mounted } from '../../../test/dom';
import type { Device, PageMeta } from '../staff/api';
import { StaffApp } from '../staff/StaffApp';
import { requestStack } from './request-stack';
import type { AlertRow } from './store';
import type { SocketLike } from './socket';
import { fakeTimers, recordingSink, type FakeTimers } from './test-fakes';
import { Banners } from './Banner';

// ⚠️ 01d v1.3.38 QA25-3 (manager-qa25): every open request the signed-in person can act on keeps a place in ONE stack
// card — newest on top, "+{n} waiting" — read from the open rows (never hidden after 6 s); a newer request never
// replaces an older one; answering (closing) the top shows the next. On a phone, a tablet and the counter alike.
// End to end: e2e/05-manager-qa25.spec.ts (QA25-3).

vi.mock('../staff/tables/map/TableMap', () => ({ TableMap: () => <div className="map" /> }));

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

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

function hub(requests: () => unknown[]) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0]!;
    switch (`${init?.method ?? 'GET'} ${path}`) {
      case 'GET /queries/staff-roster':
        return reply(200, { data: { staff: [{ staff_id: 'S-IMRAN', display_name: 'Imran', locked_until: null }], active_session: null } });
      case 'POST /auth/pin':
        return reply(200, { data: { session_token: 'SESS-1', session_id: 'X1', staff_id: 'S-IMRAN', display_name: 'Imran', role_ids: [], idle_ttl_ms: 600_000 } });
      case 'GET /queries/session':
        return reply(200, { data: { permissions: { 'approve-void': { grant: 'allowed' } } } });
      case 'GET /queries/alerts-inbox':
        return reply(200, { data: { alerts: [] }, meta: { next_cursor: null } });
      case 'GET /queries/business-day':
        return reply(200, { data: { day: null } });
      case 'GET /queries/branch-config':
        return reply(200, { data: { config_version: 1, snapshot_hash: 'h', snapshot: {}, hub_time: { now_ms: NOW, utc_offset_ms: 0 } } });
      case 'GET /queries/requests-to-answer':
        return reply(200, { data: { requests: requests() } });
      case 'GET /queries/my-requests':
        return reply(200, { data: { requests: [] } });
      case 'GET /queries/table-map':
        return reply(200, { data: { as_of_seq: 1, floors: [] } });
      case 'POST /commands/mark-alerts-seen':
        return reply(200, { data: { command_id: 'C', event_ids: [], result: { seen: [] } } });
      default:
        return reply(404, { error: { code: 'NOT_FOUND', message: path, details: {} } });
    }
  });
}

let mm: Mounted | null = null;
afterEach(() => {
  mm?.unmount();
  mm = null;
});

async function shell(device: Device, hash: string, requests: () => unknown[]): Promise<{ m: Mounted; sockets: FakeSocket[]; timers: FakeTimers }> {
  const sockets: FakeSocket[] = [];
  window.location.hash = '';
  const timers = fakeTimers();
  mm = mount();
  mm.render(
    <StaffApp
      device={device}
      meta={META}
      fetch={hub(requests)}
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
  window.location.hash = hash;
  await flush(8);
  return { m, sockets, timers };
}

const card = (table: string, item: string) => ({ kind_label_key: 'alert.comp.card', table_code: table, point_code: null, requester_name: 'Bilal', device_name: null, details: { item, quantity: 1, amount: 45_000, reason: 'late' } });
const older = requestRow({ alert_id: 'R1', kind: 'comp', family: 'action', raised_at: NOW - 3 * MIN, card: card('T2', 'Halwa Puri') });
const newer = requestRow({ alert_id: 'R2', kind: 'comp', family: 'action', raised_at: NOW - 1 * MIN, card: card('T3', 'Lassi') });
const frameOf = (r: typeof older) => ({ type: 'alert', alert: { ...r, state: 'open', close_reason: null, decision: null, by_name: null, silent: false } });

const stackCards = (m: Mounted) => [...m.container.querySelectorAll('.abns [data-request-stack]')];
const allCards = (m: Mounted) => [...m.container.querySelectorAll('.abns .abn')];

describe('[01d v1.3.38 QA25-3] the open requests keep ONE stack card — newest on top, "+n waiting", the next after an answer', () => {
  const PHONE: Device = { token: 'DEV-TOK', id: 'D-P1', type: 'phone' };
  const COUNTER: Device = { token: 'DEV-TOK', id: 'D-K2', type: 'tablet' };
  for (const [name, device, hash] of [
    ['the manager\'s phone (Tables)', PHONE, '#/tables'],
    ['the manager\'s phone (Manager tools · To verify)', PHONE, '#/verify'],
    ['a counter tablet (Takeaway)', COUNTER, '#/takeaway'],
  ] as const) {
    it(`${name}: two requests → one card (the newer), "+1 waiting"; after 7 s still there; answered → the older one`, async () => {
      if (device === PHONE) vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
      let open = [older, newer];
      const { m, sockets, timers } = await shell(device, hash, () => open);
      for (const s of sockets) s.frame(frameOf(older));
      await flush(4);
      for (const s of sockets) s.frame(frameOf(newer));
      await flush(8);
      expect(stackCards(m).length).toBe(1);
      expect(allCards(m).length).toBe(1); // the older one never shows as its own card, nor is it replaced
      expect(stackCards(m)[0]!.getAttribute('data-alert')).toBe('R2');
      expect(stackCards(m)[0]!.textContent).toContain('Lassi');
      expect(stackCards(m)[0]!.querySelector('[data-stack-waiting]')?.textContent).toBe('+1 waiting');
      // the action card would hide after 6 s; the stack is the open requests, not the banner list
      timers.advance(7_000);
      await flush(8);
      expect(stackCards(m).map((c) => c.getAttribute('data-alert'))).toEqual(['R2']);
      // the top is answered → the older one shows, no count
      open = [older];
      for (const s of sockets) s.frame({ type: 'alert_closed', alert_id: 'R2', reason: 'answered', decision: 'approve', by_name: 'Imran' });
      await flush(8);
      expect(stackCards(m).map((c) => c.getAttribute('data-alert'))).toEqual(['R1']);
      expect(stackCards(m)[0]!.textContent).toContain('Halwa Puri');
      expect(stackCards(m)[0]!.querySelector('[data-stack-waiting]')).toBeNull();
      open = [];
      for (const s of sockets) s.frame({ type: 'alert_closed', alert_id: 'R1', reason: 'answered', decision: 'reject', by_name: 'Imran' });
      await flush(8);
      expect(stackCards(m)).toEqual([]);
    });
  }

  it('02b QK-8 kept: a request already waiting at the sign-in folds into the summary (no card); one raised after gets the stack', async () => {
    const { m, sockets } = await shell(COUNTER, '#/takeaway', () => [older, newer]);
    // the catch-up row is lock-only (01d §6 batch 3); the hub's requests-to-answer says Imran answers it
    const caught: Record<string, unknown> = { ...older };
    for (const k of ['card', 'answers', 'needs_pin', 'can_answer']) delete caught[k];
    for (const s of sockets) s.frame({ type: 'alerts_open', alerts: [caught], binding_route_until: null });
    await flush(8);
    expect(stackCards(m)).toEqual([]);
    for (const s of sockets) s.frame(frameOf(newer));
    await flush(8);
    expect(stackCards(m).map((c) => c.getAttribute('data-alert'))).toEqual(['R2']);
    expect(stackCards(m)[0]!.querySelector('[data-stack-waiting]')).toBeNull();
  });

  it('the phone\'s request list (#/requests) shows no card: it lists them itself', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    const { m, sockets } = await shell(PHONE, '#/requests', () => [older, newer]);
    for (const s of sockets) s.frame(frameOf(older));
    for (const s of sockets) s.frame(frameOf(newer));
    await flush(8);
    expect(stackCards(m)).toEqual([]);
  });
});

describe('[01d v1.3.38 QA25-3] requestStack — the one rule for what the stack holds', () => {
  const r = (alert_id: string, raised_at: number, state: 'open' | 'closed' = 'open'): AlertRow => ({ ...(requestRow({ alert_id, raised_at }) as unknown as AlertRow), state, close_reason: null, decision: null, by_name: null });
  it('open rows the person can act on, newest first; closed or not-answerable rows never', () => {
    const rows = [r('A', 1), r('B', 3), r('C', 2, 'closed'), r('D', 4)];
    expect(requestStack(rows, (x) => x.alert_id !== 'D').map((x) => x.alert_id)).toEqual(['B', 'A']);
  });
  it('only manager requests: a notice that carries answers (Running late) keeps its own banner', () => {
    const rows = [r('A', 1), { ...r('L', 5), kind: 'slip_warning', family: 'action' as const }];
    expect(requestStack(rows, () => true).map((x) => x.alert_id)).toEqual(['A']);
  });
  it('the card shows what the stack holds: its top and the count of the rest (shown = done)', () => {
    const rows = [r('A', 1), r('B', 3), r('E', 2)];
    const stack = requestStack(rows, () => true);
    const m = mount();
    m.render(<Banners banners={[]} requests={stack} nowMs={NOW} lockOnly={false} single onOpen={() => {}} onOpenInbox={() => {}} />);
    const c = m.container.querySelector('[data-request-stack]')!;
    expect(c.getAttribute('data-alert')).toBe(stack[0]!.alert_id);
    expect(c.querySelector('[data-stack-waiting]')?.textContent).toBe(`+${stack.length - 1} waiting`);
    m.unmount();
  });
});

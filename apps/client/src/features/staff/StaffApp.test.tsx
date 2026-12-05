import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOW, VOID_CARD, requestRow } from '../../../test/alert-rows';
import { flush, mount, reply, type Mounted } from '../../../test/dom';
import type { SocketLike } from '../alerts/socket';
import { fakeTimers, recordingSink } from '../alerts/test-fakes';
import type { Device, PageMeta } from './api';
import { readPageMeta } from './api';
import { StaffApp } from './StaffApp';
import { subscribeFrames } from '../kds/slots';
import type { WsServerMessage } from '@pos/events';

// 02b-TK C2-1: the kiosk lands on #/takeaway, now the takeaway order screen; these tests are about the shell, so
// it is a probe
vi.mock('./orders/takeaway/TakeawayHome', () => ({ TakeawayHome: () => <div data-probe="takeaway-home" /> }));

// 01d task 41, §8.1: the /staff/ shell. Sign-in (roster tiles → PIN, POST /auth/pin) opens the staff socket;
// the nav shows Requests to approvers and Test alert only with manage-devices; AnswerRequest goes with the
// envelope ids from the page and the session from the sign-in (task 40's context()); a signed-out kiosk shows
// lock text only, never details.

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number; reason: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(): void {
    this.readyState = 3;
  }
  frame(obj: unknown): void {
    this.readyState = 1;
    this.onmessage?.({ data: JSON.stringify(obj) });
  }
}

const META: PageMeta = { tenantId: 'TEN-1', branchId: 'BR-1', branchName: 'Gulberg', hubNowMs: NOW, utcOffsetMs: 0 };

let m: Mounted;
let sockets: FakeSocket[];
beforeEach(() => {
  sockets = [];
  window.location.hash = '';
  window.localStorage.clear();
  window.sessionStorage.clear(); // 05 v1.0.50 R3-35: a phone keeps its sign-in per tab — each test is a fresh tab
});
afterEach(() => m?.unmount());

const UP = { type: 'catch_up', as_of_seq: 0, state: {} }; // a valid first frame on a staff socket: the socket is up
const EMPTY_INBOX = () => reply(200, { data: { alerts: [] }, meta: { next_cursor: null } });

function hub(
  o: {
    permissions?: Record<string, { grant: string }>;
    requests?: unknown[];
    answer?: Response;
    /** replies for alerts-inbox, in order (then empty) */
    inbox?: Array<() => Response | Promise<Response>>;
    /** the hub clock branch-config reports (S47 re-sync) */
    hubNow?: number;
    /** 03b W0.6: more routes, `METHOD /path` → reply (checked first) */
    extra?: Record<string, () => Response | Promise<Response>>;
  } = {},
) {
  const inbox = [...(o.inbox ?? [])];
  const calls: Array<{ method: string; path: string; headers: Record<string, string>; body: unknown }> = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0]!;
    const method = init?.method ?? 'GET';
    calls.push({ method, path, headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body === undefined ? undefined : JSON.parse(init.body as string) });
    const extra = o.extra?.[`${method} ${path}`];
    if (extra !== undefined) return extra();
    switch (`${method} ${path}`) {
      case 'GET /queries/staff-roster':
        return reply(200, { data: { staff: [{ staff_id: 'S-IMRAN', display_name: 'Imran', locked_until: null }], active_session: null } });
      case 'POST /auth/pin':
        return reply(200, { data: { session_token: 'SESS-1', session_id: 'X1', staff_id: 'S-IMRAN', display_name: 'Imran', role_ids: [], idle_ttl_ms: 600_000 } });
      case 'GET /queries/session':
        return reply(200, { data: { permissions: o.permissions ?? { 'take-order': { grant: 'allowed', scope: 'branch' } } } }); // 02b v1.0.27 Q11: by default the order screens (take-order)
      case 'GET /queries/alerts-inbox':
        return (inbox.shift() ?? EMPTY_INBOX)();
      case 'GET /queries/branch-config':
        return reply(200, { data: { config_version: 1, snapshot_hash: 'h', snapshot: {}, hub_time: { now_ms: o.hubNow ?? NOW, utc_offset_ms: 0 } } });
      case 'GET /queries/requests-to-answer':
        return reply(200, { data: { requests: o.requests ?? [] } });
      case 'POST /commands/answer-request':
        return o.answer ?? reply(200, { data: { result: { alert_id: 'R1', decision: 'approve', answered_at: NOW } } });
      case 'POST /commands/mark-alerts-seen':
        return reply(200, { data: { result: { seen: [] } } });
      case 'POST /auth/logout':
        return reply(200, { data: { already_ended: false } });
      default:
        throw new Error(`no route ${method} ${path}`);
    }
  });
  return { fetch, calls };
}

function render(device: Device, fetch: (u: string, i?: RequestInit) => Promise<Response>) {
  const timers = fakeTimers();
  lastTimers = timers;
  m = mount();
  m.render(
    <StaffApp
      device={device}
      meta={META}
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
}

async function signIn(): Promise<void> {
  await flush();
  m.click(m.button('Imran'));
  const keys = m.container.querySelector('.pin__keys')!;
  for (const d of '1234') m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === d));
  m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === 'Sign in'));
  await flush(8);
}

let lastTimers: ReturnType<typeof fakeTimers>;
const TABLET: Device = { token: 'DEV-TOK', id: 'D-T3', type: 'tablet' };
const KIOSK: Device = { token: 'DEV-TOK', id: 'D-K1', type: 'cashier_kiosk' };

describe('[01d task 41] staff entry', () => {
  it('reads the envelope ids and the hub clock from the page meta', () => {
    const doc = document.implementation.createHTMLDocument('x');
    doc.head.innerHTML =
      '<meta name="pos-tenant-id" content="T1"><meta name="pos-branch-id" content="B1"><meta name="pos-branch-name" content="Gulberg"><meta name="pos-hub-now-ms" content="5"><meta name="pos-hub-utc-offset-ms" content="18000000">';
    expect(readPageMeta(doc)).toEqual({ tenantId: 'T1', branchId: 'B1', branchName: 'Gulberg', hubNowMs: 5, utcOffsetMs: 18_000_000 });
    expect(readPageMeta(document.implementation.createHTMLDocument('y'))).toBeNull();
  });

  it('signs in with the roster and the PIN; the staff socket opens; Test alert only with manage-devices', async () => {
    const h = hub();
    render(TABLET, h.fetch);
    // the tablet page opens no socket while signed out (§3.7)
    expect(sockets.length).toBe(0);
    expect(m.text()).toContain('Who is signing in?');
    await signIn();
    expect(h.calls.find((c) => c.path === '/auth/pin')!.body).toEqual({ staff_id: 'S-IMRAN', pin: '1234', takeover: false });
    expect(sockets.length).toBe(1);
    expect(m.text()).toContain('Inbox');
    expect(m.text()).not.toContain('Requests');
    // 05a C-1: Test alert is an item of the manager screen, only with manage-devices
    act(() => {
      window.location.hash = '#/manager';
    });
    await flush();
    expect(m.text()).not.toContain('Test alert');
    m.unmount();

    // approve-void alone no longer shows Requests (AD-T41-10 review fix): only the hub's list does
    render(TABLET, hub({ permissions: { 'approve-void': { grant: 'allowed' } } }).fetch);
    await signIn();
    expect(m.text()).not.toContain('Requests');
    m.unmount();

    render(TABLET, hub({ permissions: { 'manage-devices': { grant: 'allowed' } }, requests: [requestRow({ alert_id: 'R1' })] }).fetch);
    await signIn();
    expect(m.text()).toContain('Requests');
    act(() => {
      window.location.hash = '#/manager';
    });
    await flush();
    expect(m.text()).toContain('Test alert');
  });

  it('AnswerRequest carries the page ids and the signed-in session (context filled from the sign-in)', async () => {
    const h = hub({ permissions: { 'approve-void': { grant: 'allowed' } }, requests: [requestRow({ alert_id: 'R1' })] });
    render(TABLET, h.fetch);
    await signIn();
    sockets[0]!.frame(UP);
    await flush();
    m.click(m.button('Requests'));
    await flush();
    m.click(m.container.querySelector('[data-alert="R1"]'));
    m.click(m.button('Approve'));
    const keys = m.container.querySelector('.pin__keys')!;
    for (const d of '1234') m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === d));
    m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === 'Approve'));
    await flush(8);
    const post = h.calls.find((c) => c.path === '/commands/answer-request')!;
    expect(post.headers['X-Session-Token']).toBe('SESS-1');
    expect(post.headers['Authorization']).toBe('Bearer DEV-TOK');
    expect(post.body).toMatchObject({ tenant_id: 'TEN-1', branch_id: 'BR-1', device_id: 'D-T3', actor_id: 'S-IMRAN', command_type: 'AnswerRequest' });
    // tapping the card marked it seen (batched MarkAlertsSeen)
    await new Promise((r) => setTimeout(r, 300));
    await flush();
    expect(h.calls.find((c) => c.path === '/commands/mark-alerts-seen')!.body).toMatchObject({ payload: { alert_ids: ['R1'] } });
  });

  // ⚠️ 01d v1.3.9 §8.1 (owner 2026-11-28 QA-R2, UX), test 127: the signed-out sign-in screen shows NO alerts (was: F01's
  // lock panel with up to 3 lock lines, urgent first)
  it('[01d #127] a signed-out kiosk shows no alert on the sign-in screen: no lock panel, no lock text, no details', async () => {
    render(KIOSK, hub().fetch);
    await flush();
    expect(sockets.length).toBe(1);
    sockets[0]!.frame({
      type: 'alert',
      alert: { alert_id: 'A1', kind: 'void_approval', family: 'urgent', step: 0, escalation: false, set: 'recipient', for_staff_id: null, lock: { kind_label_key: 'alert.void_approval.lock', table_code: '12', requester_name: 'Hamza' }, card: VOID_CARD, raised_at: NOW - 120_000 },
    });
    const lock = (table: string, key: string, requester: string | null) => ({ kind_label_key: key, table_code: table, requester_name: requester });
    sockets[0]!.frame({
      type: 'alerts_open',
      binding_route_until: null,
      alerts: [
        { alert_id: 'U1', kind: 'void_approval', family: 'urgent', step: 0, raised_at: NOW - 60_000, lock: lock('4', 'alert.void_approval.lock', 'Ali') },
        { alert_id: 'R1', kind: 'ready_to_serve', family: 'action', step: 0, raised_at: NOW, lock: lock('#14', 'alert.ready_to_serve.lock', null) },
      ],
    });
    await flush();
    expect(m.container.querySelector('.lockp')).toBeNull();
    expect(m.text()).not.toMatch(/Void|Hamza|Ali|Bag ready|Sign in to see details|2,200|Karahi/);
  });

  it('sign out ends the session and returns to the tiles', async () => {
    const h = hub();
    render(TABLET, h.fetch);
    await signIn();
    m.click(m.container.querySelector('header.top button.me')); // 02b-TK TK-SH02: the chip opens the menu
    m.click(m.button('Sign out', m.container.querySelector('[role="menu"]')!));
    await flush();
    expect(h.calls.some((c) => c.path === '/auth/logout' && c.headers['X-Session-Token'] === 'SESS-1')).toBe(true);
    expect(m.text()).toContain('Who is signing in?');
  });
});

// 01d task 42, §3.7 / §8.1 (B05), BF-5: the tablet alerts header in the brand block. Tablets only, signed in or not.
describe('[01d #57 client] tablet alerts header in the shell', () => {
  const bind = () => m.container.querySelector('header.top .brand .bind')?.textContent ?? null;

  it('[01d #57 client] shows "Alerts: none" on a signed-out tablet, and nothing on a kiosk', async () => {
    render(TABLET, hub().fetch);
    await flush();
    expect(bind()).toBe('Alerts: none');
    m.unmount();
    render(KIOSK, hub().fetch);
    await flush();
    expect(m.container.querySelector('.bind')).toBeNull();
  });

  it('[01d #57 client] a sign-in refreshes it: the signed-in person, 2 h after now', async () => {
    render(TABLET, hub().fetch);
    await signIn();
    expect(bind()).toBe('Alerts: Imran — pauses at 4:04 PM');
  });

  it('[01d BF-5] binding_route frames on the staff socket replace the deadline; null clears it', async () => {
    render(TABLET, hub().fetch);
    await signIn();
    sockets[0]!.frame({ type: 'binding_route', until: NOW + 30 * 60_000 });
    await flush();
    expect(bind()).toBe('Alerts: Imran — pauses at 2:34 PM');
    sockets[0]!.frame({ type: 'binding_route', until: NOW + 90 * 60_000 });
    await flush();
    expect(bind()).toBe('Alerts: Imran — pauses at 3:34 PM');
    sockets[0]!.frame({ type: 'binding_route', until: null });
    await flush();
    expect(bind()).toBe('Alerts: none');
  });

  it('[01d #57 client] signing out ends the binding (logout), so the header reads none', async () => {
    render(TABLET, hub().fetch);
    await signIn();
    m.click(m.container.querySelector('header.top button.me')); // 02b-TK TK-SH02: the chip opens the menu
    m.click(m.button('Sign out', m.container.querySelector('[role="menu"]')!));
    await flush();
    expect(bind()).toBe('Alerts: none');
  });
});

// review fix round 1 (tasks 41–42)
describe('[01d task 41 fixes] live sheet, inbox retry, sessions, clock', () => {
  async function openR1(o: Parameters<typeof hub>[0] = {}) {
    const h = hub({ requests: [requestRow({ alert_id: 'R1' })], ...o });
    render(TABLET, h.fetch);
    await signIn();
    sockets[0]!.frame(UP);
    await flush();
    m.click(m.button('Requests'));
    await flush();
    m.click(m.container.querySelector('[data-alert="R1"]'));
    return h;
  }

  it('[01d §8.1] an alert_closed while the sheet is open shows who answered and turns the buttons off', async () => {
    await openR1();
    const dlg = () => m.container.querySelector('.dlg')!;
    expect((m.button('Approve', dlg()) as HTMLButtonElement).disabled).toBe(false);
    sockets[0]!.frame({ type: 'alert_closed', alert_id: 'R1', reason: 'answered', decision: 'approve', by_name: 'Sana' });
    await flush(6);
    expect(dlg().textContent).toContain('Approved by Sana');
    expect((m.button('Approve', dlg()) as HTMLButtonElement).disabled).toBe(true);
    expect((m.button('Reject', dlg()) as HTMLButtonElement).disabled).toBe(true);
  });

  it('[01d §3.12; AD-163] a lock view that replaces the held card drops the details from the open sheet', async () => {
    await openR1();
    expect(m.container.querySelector('.dlg')!.textContent).toContain('Chicken Karahi');
    sockets[0]!.frame({
      type: 'alert',
      alert: { alert_id: 'R1', kind: 'void_approval', family: 'urgent', step: 1, escalation: false, set: 'informed', for_staff_id: null, lock: { kind_label_key: 'alert.void_approval.lock', table_code: '12', requester_name: 'Hamza' }, raised_at: NOW - 120_000 },
    });
    await flush(6);
    expect(m.container.querySelector('.dlg')!.textContent).not.toMatch(/Karahi|2,200|changed/);
  });

  it('[01d §8.1] a failed inbox read stops the skeleton, and the inbox is read again when the socket is up and after a reconnect', async () => {
    const h = hub({ inbox: [() => reply(503, { error: { code: 'SERVICE_UNAVAILABLE', details: {} } })] });
    render(TABLET, h.fetch);
    await signIn();
    // the app lands on the map (02a §8): look at the inbox to see its skeleton stop
    act(() => {
      window.location.hash = '#/inbox';
    });
    await flush();
    expect(m.container.querySelectorAll('.sk').length).toBe(0);
    const reads = () => h.calls.filter((c) => c.path === '/queries/alerts-inbox').length;
    expect(reads()).toBe(1);
    sockets[0]!.frame(UP);
    await flush(6);
    expect(reads()).toBe(2);
    // the socket drops, then reconnects (backoff on the injected timers)
    act(() => sockets[0]!.onclose?.({ code: 1006, reason: '' }));
    await flush();
    act(() => lastTimers.advance(600));
    await flush();
    sockets[sockets.length - 1]!.frame(UP);
    await flush(6);
    expect(reads()).toBe(3);
  });

  it('[01d task 41] an inbox reply from an earlier session is dropped', async () => {
    let release: (r: Response) => void = () => {};
    const stale = new Promise<Response>((resolve) => (release = resolve));
    const old = { alert_id: 'OLD', kind: 'test_alert', family: 'info', step: 0, escalation: false, set: 'recipient', for_staff_id: null, lock: { kind_label_key: 'alert.test_alert.lock', requester_name: 'Arif' }, raised_at: NOW, seen_by_me: false, moved_to_name: null, for_staff_name: null, state: 'open', close_reason: null };
    render(TABLET, hub({ inbox: [() => stale] }).fetch);
    await signIn();
    m.click(m.container.querySelector('header.top button.me')); // 02b-TK TK-SH02: the chip opens the menu
    m.click(m.button('Sign out', m.container.querySelector('[role="menu"]')!));
    await flush();
    await signIn();
    release(reply(200, { data: { alerts: [old] }, meta: { next_cursor: null } }));
    await flush(6);
    expect(m.container.querySelector('[data-alert="OLD"]')).toBeNull();
  });

  it('[01d S47] the hub clock is re-synced from branch-config hub_time after sign-in', async () => {
    render(TABLET, hub({ hubNow: NOW + 60 * 60_000 }).fetch);
    expect(m.container.querySelector('.clock')!.textContent).toBe('2:04 PM');
    await signIn();
    expect(m.container.querySelector('.clock')!.textContent).toBe('3:04 PM');
  });

  it('[05 v1.0.62 QA9-5 (R9-5)] one clock: a reconnect (a hub restart) re-reads the hub clock — the header follows the hub, never the base it had at sign-in', async () => {
    let hubNow = NOW;
    const h = hub({ extra: { 'GET /queries/branch-config': () => reply(200, { data: { config_version: 1, snapshot_hash: 'h', snapshot: {}, hub_time: { now_ms: hubNow, utc_offset_ms: 0 } } }) } });
    render(TABLET, h.fetch);
    await signIn();
    sockets[0]!.frame(UP);
    await flush(6);
    expect(m.container.querySelector('.clock')!.textContent).toBe('2:04 PM');
    // the hub restarts with its clock on (the laptop slept: the old hub lagged): the socket drops and comes back
    hubNow = NOW + 2 * 60 * 60_000 + 41 * 60_000;
    act(() => sockets[0]!.onclose?.({ code: 1006, reason: '' }));
    await flush();
    act(() => lastTimers.advance(600));
    await flush();
    sockets[sockets.length - 1]!.frame(UP);
    await flush(8);
    expect(m.container.querySelector('.clock')!.textContent).toBe('4:45 PM');
  });

  it('[01d #57 client; AD-T42-2] local activity (an accepted command) moves the header deadline to hub-now + 2 h', async () => {
    await openR1();
    const bind = () => m.container.querySelector('header.top .brand .bind')?.textContent ?? null;
    sockets[0]!.frame({ type: 'binding_route', until: NOW + 30 * 60_000 });
    await flush();
    expect(bind()).toBe('Alerts: Imran — pauses at 2:34 PM');
    // tapping the card sent MarkAlertsSeen (batched, 250 ms); the hub counts the command as activity
    await new Promise((r) => setTimeout(r, 300));
    await flush(6);
    expect(bind()).toBe('Alerts: Imran — pauses at 4:04 PM');
  });

  it('[01d task 41] the toast shows its tone: info for "Already rejected by …"', async () => {
    await openR1({ answer: reply(409, { error: { code: 'REQUEST_NOT_PENDING', details: { close_reason: 'answered', decision: 'reject', answered_by_name: 'Sana' } } }) });
    m.click(m.button('Approve', m.container.querySelector('.dlg')!));
    const keys = m.container.querySelector('.pin__keys')!;
    for (const d of '1234') m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === d));
    m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === 'Approve'));
    await flush(8);
    const toast = m.container.querySelector('.toast')!;
    expect(toast.className).toContain('toast--info');
    expect(toast.textContent).toContain('Already rejected by Sana.');
  });
});


// 02a §8 Top bar (20b; frame 02a-C10)
describe('[02a §8 Top bar] staff shell', () => {
  function phoneMedia() {
    const real = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width: 760px'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    return () => {
      window.matchMedia = real;
    };
  }

  it('[02a §8 Top bar] after sign-in the app lands on #/tables (kiosk: #/takeaway, the first screen); Requests (n) only from the hub list, Inbox, person chip', async () => {
    render(TABLET, hub({ requests: [requestRow({ alert_id: 'R1' })] }).fetch);
    await signIn();
    expect(window.location.hash).toBe('#/tables');
    const top = m.container.querySelector('header.top')!;
    expect(m.button('Requests', top).querySelector('.badge')?.textContent).toBe('1');
    expect(m.button('Inbox', top)).toBeTruthy();
    // 02b-TK TK-SH02: the person chip opens the menu (never a one-tap sign out)
    expect(top.querySelector('button.me[aria-haspopup="menu"]')?.textContent).toContain('Imran');
    // no floors until the map store is wired: no floor control
    expect(top.querySelector('.seg')).toBeNull();
    m.unmount();

    render(KIOSK, hub().fetch);
    await signIn();
    expect(window.location.hash).toBe('#/takeaway');
    expect(m.container.querySelector('header.top .bind')).toBeNull();
    expect(m.text()).not.toContain('Requests');
  });

  it('[05a C-1] phone: top bar + tabs Dine in · Takeaway · Parking · Manager tools · Me; Me holds sign out', async () => {
    const restore = phoneMedia();
    try {
      const h = hub();
      render({ ...TABLET, type: 'phone' }, h.fetch);
      await flush();
      // the phone signs in its owner only: the roster has one person, the pad opens at once
      const keys = m.container.querySelector('.pin__keys')!;
      for (const d of '1234') m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === d));
      m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === 'Sign in'));
      await flush(8);
      expect(m.container.querySelector('header.ph-top h1')?.textContent).toBe('Dine in');
      expect([...m.container.querySelectorAll('nav.tabbar a.tab')].map((a) => a.textContent)).toEqual(['Dine in', 'Takeaway', 'Parking', 'Me']);
      expect(m.container.querySelector('nav.tabbar a[aria-current="page"]')?.textContent).toBe('Dine in');
      act(() => {
        window.location.hash = '#/me';
      });
      await flush();
      expect(m.container.querySelector('header.ph-top h1')?.textContent).toBe('Me');
      m.click(m.button('Sign out'));
      await flush();
      expect(h.calls.some((c) => c.path === '/auth/logout')).toBe(true);
      expect(m.container.querySelector('nav.tabbar')).toBeNull();
    } finally {
      restore();
    }
  });

  async function phoneSignIn(h: ReturnType<typeof hub>) {
    render({ ...TABLET, type: 'phone' }, h.fetch);
    await flush();
    const keys = m.container.querySelector('.pin__keys')!;
    for (const d of '1234') m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === d));
    m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === 'Sign in'));
    await flush(8);
  }

  it('[02a §8 Top bar; Q-73; 05a C-1] phone approver: Requests (with the count) sits in the top bar and opens the Requests page', async () => {
    const restore = phoneMedia();
    try {
      await phoneSignIn(hub({ requests: [requestRow({ alert_id: 'R1' })] }));
      const top = m.container.querySelector('header.ph-top')!;
      expect(m.button('Requests', top).querySelector('.badge')?.textContent).toBe('1');
      m.click(m.button('Requests', top));
      await flush();
      expect(m.container.querySelector('header.ph-top h1')?.textContent).toBe('Requests');
    } finally {
      restore();
    }
  });

  it('[02a §8 Top bar; Q-73] phone non-approver (the hub lists no requests): no Requests button, #/requests falls back to the inbox', async () => {
    const restore = phoneMedia();
    try {
      await phoneSignIn(hub());
      expect(m.container.querySelector('header.ph-top')?.textContent).not.toContain('Requests');
      act(() => {
        window.location.hash = '#/requests';
      });
      await flush();
      expect(m.container.querySelector('header.ph-top h1')?.textContent).toBe('Inbox');
    } finally {
      restore();
    }
  });
});

// 02a §8 Top bar / Table map wiring (IR-3, IR-5)
describe('[02a §8 Top bar] map wiring', () => {
  const tile = (table_id: string, name: string) => ({
    table_id, name, seats: 4, archived: false, state: 'FREE', seating_id: null, party_size: null, primary_table_id: null,
    joined_table_names: [], holder: null, assignee: null, lock: null, opened_at: null, bill_requested_at: null, live_order_count: 0,
  });
  const MAP = {
    as_of_seq: 1,
    floors: [
      { floor_id: 'FL1', name: 'Ground floor', archived: false, zones: [{ zone_id: 'Z1', name: 'A', tables: [tile('T1', 'T1'), tile('T2', 'T2')] }] },
      { floor_id: 'FL2', name: 'Rooftop', archived: false, zones: [{ zone_id: 'Z2', name: 'B', tables: [tile('T3', 'T3')] }] },
      { floor_id: 'FLX', name: 'Old', archived: true, zones: [] },
    ],
  };

  it('[02a §8 Top bar] the floor control lists the map store floors with counts and writes #/tables?floor=', async () => {
    render(TABLET, hub().fetch);
    await signIn();
    sockets[0]!.frame({ type: 'catch_up', as_of_seq: 1, state: { tables: MAP } });
    await flush(6);
    // ⚠️ 02a-DINE DN-G17 (lane U1a): the floor control is the Dine in floor's own bar (All floors + the floors), not the top bar's
    expect(m.container.querySelector('header.top .seg')).toBeNull();
    const seg = m.container.querySelector('main.dn-floor .dn-floors')!;
    expect([...seg.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['All floors 3', 'Ground floor 2', 'Rooftop 1']);
    m.click(m.button('Rooftop', seg));
    await flush();
    expect(window.location.hash).toBe('#/tables?floor=FL2');
    expect(m.container.querySelector('.dn-floors button[aria-pressed="true"]')?.textContent).toContain('Rooftop');
    // not on the inbox
    act(() => {
      window.location.hash = '#/inbox';
    });
    await flush();
    expect(m.container.querySelector('.dn-floors')).toBeNull();
  });

  it('[02a §8 Table map] the alert store rows reach the map (a call_waiter row shows in Needs you)', async () => {
    render(TABLET, hub({ permissions: {} }).fetch); // a waiter's map (no take-order)
    await signIn();
    sockets[0]!.frame({ type: 'catch_up', as_of_seq: 1, state: { tables: MAP } });
    sockets[0]!.frame({
      type: 'alert',
      alert: { alert_id: 'C1', kind: 'call_waiter', family: 'info', step: 0, escalation: false, set: 'recipient', for_staff_id: null, lock: { kind_label_key: 'alert.call_waiter.lock', table_code: 'T2', requester_name: 'Ali' }, raised_at: NOW - 120_000 },
    });
    await flush(6);
    expect(m.container.querySelector('.dn-side')?.textContent).toContain('T2');
  });
});

// 03b W0.6 (Q-58, Q-66; IR-17, IR-17b): the Pass in the staff shell — route + nav item on a device whose catch-up has a
// point_view, the page's one Pass live fed by the socket, and the printer card's Dismiss sender once per session.
describe('[03b W0.6] Pass in the staff shell', () => {
  const POINT_VIEW = { point_id: 'PT-1', stations: [], orders: [], takeovers: [] };
  const LINE = {
    order_item_id: 'L1',
    order_id: 'O1',
    station_id: 'ST-1',
    point_id: 'PT-1',
    identifier: { kind: 'table', label: 'T4' },
    order_type: 'dine_in',
    item_name: 'Naan',
    units: 2,
    line_kind: 'item',
    for_parent: null,
    deal_name: null,
    options: [],
    kitchen_note: null,
    order_note: null,
    return_of: null,
    cook_ms: 60_000,
    prep_ms: 0,
    from_stock: false,
    placed_by_name: null,
  };

  it('[03b W0.6] with point_view in catch-up the staff shell shows Pass · Inbox · Requests and opens #/pass after sign-in; without it no Pass item', async () => {
    // 05a §3.6 (BUG-18): the Pass is the screen of a `run-pass` holder
    render(TABLET, hub({ requests: [requestRow({ alert_id: 'R1' })], permissions: { 'run-pass': { grant: 'allowed' } } }).fetch);
    await signIn();
    expect(window.location.hash).toBe('#/tables');
    sockets[0]!.frame({ type: 'catch_up', as_of_seq: 3, state: { point_view: POINT_VIEW } });
    await flush(4);
    expect(window.location.hash).toBe('#/pass');
    const top = m.container.querySelector('header.top')!;
    const labels = [...top.querySelectorAll('.end button .sr')].map((s) => s.textContent);
    expect(labels).toEqual(['Requests', 'Inbox']);
    // Pass is the first tab of a point tablet (05a C-1 fallback), then the rest in the hardware's order
    expect([...top.querySelectorAll('nav.tabs-top a')].map((a) => a.textContent)[0]).toBe('Pass');
    m.click(m.button('Inbox', top));
    await flush();
    expect(window.location.hash).toBe('#/inbox');
    act(() => {
      window.location.hash = '#/pass';
    });
    await flush();
    expect(window.location.hash).toBe('#/pass');
    m.unmount();

    window.location.hash = '';
    render(TABLET, hub().fetch);
    await signIn();
    sockets[0]!.frame(UP);
    await flush(4);
    expect(window.location.hash).toBe('#/tables');
    expect([...m.container.querySelectorAll('header.top nav.tabs-top a')].map((a) => a.textContent)).not.toContain('Pass');
  });

  it('[03b W0.6 AD-K12; W-3] the landing happens on arrival only: a point_view after the person left #/tables never moves them, not even back on #/tables', async () => {
    render(TABLET, hub().fetch);
    await signIn();
    expect(window.location.hash).toBe('#/tables');
    act(() => {
      window.location.hash = '#/inbox'; // the person opens another screen before the catch-up arrives
    });
    await flush(4);
    sockets[0]!.frame({ type: 'catch_up', as_of_seq: 3, state: { point_view: POINT_VIEW } });
    await flush(4);
    expect(window.location.hash).toBe('#/inbox');
    m.unmount();

    // the late catch-up finds them on the tables again after a visit elsewhere: still no move
    window.location.hash = '';
    render(TABLET, hub().fetch);
    await signIn();
    act(() => {
      window.location.hash = '#/inbox';
    });
    await flush(4);
    act(() => {
      window.location.hash = '#/tables';
    });
    await flush(4);
    sockets[sockets.length - 1]!.frame({ type: 'catch_up', as_of_seq: 3, state: { point_view: POINT_VIEW } });
    await flush(4);
    expect(window.location.hash).toBe('#/tables');
  });

  it('[03b W0.6 AD-K12; W-3] a first catch-up without a point_view ends the landing: a point_view in a later catch-up does not move the person', async () => {
    render(TABLET, hub().fetch);
    await signIn();
    sockets[0]!.frame(UP);
    await flush(4);
    expect(window.location.hash).toBe('#/tables');
    sockets[0]!.frame({ type: 'catch_up', as_of_seq: 5, state: { point_view: POINT_VIEW } });
    await flush(4);
    expect(window.location.hash).toBe('#/tables');
  });

  it('[03b IR-17b] the Pass live exists before the first catch_up; point_lines, station_takeover, station_notice, station_plan and printed_lines reach the Pass', async () => {
    const seen: WsServerMessage[] = [];
    const off = subscribeFrames((f) => seen.push(f));
    try {
      render(TABLET, hub().fetch);
      await signIn();
      const frames = [
        { type: 'catch_up', as_of_seq: 1, state: { point_view: POINT_VIEW } },
        { type: 'point_lines', point_id: 'PT-1', lines: [{ ...LINE, group_id: 'G1', serve_mode: 'sync' }] },
        { type: 'station_takeover', station_id: 'ST-1', active: false },
        { type: 'station_notice', station_id: 'ST-1', kind: 'output', has_printer: true },
        { type: 'station_plan', station_id: 'ST-1', as_of_seq: 1, lines: [] },
        { type: 'printed_lines', station_id: 'ST-1', order_item_ids: ['L1'] },
      ];
      for (const f of frames) sockets[0]!.frame(f);
      await flush(4);
      // the first frame the page ever got (the catch-up) reached the Pass: its live was there before the socket opened
      expect(seen.map((f) => f.type)).toEqual(['catch_up', 'point_lines', 'station_takeover', 'station_notice', 'station_plan', 'printed_lines']);
    } finally {
      off();
    }
  });

  it('[03c §6.12 Q-66] the printer card Dismiss sender is made once per signed-in session: a lost reply keeps its command_id for the next tap', async () => {
    const sends: Array<{ command_id: string }> = [];
    let lose = true;
    const dismiss = async () => {
      if (lose) {
        lose = false;
        throw new TypeError('network');
      }
      return reply(200, { data: { command_id: 'x', event_ids: [], result: { dismissed: true } } });
    };
    const h = hub({ permissions: { 'force-release-table-lock': { grant: 'allowed', scope: 'branch' } as never }, extra: { 'POST /commands/dismiss-print-skip': dismiss } });
    render(TABLET, h.fetch);
    await signIn();
    sockets[0]!.frame(UP);
    sockets[0]!.frame({
      type: 'alert',
      alert: {
        alert_id: 'P1',
        kind: 'printer_problem',
        family: 'action',
        step: 0,
        escalation: false,
        set: 'answerer',
        for_staff_id: null,
        lock: { kind_label_key: 'alert.printer_problem.lock', table_code: null, point_code: null, requester_name: null, device_name: null },
        card: {
          kind_label_key: 'alert.printer_problem.card',
          table_code: null,
          point_code: null,
          requester_name: null,
          device_name: null,
          details: { printer_name: 'Tandoor printer', problem: 'ticket_not_built' },
        },
        raised_at: NOW - 60_000,
      },
    });
    await flush(4);
    window.location.hash = '#/inbox';
    await flush(4);
    const tap = async () => {
      m.click([...m.container.querySelectorAll('button')].find((b) => b.textContent === 'Dismiss'));
      await flush(6);
    };
    await tap(); // no answer
    // force StaffApp to re-render between the taps (a new alert row): the sender must survive it
    sockets[0]!.frame({
      type: 'alert',
      alert: {
        alert_id: 'P2',
        kind: 'printer_problem',
        family: 'action',
        step: 0,
        escalation: false,
        set: 'answerer',
        for_staff_id: null,
        lock: { kind_label_key: 'alert.printer_problem.lock', table_code: null, point_code: null, requester_name: null, device_name: null },
        raised_at: NOW - 30_000,
      },
    });
    await flush(4);
    await tap(); // the same sender, the same id
    for (const c of h.calls.filter((c) => c.path === '/commands/dismiss-print-skip')) sends.push(c.body as { command_id: string });
    expect(sends.length).toBe(2);
    expect(sends[1]!.command_id).toBe(sends[0]!.command_id);
  });
  it('[03c §6.12 Q-66; W-2] the Dismiss sender is made again when a different person signs in: a 403 for D does not hide Dismiss for E', async () => {
    let pins = 0;
    const h = hub({
      permissions: { 'force-release-table-lock': { grant: 'allowed', scope: 'branch' } as never },
      extra: {
        'GET /queries/staff-roster': () =>
          reply(200, {
            data: {
              staff: [
                { staff_id: 'S-D', display_name: 'Dana', locked_until: null },
                { staff_id: 'S-E', display_name: 'Eli', locked_until: null },
              ],
              active_session: null,
            },
          }),
        'POST /auth/pin': () => {
          pins += 1;
          const who = pins === 1 ? { id: 'S-D', name: 'Dana' } : { id: 'S-E', name: 'Eli' };
          return reply(200, { data: { session_token: `SESS-${who.id}`, session_id: `X${pins}`, staff_id: who.id, display_name: who.name, role_ids: [], idle_ttl_ms: 600_000 } });
        },
        'POST /commands/dismiss-print-skip': () => reply(403, { error: { code: 'PERMISSION_DENIED', message: 'no' } }),
      },
    });
    const alertFrame = {
      type: 'alert',
      alert: {
        alert_id: 'P1',
        kind: 'printer_problem',
        family: 'action',
        step: 0,
        escalation: false,
        set: 'answerer',
        for_staff_id: null,
        lock: { kind_label_key: 'alert.printer_problem.lock', table_code: null, point_code: null, requester_name: null, device_name: null },
        card: {
          kind_label_key: 'alert.printer_problem.card',
          table_code: null,
          point_code: null,
          requester_name: null,
          device_name: null,
          details: { printer_name: 'Tandoor printer', problem: 'ticket_not_built' },
        },
        raised_at: NOW - 60_000,
      },
    };
    const signInAs = async (name: string) => {
      await flush();
      m.click(m.button(name));
      const keys = m.container.querySelector('.pin__keys')!;
      for (const d of '1234') m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === d));
      m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === 'Sign in'));
      await flush(8);
      const sock = sockets[sockets.length - 1]!;
      sock.frame(UP);
      sock.frame(alertFrame);
      await flush(4);
      act(() => {
        window.location.hash = '#/inbox';
      });
      await flush(4);
    };
    const dismissButton = () => [...m.container.querySelectorAll('button')].find((b) => b.textContent === 'Dismiss');

    render(TABLET, h.fetch);
    await signInAs('Dana');
    expect(dismissButton()).toBeDefined();
    m.click(dismissButton());
    await flush(6);
    // the hub refused D: the card now says "Stays until day close"
    expect(dismissButton()).toBeUndefined();
    expect(m.container.textContent).toContain('Stays until day close');

    m.click(m.container.querySelector('header.top button.me')); // 02b-TK TK-SH02: the chip opens the menu
    m.click(m.button('Sign out', m.container.querySelector('[role="menu"]')!));
    await flush(4);
    await signInAs('Eli');
    expect(dismissButton()).toBeDefined();
  });
});

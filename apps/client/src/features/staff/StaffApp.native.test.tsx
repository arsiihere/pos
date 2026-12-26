import 'fake-indexeddb/auto';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOW } from '../../../test/alert-rows';
import { flush, mount, reply, type Mounted } from '../../../test/dom';
import type { SocketLike } from '../alerts/socket';
import { fakeTimers, recordingSink, view, type FakeTimers } from '../alerts/test-fakes';
import type { ConfirmRevoked, NativeBridge, NativeHealth, NativeInfo, NativeState } from '../native/bridge';
import type { Device, PageMeta } from './api';
import { StaffApp } from './StaffApp';
import { markBusy } from '../../app/new-version';

// 05b §8.3 (D-2, M-8, M-13, M-14, M-18, M-21, §3.5 N-5, N-9): the staff page inside the tablet app, with a fake
// PosNative. Gate tests 1, 4, 5, 6 at the shell level, the staff-build reload / banner and "Update the app".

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
const TABLET: Device = { token: 'DEV-TOK', id: 'D-T3', type: 'tablet' };
const DEVICE_BLOCK = { device_id: 'D-T3', screens: ['dine_in', 'takeaway'], access: 'everyone' as const, point_id: 'PT-1' };

interface FakeNative extends NativeBridge {
  calls: Array<[string, unknown]>;
  fire(s: Partial<NativeState>): void;
  /** ⚠️ 05b v1.0.2 TB-1: native's Back key (the `back` event) */
  back(): void;
  confirmAnswer: ConfirmRevoked | null;
  infoAnswer: NativeInfo | null;
  healthAnswer: NativeHealth | null | 'hang';
}

const HEALTHY: NativeHealth = {
  service_connected: true,
  alert_socket: 'up',
  last_frame_age_ms: 1_000,
  wake_lock: true,
  store_readable: true,
  replaced_by_other: false,
  device_owner: false,
  lock_task_state: 'none',
  post_notifications: true,
  fsi_allowed: true,
  battery_exempt: true,
  exact_alarms: true,
  can_install: true,
  native_api: 1,
  version_name: '1.0.0',
};

function fakeNative(): FakeNative {
  let listener: ((s: NativeState) => void) | null = null;
  let backListener: (() => void) | null = null;
  const calls: Array<[string, unknown]> = [];
  const n: FakeNative = {
    calls,
    confirmAnswer: { revoked: true, reason: 'DEVICE_REVOKED' },
    infoAnswer: { native_api: 1, version_code: 1, version_name: '1.0.0', device_owner: false },
    healthAnswer: HEALTHY,
    back: () => backListener?.(),
    fire: (s) => listener?.({ paired: true, alert_socket: 'up', binding_route_until: null, update_ready: false, ...s }),
    info: async () => (calls.push(['info', null]), n.infoAnswer),
    confirmRevoked: async () => (calls.push(['confirmRevoked', null]), n.confirmAnswer),
    setSession: async (s) => void calls.push(['setSession', s]),
    setDeviceContext: async (c) => void calls.push(['setDeviceContext', c]),
    reportShown: async (r) => void calls.push(['reportShown', r]),
    health: () => {
      calls.push(['health', null]);
      const a = n.healthAnswer;
      return a === 'hang' ? new Promise<NativeHealth | null>(() => {}) : Promise.resolve(a);
    },
    openSetting: async (o) => void calls.push(['openSetting', o]),
    setWakeLock: async (o) => void calls.push(['setWakeLock', o]),
    checkForUpdate: async () => (calls.push(['checkForUpdate', null]), { state: 'none' as const }),
    onState: (fn) => {
      listener = fn;
      return () => {
        listener = null;
      };
    },
    vibrate: async (o) => {
      calls.push(['vibrate', o]);
      return true;
    },
    onBack: (fn) => {
      backListener = fn;
      return () => {
        backListener = null;
      };
    },
  };
  return n;
}

const of = (n: FakeNative, name: string) => n.calls.filter(([c]) => c === name).map(([, a]) => a);

interface HubOpts {
  roster?: () => Response;
  staffBuild?: string | null;
  /** what `GET /queries/session` says of the device; default DEVICE_BLOCK */
  device?: () => object;
  /** POST /auth/logout; default 200 at once */
  logout?: () => Promise<Response>;
}

function hub(o: HubOpts = {}) {
  const calls: Array<{ method: string; path: string }> = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0]!;
    const method = init?.method ?? 'GET';
    calls.push({ method, path });
    switch (`${method} ${path}`) {
      case 'GET /health':
        return reply(200, { data: { status: 'ready', provisioned: true, hub_version: '0.0.0', ...(o.staffBuild === undefined ? {} : { staff_build: o.staffBuild }) } });
      case 'GET /queries/staff-roster':
        return o.roster?.() ?? reply(200, { data: { staff: [{ staff_id: 'S-IMRAN', display_name: 'Imran', locked_until: null }], active_session: null } });
      case 'POST /auth/pin':
        return reply(200, { data: { session_token: 'SESS-1', session_id: 'X1', staff_id: 'S-IMRAN', display_name: 'Imran', role_ids: [], idle_ttl_ms: 600_000 } });
      case 'GET /queries/session':
        return reply(200, { data: { permissions: {}, device: o.device?.() ?? DEVICE_BLOCK } });
      case 'GET /queries/alerts-inbox':
        return reply(200, { data: { alerts: [] }, meta: { next_cursor: null } });
      case 'GET /queries/branch-config':
        return reply(200, { data: { config_version: 1, snapshot_hash: 'h', snapshot: { engine_settings: {} }, hub_time: { now_ms: NOW, utc_offset_ms: 0 } } });
      case 'GET /queries/requests-to-answer':
      case 'GET /queries/my-requests':
        return reply(200, { data: { requests: [] } });
      case 'GET /queries/table-map':
        return reply(200, { data: { as_of_seq: 0, floors: [] } });
      case 'POST /auth/logout':
        if (o.logout !== undefined) return o.logout();
        return reply(200, { data: { already_ended: false } });
      default:
        return reply(404, { error: { code: 'NOT_FOUND', message: `${method} ${path}`, details: {} } });
    }
  });
  return { fetch, calls };
}

let m: Mounted;
let sockets: FakeSocket[];
let wiped: number;
let pairs: string[];
let reloads: number;
let timers: FakeTimers;
beforeEach(() => {
  sockets = [];
  wiped = 0;
  pairs = [];
  reloads = 0;
  window.location.hash = '';
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => m?.unmount());

function render(native: FakeNative | null, h = hub(), device: Device = TABLET, staffBuild: string | null = null) {
  timers = fakeTimers();
  m = mount();
  m.render(
    <StaffApp
      device={device}
      meta={META}
      fetch={h.fetch}
      createSocket={() => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      }}
      sink={recordingSink(timers)}
      timers={timers}
      wipeKeys={async () => {
        wiped += 1;
      }}
      goToPair={(p) => pairs.push(p)}
      native={native}
      staffBuild={staffBuild}
      reload={() => (reloads += 1)}
    />,
  );
  return h;
}

function typePin(): void {
  const keys = m.container.querySelector('.pin__keys')!;
  for (const d of '1234') m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === d));
  m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === 'Sign in'));
}

async function signIn(): Promise<void> {
  await flush();
  m.click(m.button('Imran'));
  typePin();
  await flush(8);
}

async function signOutOnMe(): Promise<void> {
  act(() => {
    window.location.hash = '#/me';
  });
  await flush();
  m.click(m.button('Sign out'));
  await flush(4);
}

async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !ok(); i += 1) {
    await new Promise((r) => setTimeout(r, 20));
    await flush();
  }
}

describe('[05b test 1, D-2] no alert-mode socket inside the app', () => {
  for (const type of ['tablet', 'phone', 'cashier_kiosk'] as const) {
    it(`${type}: signed out with PosNative → no socket; signed in → the session socket only; signed out again → none`, async () => {
      render(fakeNative(), hub(), { ...TABLET, type });
      await flush();
      expect(sockets).toHaveLength(0);
      await signIn();
      expect(sockets).toHaveLength(1);
      sockets[0]!.readyState = 1;
      sockets[0]!.onopen?.({});
      expect(sockets[0]!.sent[0]).toMatchObject({ type: 'auth', session_token: 'SESS-1' });
      await signOutOnMe();
      expect(sockets).toHaveLength(1);
    });
  }

  it('without PosNative a kiosk opens alert mode signed out (today)', async () => {
    render(null, hub(), { ...TABLET, type: 'cashier_kiosk' });
    await flush();
    expect(sockets).toHaveLength(1);
  });
});

describe('[05b test 5, M-21, N-1] setSession and setDeviceContext', () => {
  it('page load, sign-in (with the device block), device_profile push, needs_context, sign-out', async () => {
    const n = fakeNative();
    let device: object = DEVICE_BLOCK;
    render(n, hub({ device: () => device }));
    await flush();
    expect(of(n, 'setSession')).toEqual([{ signed_in: false }]);
    expect(of(n, 'setDeviceContext')).toEqual([]); // no profile known yet on a first load
    await signIn();
    expect(of(n, 'setSession').at(-1)).toEqual({ signed_in: true, staff_id: 'S-IMRAN' });
    expect(of(n, 'setDeviceContext').at(-1)).toEqual({ always_on: true, language: 'en', lock_task: true });
    // the 05a device_profile push: listed, no point (after the first frame's session re-read)
    sockets[0]!.frame({ type: 'catch_up', as_of_seq: 0, state: {} });
    await flush(4);
    // ⚠️ Changed by 08 v1.4.5 S1b-1: the push also re-reads the session, which has the new profile too
    const profile = { screens: ['dine_in'], access: 'listed', point_id: null };
    device = { ...DEVICE_BLOCK, ...profile };
    sockets[0]!.frame({ type: 'device_profile', ...profile });
    await flush();
    expect(of(n, 'setDeviceContext').at(-1)).toEqual({ always_on: false, language: 'en', lock_task: false });
    // :alerts restarted → both again
    const before = n.calls.length;
    n.fire({ needs_context: true });
    await flush();
    expect(n.calls.slice(before).map(([c, a]) => [c, a])).toEqual([
      ['setSession', { signed_in: true, staff_id: 'S-IMRAN' }],
      ['setDeviceContext', { always_on: false, language: 'en', lock_task: false }],
    ]);
    await signOutOnMe();
    expect(of(n, 'setSession').at(-1)).toEqual({ signed_in: false });
  });

  it('a later page load sends the last known device context at once (persisted on this device)', async () => {
    const first = fakeNative();
    render(first);
    await signIn();
    m.unmount();
    const n = fakeNative();
    render(n);
    await flush();
    expect(of(n, 'setDeviceContext')).toEqual([{ always_on: true, language: 'en', lock_task: true }]);
  });

  it('the session socket ending the session (4401) and an idle sign-out tell native signed_in: false', async () => {
    const n = fakeNative();
    n.confirmAnswer = { revoked: false, reason: '200' };
    render(n);
    await signIn();
    sockets[0]!.frame({ type: 'catch_up', as_of_seq: 0, state: {} });
    sockets[0]!.onclose?.({ code: 4401, reason: 'session ended' });
    await flush(4);
    expect(of(n, 'setSession').at(-1)).toEqual({ signed_in: false });
    expect(m.button('Imran')).toBeTruthy();
  });
});

describe('[05b test 4, M-8] reportShown once per (alert_id, step) shown', () => {
  it('a repeated frame is reported once; the next step again', async () => {
    const n = fakeNative();
    render(n);
    await signIn();
    const s = sockets[0]!;
    s.frame({ type: 'catch_up', as_of_seq: 0, state: {} });
    s.frame({ type: 'alert', alert: view({ alert_id: 'A1', step: 0 }) });
    s.frame({ type: 'alert', alert: view({ alert_id: 'A1', step: 0 }) });
    s.frame({ type: 'alert', alert: view({ alert_id: 'A1', step: 1 }) });
    await flush();
    expect(of(n, 'reportShown')).toEqual([
      { alert_id: 'A1', step: 0 },
      { alert_id: 'A1', step: 1 },
    ]);
  });
});

describe('[05b test 6, §3.5, N-5, N-9] unpair triggers go through confirmRevoked', () => {
  const revokedRoster = () => reply(403, { error: { code: 'DEVICE_REVOKED', message: 'revoked', details: {} } });

  it('page DEVICE_REVOKED → confirmRevoked; revoked: true → wipe and /pair', async () => {
    const n = fakeNative();
    render(n, hub({ roster: revokedRoster }));
    await until(() => wiped > 0 && pairs.length > 0);
    expect(of(n, 'confirmRevoked')).toHaveLength(1);
    expect(wiped).toBe(1);
    expect(pairs).toEqual(['/pair']);
  });

  it('page DEVICE_REVOKED, revoked: false (guest Wi-Fi) → keys kept, the 00 §8.4 text shown, checked again', async () => {
    const n = fakeNative();
    n.confirmAnswer = { revoked: false, reason: 'GUEST_NETWORK_FORBIDDEN' };
    render(n, hub({ roster: revokedRoster }));
    await until(() => m.text().includes('Connect to the staff Wi-Fi'));
    expect(m.text()).toContain('Connect to the staff Wi-Fi');
    expect(wiped).toBe(0);
    expect(m.text()).not.toContain('This screen must be paired again');
    timers.advance(5_000);
    await flush(4);
    expect(of(n, 'confirmRevoked').length).toBeGreaterThanOrEqual(2);
    n.confirmAnswer = { revoked: false, reason: 'HOST_NOT_ALLOWED' };
    timers.advance(5_000);
    await flush(4);
    expect(m.text()).toContain('Open the hub by its address');
    expect(wiped).toBe(0);
  });

  it('no answer → "Can\'t reach the hub", keys kept', async () => {
    const n = fakeNative();
    n.confirmAnswer = null;
    render(n, hub({ roster: revokedRoster }));
    await until(() => m.text().includes("Can't reach the hub"));
    expect(wiped).toBe(0);
  });

  it('a session-socket 4403 → confirmRevoked; revoked: true → wipe; revoked: false → the socket is opened again later', async () => {
    const n = fakeNative();
    n.confirmAnswer = { revoked: false, reason: '200' };
    render(n);
    await signIn();
    sockets[0]!.onclose?.({ code: 4403, reason: 'revoked' });
    await flush(4);
    expect(of(n, 'confirmRevoked')).toHaveLength(1);
    expect(wiped).toBe(0);
    timers.advance(5_000);
    await flush(4);
    expect(sockets).toHaveLength(2); // retried
    n.confirmAnswer = { revoked: true, reason: 'DEVICE_REVOKED' };
    sockets[1]!.onclose?.({ code: 4403, reason: 'revoked' });
    await until(() => wiped > 0);
    expect(wiped).toBe(1);
  });

  it('without PosNative: today — DEVICE_REVOKED wipes at once', async () => {
    render(null, hub({ roster: revokedRoster }));
    await until(() => wiped > 0);
    expect(wiped).toBe(1);
    expect(pairs).toEqual([]); // the PairAgain button, not an automatic /pair
  });

  it('state paired: false with page keys → confirmRevoked; NO_NATIVE_TOKEN → offered once through /pair (resumePaired sets the token)', async () => {
    const n = fakeNative();
    n.confirmAnswer = { revoked: false, reason: 'NO_NATIVE_TOKEN' };
    render(n);
    await flush();
    n.fire({ paired: false, alert_socket: 'down' });
    await flush(4);
    expect(of(n, 'confirmRevoked')).toHaveLength(1);
    expect(pairs).toEqual(['/pair']);
    expect(wiped).toBe(0);
    // a second paired: false in this tab is not offered again
    n.fire({ paired: false, alert_socket: 'down' });
    await flush(4);
    expect(pairs).toEqual(['/pair']);
    expect(wiped).toBe(0);
  });

  it('roster 401 DEVICE_TOKEN_INVALID inside the app → confirmRevoked first; revoked: true → wipe and /pair', async () => {
    const n = fakeNative();
    n.confirmAnswer = { revoked: true, reason: 'DEVICE_TOKEN_INVALID' };
    render(n, hub({ roster: () => reply(401, { error: { code: 'DEVICE_TOKEN_INVALID', message: 'unknown', details: {} } }) }));
    await until(() => pairs.length > 0);
    expect(of(n, 'confirmRevoked')).toHaveLength(1);
    expect(wiped).toBe(1);
    expect(pairs).toEqual(['/pair']);
  });

  it('roster DEVICE_REVOKED, HOST_NOT_ALLOWED → "Open the hub by its address", keys kept', async () => {
    const n = fakeNative();
    n.confirmAnswer = { revoked: false, reason: 'HOST_NOT_ALLOWED' };
    render(n, hub({ roster: revokedRoster }));
    await until(() => m.text().includes('Open the hub by its address'));
    expect(m.container.querySelector('[data-native="notice"]')!.textContent).toContain('Open the hub by its address');
    expect(wiped).toBe(0);
    expect(pairs).toEqual([]);
  });

  it('[O-20] native cleared its own token on a confirmed revoke: paired: false then revoked: true → one wipe, one /pair, pos-native-context cleared', async () => {
    window.localStorage.setItem('pos-native-context', JSON.stringify({ always_on: true, language: 'en', lock_task: true }));
    const n = fakeNative();
    render(n);
    await flush();
    n.fire({ paired: false, alert_socket: 'down' });
    await until(() => pairs.length > 0);
    n.fire({ paired: false, alert_socket: 'down' });
    sockets.at(-1)?.onclose?.({ code: 4403, reason: 'revoked' });
    await flush(6);
    expect(wiped).toBe(1);
    expect(pairs).toEqual(['/pair']);
    expect(window.localStorage.getItem('pos-native-context')).toBeNull();
  });

  it('NO_NATIVE_TOKEN after the one offer → "Can\'t confirm this tablet with the hub — ask the manager", no second /pair', async () => {
    window.sessionStorage.setItem('pos-native-offered', '1');
    const n = fakeNative();
    n.confirmAnswer = { revoked: false, reason: 'NO_NATIVE_TOKEN' };
    render(n);
    await flush();
    n.fire({ paired: false, alert_socket: 'down' });
    await until(() => m.text().includes("Can't confirm this tablet with the hub"));
    expect(m.text()).toContain("Can't confirm this tablet with the hub — ask the manager");
    expect(pairs).toEqual([]);
    expect(wiped).toBe(0);
  });

  it('a lasting keep answer → the notice; the 5 s retry backs off to 60 s after 5 tries', async () => {
    const n = fakeNative();
    n.confirmAnswer = { revoked: false, reason: '200' };
    render(n, hub({ roster: revokedRoster }));
    await until(() => of(n, 'confirmRevoked').length === 1);
    expect(m.container.querySelector('[data-native="notice"]')).toBeNull(); // one keep answer: the trigger is retried
    for (let i = 2; i <= 5; i += 1) {
      timers.advance(5_000);
      await until(() => of(n, 'confirmRevoked').length === i);
    }
    expect(of(n, 'confirmRevoked')).toHaveLength(5);
    expect(m.text()).toContain("Can't confirm this tablet with the hub — ask the manager");
    timers.advance(5_000);
    await flush(8);
    expect(of(n, 'confirmRevoked')).toHaveLength(5); // backed off
    timers.advance(55_000);
    await until(() => of(n, 'confirmRevoked').length === 6);
    expect(of(n, 'confirmRevoked')).toHaveLength(6);
    expect(wiped).toBe(0);
  });

  it('state paired: false, revoked: true → wipe, then /pair (no page keys left)', async () => {
    const n = fakeNative();
    render(n);
    await flush();
    n.fire({ paired: false, alert_socket: 'down' });
    await until(() => pairs.length > 0);
    expect(wiped).toBe(1);
    expect(pairs).toEqual(['/pair']);
  });
});

describe('[05b M-18] red bar when the alert service is disconnected for 60 s', () => {
  it('not up for 60 s → the bar on the sign-in screen and signed in; up → gone', async () => {
    const n = fakeNative();
    render(n);
    await flush();
    n.fire({ alert_socket: 'down' });
    await flush();
    timers.advance(59_000);
    await flush();
    expect(m.container.querySelector('[data-native="alerts-down"]')).toBeNull();
    n.fire({ alert_socket: 'connecting' });
    timers.advance(1_000);
    await flush();
    expect(m.container.querySelector('[data-native="alerts-down"]')).not.toBeNull();
    await signIn();
    expect(m.container.querySelector('[data-native="alerts-down"]')).not.toBeNull();
    n.fire({ alert_socket: 'up' });
    await flush();
    expect(m.container.querySelector('[data-native="alerts-down"]')).toBeNull();
  });
});

describe('[05b M-18] red bar from health() polled every 20 s while visible', () => {
  const bar = () => m.container.querySelector('[data-native="alerts-down"]');
  const setVisibility = (v: 'visible' | 'hidden') => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
  };
  afterEach(() => setVisibility('visible'));

  it('the service died without a state event: service_connected: false → the bar after 60 s; back → gone', async () => {
    const n = fakeNative();
    render(n);
    await flush();
    n.fire({ alert_socket: 'up' });
    n.healthAnswer = { ...HEALTHY, service_connected: false, alert_socket: null };
    timers.advance(20_000);
    await flush();
    timers.advance(59_000);
    await flush();
    expect(bar()).toBeNull();
    timers.advance(1_000);
    await flush();
    expect(bar()).not.toBeNull();
    n.healthAnswer = HEALTHY;
    timers.advance(20_000);
    await flush();
    expect(bar()).toBeNull();
  });

  it('a call that does not answer (timeout) or rejects counts as down', async () => {
    const n = fakeNative();
    render(n);
    await flush();
    n.fire({ alert_socket: 'up' });
    n.healthAnswer = 'hang';
    timers.advance(25_000);
    await flush();
    timers.advance(60_000);
    await flush();
    expect(bar()).not.toBeNull();
    n.healthAnswer = HEALTHY;
    timers.advance(15_000); // to the next poll (at 100 s), before its own 5 s timeout
    await flush();
    expect(bar()).toBeNull();
    n.healthAnswer = null; // bridge.ts answers null for a rejection
    timers.advance(20_000);
    await flush();
    timers.advance(60_000);
    await flush();
    expect(bar()).not.toBeNull();
  });

  it('no polling while the page is hidden; visible again → polled at once', async () => {
    const n = fakeNative();
    render(n);
    await flush();
    timers.advance(20_000);
    await flush();
    const polled = of(n, 'health').length;
    expect(polled).toBeGreaterThanOrEqual(2);
    setVisibility('hidden');
    timers.advance(120_000);
    await flush();
    expect(of(n, 'health')).toHaveLength(polled);
    setVisibility('visible');
    await flush();
    expect(of(n, 'health')).toHaveLength(polled + 1);
    timers.advance(20_000);
    await flush();
    expect(of(n, 'health')).toHaveLength(polled + 2);
  });
});

// ⚠️ 12 v1.6 (QA, owner D-18 2026-12-21; QA R3-22 MAJOR): every /staff/ page (no longer tablets only) reloads itself onto
// a new build at a safe moment — signed in too; a sheet / dialog open → the banner with Reload, the reload once it closes
const KIOSK: Device = { token: 'DEV-TOK', id: 'D-K1', type: 'cashier_kiosk' };
function openSheet(): () => void {
  const sheet = document.createElement('div');
  sheet.setAttribute('role', 'dialog');
  document.body.appendChild(sheet);
  return () => sheet.remove();
}
function switchable(h = hub()) {
  const state = { build: 'OLD' };
  const base = h.fetch.getMockImplementation()!;
  h.fetch.mockImplementation(async (url: string, init?: RequestInit) =>
    url.startsWith('/health') ? reply(200, { data: { status: 'ready', staff_build: state.build } }) : base(url, init),
  );
  return { h, state };
}

describe('[05b M-13, O-17; 12 v1.6 D-18] staff build', () => {
  let closeSheet: () => void = () => {};
  afterEach(() => closeSheet());

  it('differs while signed out → reload, on a tablet and (D-18) on a kiosk with no PosNative', async () => {
    const h = render(fakeNative(), hub({ staffBuild: 'NEW' }), TABLET, 'OLD');
    await until(() => reloads > 0);
    expect(reloads).toBe(1);
    expect(h.calls.some((c) => c.path === '/health')).toBe(true);
    m.unmount();
    reloads = 0;
    render(null, hub({ staffBuild: 'NEW' }), KIOSK, 'OLD');
    await until(() => reloads > 0);
    expect(reloads).toBe(1);
  });

  it('no build meta on the page → no check at all', async () => {
    const h = render(null, hub({ staffBuild: 'NEW' }), KIOSK, null);
    await flush(6);
    timers.advance(600_000);
    await flush(6);
    expect(h.calls.some((c) => c.path === '/health')).toBe(false);
    expect(reloads).toBe(0);
  });

  it('differs while signed in (socket reconnect) with nothing open → reloads itself, no banner (D-18)', async () => {
    const { h, state } = switchable();
    render(null, h, KIOSK, 'OLD');
    await signIn();
    state.build = 'NEW';
    for (const s of sockets) s.frame({ type: 'catch_up', as_of_seq: 0, state: {} });
    await until(() => reloads > 0);
    expect(reloads).toBe(1);
  });

  it('a sign-in checks the build: the hub moved on while the page sat on the sign-in screen → reload after the sign-in', async () => {
    const { h, state } = switchable();
    render(null, h, KIOSK, 'OLD');
    await flush(6);
    expect(reloads).toBe(0);
    state.build = 'NEW';
    await signIn();
    await until(() => reloads > 0);
    expect(reloads).toBe(1);
  });

  it('a sheet open → the banner "New version — send this order, then reload" with Reload; once the sheet closes it reloads by itself (checked every 2 s)', async () => {
    const { h, state } = switchable();
    render(null, h, KIOSK, 'OLD');
    await signIn();
    closeSheet = openSheet();
    state.build = 'NEW';
    for (const s of sockets) s.frame({ type: 'catch_up', as_of_seq: 0, state: {} });
    await until(() => m.text().includes('New version'));
    expect(m.text()).toContain('New version — send this order, then reload');
    expect(m.button('Reload')).toBeTruthy();
    timers.advance(10_000);
    await flush();
    expect(reloads).toBe(0);
    closeSheet();
    timers.advance(2_000);
    await flush();
    expect(reloads).toBe(1);
  });

  // ⚠️ 12 v1.6 (QA, owner D-18 2026-12-21; R3-22 attempt 2): the order screen's cart with lines (its busy mark) across a
  // hub restart: the socket drops (1012) and comes back on the new build → the banner, never a reload while the cart has
  // lines; the reload comes once the cart is sent or empty
  it('a cart with lines across a hub restart (socket 1012, reconnect, new build) → the banner, no reload; reloads once the cart is empty', async () => {
    const { h, state } = switchable();
    render(null, h, KIOSK, 'OLD');
    await signIn();
    for (const s of sockets) s.frame({ type: 'catch_up', as_of_seq: 0, state: {} });
    await flush(4);
    markBusy('order-cart', true);
    try {
      const before = sockets.length;
      for (const s of [...sockets]) s.onclose?.({ code: 1012, reason: 'hub restarting' });
      state.build = 'NEW';
      for (let i = 0; i < 20 && sockets.length === before; i += 1) {
        timers.advance(1_000);
        await flush();
      }
      expect(sockets.length).toBeGreaterThan(before);
      for (const s of sockets.slice(before)) s.frame({ type: 'catch_up', as_of_seq: 0, state: {} });
      await until(() => m.text().includes('New version'));
      expect(m.text()).toContain('New version — send this order, then reload');
      expect(m.button('Reload')).toBeTruthy();
      timers.advance(60_000);
      await flush(4);
      expect(reloads).toBe(0);
      expect(m.text()).not.toContain('Who is signing in?');
    } finally {
      markBusy('order-cart', false);
    }
    timers.advance(2_000);
    await flush();
    expect(reloads).toBe(1);
  });

  it('the banner\'s Reload reloads at once', async () => {
    const { h, state } = switchable();
    render(fakeNative(), h, TABLET, 'OLD');
    await signIn();
    closeSheet = openSheet();
    state.build = 'NEW';
    sockets[0]!.frame({ type: 'catch_up', as_of_seq: 0, state: {} });
    await until(() => m.text().includes('New version'));
    m.click(m.button('Reload'));
    expect(reloads).toBe(1);
  });

  it('sign-out with the reload waiting: the logout is awaited (at most 3 s) before the reload', async () => {
    let endLogout: (r: Response) => void = () => {};
    const { h, state } = switchable(hub({ logout: () => new Promise<Response>((r) => (endLogout = r)) }));
    render(fakeNative(), h, TABLET, 'OLD');
    await signIn();
    closeSheet = openSheet();
    state.build = 'NEW';
    sockets[0]!.frame({ type: 'catch_up', as_of_seq: 0, state: {} });
    await until(() => m.text().includes('New version'));
    await signOutOnMe();
    expect(h.calls.some((c) => c.path === '/auth/logout')).toBe(true);
    expect(reloads).toBe(0); // the logout has not answered
    endLogout(reply(200, { data: { already_ended: false } }));
    await flush(4);
    expect(reloads).toBe(1);
  });

  it('sign-out with the reload waiting: a logout that never answers → reload after 3 s', async () => {
    const { h, state } = switchable(hub({ logout: () => new Promise<Response>(() => {}) }));
    render(fakeNative(), h, TABLET, 'OLD');
    await signIn();
    closeSheet = openSheet();
    state.build = 'NEW';
    sockets[0]!.frame({ type: 'catch_up', as_of_seq: 0, state: {} });
    await until(() => m.text().includes('New version'));
    await signOutOnMe();
    timers.advance(1_999);
    await flush();
    expect(reloads).toBe(0);
    timers.advance(1_001);
    await flush(4);
    expect(reloads).toBe(1);
  });

  it('same, or the hub sends none → nothing', async () => {
    render(fakeNative(), hub({ staffBuild: null }), TABLET, 'OLD');
    await flush(8);
    timers.advance(600_000);
    await flush(8);
    expect(reloads).toBe(0);
  });
});

describe('[05b M-14] Update the app', () => {
  it('native_api below MIN_NATIVE_API → the banner and checkForUpdate()', async () => {
    const n = fakeNative();
    n.infoAnswer = { native_api: 0, version_code: 1, version_name: '0.9', device_owner: false };
    render(n);
    await until(() => m.text().includes('Update the app'));
    expect(of(n, 'checkForUpdate')).toHaveLength(1);
  });

  it('native_api at the minimum → nothing', async () => {
    const n = fakeNative();
    render(n);
    await flush(6);
    expect(m.text()).not.toContain('Update the app');
    expect(of(n, 'checkForUpdate')).toHaveLength(0);
  });
});

describe('[05b C-1, M-18] Me → device health', () => {
  it('the card is on the Me screen inside the app only', async () => {
    const n = fakeNative();
    render(n);
    await signIn();
    act(() => {
      window.location.hash = '#/me';
    });
    await flush();
    expect(m.container.querySelector('[data-native="health"]')).not.toBeNull();
    m.unmount();
    render(null);
    await signIn();
    act(() => {
      window.location.hash = '#/me';
    });
    await flush();
    expect(m.button('Sign out')).toBeTruthy();
    expect(m.container.querySelector('[data-native="health"]')).toBeNull();
  });
});

// ⚠️ 05b v1.0.2 TB-1 (QA25T-2 MAJOR): Android Back is handed to the page; it never leaves the POS
describe('[05b v1.0.2 TB-1, QA25T-2] native Back', () => {
  it('a secondary screen (Me) goes back to the device home; the home screen does nothing; signed out does nothing', async () => {
    const n = fakeNative();
    render(n);
    await flush();
    const signedOut = window.location.hash;
    act(() => n.back());
    await flush();
    expect(window.location.hash).toBe(signedOut);
    await signIn();
    const home = window.location.hash;
    act(() => {
      window.location.hash = '#/me';
    });
    await flush();
    act(() => n.back());
    await flush(4);
    expect(window.location.hash).toBe(home);
    act(() => n.back());
    await flush(4);
    expect(window.location.hash).toBe(home);
    expect(m.container.querySelector('.pin__keys')).toBeNull();
  });
});

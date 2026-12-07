import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOW } from '../../../test/alert-rows';
import { flush, mount, reply, type Mounted } from '../../../test/dom';
import type { SocketLike } from '../alerts/socket';
import { fakeTimers, recordingSink } from '../alerts/test-fakes';
import type { Device, PageMeta } from './api';
import { StaffApp } from './StaffApp';

vi.mock('./orders/takeaway/TakeawayHome', () => ({ TakeawayHome: () => <div data-probe="takeaway-home" /> }));

// ⚠️ 05 v1.0.50 QD-13 (R3-35; lead ruling 2026-11-30): a reload keeps the manager phone signed in within the session
// rules — the admin pages' rule (00 hub spec M79): the staff session in sessionStorage (this tab only), on a phone
// device only, checked with the hub's session read before the signed-in shell shows; sign out / a 401 clear it.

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
const PHONE: Device = { token: 'DEV-TOK', id: 'D-P1', type: 'phone' };
const KIOSK: Device = { token: 'DEV-TOK', id: 'D-K1', type: 'cashier_kiosk' };
const KEY = 'pos-staff-session';

let m: Mounted | undefined;
beforeEach(() => {
  window.location.hash = '';
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => m?.unmount());

function hub(o: { sessionValid?: () => boolean } = {}) {
  const calls: Array<{ method: string; path: string; token: string | undefined }> = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0]!;
    const method = init?.method ?? 'GET';
    const token = ((init?.headers ?? {}) as Record<string, string>)['X-Session-Token'];
    calls.push({ method, path, token });
    switch (`${method} ${path}`) {
      case 'GET /queries/staff-roster':
        return reply(200, { data: { staff: [{ staff_id: 'S-IMRAN', display_name: 'Imran', locked_until: null }], active_session: null } });
      case 'POST /auth/pin':
        return reply(200, { data: { session_token: 'SESS-1', session_id: 'X1', staff_id: 'S-IMRAN', display_name: 'Imran', role_ids: [], idle_ttl_ms: 600_000 } });
      case 'GET /queries/session':
        return (o.sessionValid?.() ?? true) ? reply(200, { data: { permissions: { 'take-order': { grant: 'allowed', scope: 'branch' } } } }) : reply(401, { error: { code: 'SESSION_EXPIRED', details: {} } });
      case 'GET /queries/alerts-inbox':
        return reply(200, { data: { alerts: [] }, meta: { next_cursor: null } });
      case 'GET /queries/branch-config':
        return reply(200, { data: { config_version: 1, snapshot_hash: 'h', snapshot: {}, hub_time: { now_ms: NOW, utc_offset_ms: 0 } } });
      case 'GET /queries/requests-to-answer':
        return reply(200, { data: { requests: [] } });
      case 'POST /commands/mark-alerts-seen':
        return reply(200, { data: { result: { seen: [] } } });
      case 'POST /auth/logout':
        return reply(200, { data: { already_ended: false } });
      default:
        return reply(200, { data: {} });
    }
  });
  return { fetch, calls };
}

/** a page load: a fresh StaffApp over the same tab storage */
async function load(device: Device, fetch: (u: string, i?: RequestInit) => Promise<Response>) {
  m?.unmount();
  const timers = fakeTimers();
  m = mount();
  m.render(<StaffApp device={device} meta={META} fetch={fetch} createSocket={() => new FakeSocket()} sink={recordingSink(timers)} timers={timers} />);
  await flush(10);
}
async function signIn(): Promise<void> {
  m!.click(m!.button('Imran'));
  const keys = m!.container.querySelector('.pin__keys')!;
  for (const d of '1234') m!.click([...keys.querySelectorAll('button')].find((b) => b.textContent === d));
  m!.click([...keys.querySelectorAll('button')].find((b) => b.textContent === 'Sign in'));
  await flush(10);
}
const signedIn = () => m!.container.querySelector('header.top button.me') !== null;
const signInScreen = () => m!.text().includes('Who is signing in?');

describe('[05 v1.0.50 QD-13, R3-35] a reload keeps the phone signed in, within the session rules', () => {
  it('Imran’s phone: sign in, reload → still signed in (the hub’s session read checked it with the kept token), no PIN again', async () => {
    const h = hub();
    await load(PHONE, h.fetch);
    await signIn();
    expect(signedIn()).toBe(true);
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
    expect(window.localStorage.getItem(KEY)).toBeNull(); // never beyond the tab
    const pins = h.calls.filter((c) => c.path === '/auth/pin').length;
    await load(PHONE, h.fetch);
    expect(signedIn()).toBe(true);
    expect(signInScreen()).toBe(false);
    expect(h.calls.filter((c) => c.path === '/auth/pin').length).toBe(pins);
    expect(h.calls.at(-1) !== undefined && h.calls.some((c, i) => i > 0 && c.path === '/queries/session' && c.token === 'SESS-1')).toBe(true);
  });

  it('a kiosk (shared) reload signs out — nothing is kept', async () => {
    const h = hub();
    await load(KIOSK, h.fetch);
    await signIn();
    expect(signedIn()).toBe(true);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    await load(KIOSK, h.fetch);
    expect(signedIn()).toBe(false);
    expect(signInScreen()).toBe(true);
  });

  it('an expired / revoked session on reload → the sign-in screen, the kept token cleared', async () => {
    let valid = true;
    const h = hub({ sessionValid: () => valid });
    await load(PHONE, h.fetch);
    await signIn();
    valid = false;
    await load(PHONE, h.fetch);
    expect(signedIn()).toBe(false);
    expect(signInScreen()).toBe(true);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  it('sign out clears it: the next reload asks for the PIN', async () => {
    const h = hub();
    await load(PHONE, h.fetch);
    await signIn();
    m!.click(m!.container.querySelector('header.top button.me'));
    m!.click(m!.button('Sign out', m!.container.querySelector('[role="menu"]')!));
    await flush(6);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    await load(PHONE, h.fetch);
    expect(signInScreen()).toBe(true);
  });
});

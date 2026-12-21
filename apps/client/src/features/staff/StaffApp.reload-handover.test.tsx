import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOW } from '../../../test/alert-rows';
import { flush, mount, reply, type Mounted } from '../../../test/dom';
import type { SocketLike } from '../alerts/socket';
import { fakeTimers, recordingSink } from '../alerts/test-fakes';
import type { Device, PageMeta } from './api';
import type { Draft, DraftStore } from './orders/contracts';
import { createMemoryDraftStore } from './orders/drafts/memory-drafts';
import { DraftStoreContext } from './orders/order-screen/OrderScreen';
import { StaffApp } from './StaffApp';

vi.mock('./orders/takeaway/TakeawayHome', () => ({ TakeawayHome: () => <div data-probe="takeaway-home" /> }));
vi.mock('./orders/order-screen/OrderScreen', async (orig) => ({
  ...(await orig<typeof import('./orders/order-screen/OrderScreen')>()),
  OrderScreen: () => <div data-probe="order-screen" />,
}));

// ⚠️ 12 v1.6 (QA, owner D-21 2026-12-21 18:47; QA R3-22 attempt 3): only the D-18 reload (the self-reload onto a new
// build, or the banner's Reload) keeps the sign-in — a one-time hand-over in sessionStorage, valid 60 s, this device and
// this staff only, re-checked with the hub's session read; any other reload signs out as before (session-keep test).
// Side 1 (DN-74): a draft the page's start held reopens at that person's next sign-in.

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
const KIOSK: Device = { token: 'DEV-TOK', id: 'D-K1', type: 'cashier_kiosk' };
const HANDOVER = 'pos-staff-reload-handover';
const WHO = { session_token: 'SESS-1', session_id: 'X1', staff_id: 'S-IMRAN', display_name: 'Imran', role_ids: [], idle_ttl_ms: 600_000 };

let m: Mounted | undefined;
let reloads = 0;
beforeEach(() => {
  window.location.hash = '';
  window.localStorage.clear();
  window.sessionStorage.clear();
  reloads = 0;
});
afterEach(() => {
  m?.unmount();
  m = undefined;
  document.querySelectorAll('[data-test-sheet]').forEach((n) => n.remove());
});

function hub(o: { build?: { v: string }; session?: () => 'ok' | 'other-staff' | 'refused' } = {}) {
  const calls: Array<{ method: string; path: string; token: string | undefined }> = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0]!;
    const method = init?.method ?? 'GET';
    const token = ((init?.headers ?? {}) as Record<string, string>)['X-Session-Token'];
    calls.push({ method, path, token });
    switch (`${method} ${path}`) {
      case 'GET /health':
        return reply(200, { data: { status: 'ready', ...(o.build === undefined ? {} : { staff_build: o.build.v }) } });
      case 'GET /queries/staff-roster':
        return reply(200, { data: { staff: [{ staff_id: 'S-IMRAN', display_name: 'Imran', locked_until: null }], active_session: null } });
      case 'POST /auth/pin':
        return reply(200, { data: WHO });
      case 'GET /queries/session': {
        const s = o.session?.() ?? 'ok';
        if (s === 'refused') return reply(401, { error: { code: 'SESSION_EXPIRED', details: {} } });
        const staff_id = s === 'other-staff' ? 'S-OTHER' : 'S-IMRAN';
        return reply(200, { data: { session_id: 'X1', kind: 'device', staff: { staff_id, display_name: 'x', role_ids: [] }, permissions: { 'take-order': { grant: 'allowed', scope: 'branch' } } } });
      }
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

/** a page load: a fresh StaffApp over the same tab storage (`build` = the page's pos-staff-build meta) */
async function load(fetch: (u: string, i?: RequestInit) => Promise<Response>, o: { build?: string | null; drafts?: DraftStore; device?: Device } = {}) {
  m?.unmount();
  const timers = fakeTimers();
  m = mount();
  const app = (
    <StaffApp device={o.device ?? KIOSK} meta={META} fetch={fetch} createSocket={() => new FakeSocket()} sink={recordingSink(timers)} timers={timers} staffBuild={o.build ?? null} reload={() => (reloads += 1)} />
  );
  m.render(o.drafts === undefined ? app : <DraftStoreContext.Provider value={o.drafts}>{app}</DraftStoreContext.Provider>);
  await flush(10);
}
async function signIn(): Promise<void> {
  m!.click(m!.button('Imran'));
  const keys = m!.container.querySelector('.pin__keys')!;
  for (const d of '1234') m!.click([...keys.querySelectorAll('button')].find((b) => b.textContent === d));
  m!.click([...keys.querySelectorAll('button')].find((b) => b.textContent === 'Sign in'));
  await flush(10);
}
async function until(cond: () => boolean): Promise<void> {
  for (let i = 0; i < 40 && !cond(); i += 1) await flush();
}
const signedIn = () => m!.container.querySelector('header.top button.me') !== null;
const signInScreen = () => m!.text().includes('Who is signing in?');
const pins = (h: ReturnType<typeof hub>) => h.calls.filter((c) => c.path === '/auth/pin').length;
function put(handover: object): void {
  window.sessionStorage.setItem(HANDOVER, JSON.stringify(handover));
}

describe('[12 v1.6 D-21, R3-22] the D-18 reload keeps the sign-in (a one-time hand-over)', () => {
  it('the self-reload onto a new build: signed in after the reload, no PIN, the hub’s session read checked the token; the hand-over is gone', async () => {
    const build = { v: 'OLD' };
    const h = hub({ build });
    await load(h.fetch, { build: 'OLD' });
    expect(reloads).toBe(0);
    // the hub moved on while the page sat on the sign-in screen: the sign-in's build check reloads (nothing open)
    build.v = 'NEW';
    await signIn();
    await until(() => reloads > 0);
    expect(reloads).toBe(1);
    const kept = JSON.parse(window.sessionStorage.getItem(HANDOVER) ?? 'null') as { session_token: string; staff_id: string; device_id: string; expires_at: number } | null;
    expect(kept).toMatchObject({ session_token: 'SESS-1', staff_id: 'S-IMRAN', device_id: 'D-K1' });
    expect(kept!.expires_at).toBeGreaterThanOrEqual(NOW + 60_000);
    expect(kept!.expires_at).toBeLessThan(NOW + 70_000);
    expect(window.localStorage.getItem(HANDOVER)).toBeNull();
    const before = pins(h);
    const reads = h.calls.length;
    await load(h.fetch, { build: 'NEW' });
    expect(window.sessionStorage.getItem(HANDOVER)).toBeNull(); // one-time
    expect(signedIn()).toBe(true);
    expect(signInScreen()).toBe(false);
    expect(pins(h)).toBe(before);
    expect(h.calls.slice(reads).some((c) => c.path === '/queries/session' && c.token === 'SESS-1')).toBe(true);
    // gone after one load: the next reload signs out as any other
    await load(h.fetch, { build: 'NEW' });
    expect(signedIn()).toBe(false);
    expect(signInScreen()).toBe(true);
  });

  it('the banner’s Reload (a sheet open while stale) is a D-18 reload too: the sign-in is kept', async () => {
    const build = { v: 'OLD' };
    const h = hub({ build });
    await load(h.fetch, { build: 'OLD' });
    const sheet = document.createElement('div');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('data-test-sheet', '');
    document.body.appendChild(sheet);
    build.v = 'NEW';
    await signIn();
    await until(() => m!.text().includes('New version'));
    expect(reloads).toBe(0);
    m!.click(m!.button('Reload'));
    expect(reloads).toBe(1);
    expect(window.sessionStorage.getItem(HANDOVER)).not.toBeNull();
    sheet.remove();
    await load(h.fetch, { build: 'NEW' });
    expect(signedIn()).toBe(true);
  });

  it('an expired hand-over (more than 60 s) → the sign-in screen, never used, removed', async () => {
    const h = hub();
    put({ ...WHO, device_id: 'D-K1', expires_at: NOW - 1 });
    await load(h.fetch);
    expect(window.sessionStorage.getItem(HANDOVER)).toBeNull();
    expect(signedIn()).toBe(false);
    expect(signInScreen()).toBe(true);
    expect(h.calls.some((c) => c.token === 'SESS-1')).toBe(false);
  });

  it('a hand-over of another device → the sign-in screen, never used, removed', async () => {
    const h = hub();
    put({ ...WHO, device_id: 'D-OTHER', expires_at: NOW + 60_000 });
    await load(h.fetch);
    expect(window.sessionStorage.getItem(HANDOVER)).toBeNull();
    expect(signInScreen()).toBe(true);
    expect(h.calls.some((c) => c.token === 'SESS-1')).toBe(false);
  });

  it('the hub’s session read names another staff member → the sign-in screen', async () => {
    const h = hub({ session: () => 'other-staff' });
    put({ ...WHO, device_id: 'D-K1', expires_at: NOW + 60_000 });
    await load(h.fetch);
    expect(window.sessionStorage.getItem(HANDOVER)).toBeNull();
    expect(signedIn()).toBe(false);
    expect(signInScreen()).toBe(true);
  });

  it('the hub refuses the session (SESSION_EXPIRED) → the sign-in screen', async () => {
    const h = hub({ session: () => 'refused' });
    put({ ...WHO, device_id: 'D-K1', expires_at: NOW + 60_000 });
    await load(h.fetch);
    expect(window.sessionStorage.getItem(HANDOVER)).toBeNull();
    expect(signedIn()).toBe(false);
    expect(signInScreen()).toBe(true);
  });
});

// ⚠️ 12 v1.6 D-21 side 1 (DN-74): the cart a D-18 reload left is held at the page's start (02b DN-B83) and reopens at
// that person's next sign-in — the accepted hand-over is the proof the load was a D-18 reload; only if they have not
// acted since the sign-in, else it stays in Held. A kill, a plain reload or a restart (no hand-over) keeps it held, as
// QA25T-2 says (the floor's "1 held").
describe('[12 v1.6 D-21 side 1, 02a DN-74] a draft held by a D-18 reload reopens at that person’s next sign-in', () => {
  const LEFT: Draft = {
    draft_id: 'DR-TK1',
    device_id: 'D-K1',
    staff_id: 'S-IMRAN',
    order_type: 'takeaway',
    cart: { lines: [{ key: 'L1', item_id: 'I-CHAI', quantity: 2 }] },
    updated_at: NOW,
    held: false,
  } as unknown as Draft;
  const handedOver = () => put({ ...WHO, device_id: 'D-K1', expires_at: NOW + 60_000 });

  it('the D-18 reload’s hand-over signs Imran in with no tap since: the held cart is taken out of Held and its order screen opens', async () => {
    const backing = new Map<string, Draft>();
    const mem = createMemoryDraftStore(backing);
    await mem.put({ ...LEFT });
    handedOver();
    const h = hub();
    await load(h.fetch, { drafts: mem });
    await flush(10);
    expect(signedIn()).toBe(true);
    expect(window.location.hash).toBe('#/order/takeaway/DR-TK1');
    expect(backing.get('DR-TK1')).toMatchObject({ held: false, cart: { lines: [{ item_id: 'I-CHAI', quantity: 2 }] } });
  });

  it('no hand-over (a kill, a plain reload, a restart): the cart stays held at the PIN sign-in, the landing as before (QA25T-2)', async () => {
    const backing = new Map<string, Draft>();
    const mem = createMemoryDraftStore(backing);
    await mem.put({ ...LEFT });
    const h = hub();
    await load(h.fetch, { drafts: mem });
    expect(backing.get('DR-TK1')!.held).toBe(true); // held at the page's start, before anyone signs in
    await signIn();
    await flush(10);
    expect(signedIn()).toBe(true);
    expect(window.location.hash).not.toBe('#/order/takeaway/DR-TK1');
    expect(backing.get('DR-TK1')!.held).toBe(true);
  });

  it('the person acted first: it stays in Held, never moved', async () => {
    const backing = new Map<string, Draft>();
    const mem = createMemoryDraftStore(backing);
    await mem.put({ ...LEFT });
    handedOver();
    let answer: () => void = () => undefined;
    const gate = new Promise<void>((r) => (answer = r));
    const h = hub();
    const base = h.fetch.getMockImplementation()!;
    let reads = 0;
    // the hand-over's check answers; the sign-in's own session read (the landing) waits
    h.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/queries/session') && ++reads > 1) await gate;
      return base(url, init);
    });
    await load(h.fetch, { drafts: mem });
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    answer();
    await flush(12);
    expect(signedIn()).toBe(true);
    expect(window.location.hash).not.toBe('#/order/takeaway/DR-TK1');
    expect(backing.get('DR-TK1')!.held).toBe(true);
  });

  it('another person’s held cart does not open at this sign-in', async () => {
    const backing = new Map<string, Draft>();
    const mem = createMemoryDraftStore(backing);
    await mem.put({ ...LEFT, staff_id: 'S-ASAD' });
    handedOver();
    const h = hub();
    await load(h.fetch, { drafts: mem });
    await flush(10);
    expect(signedIn()).toBe(true);
    expect(window.location.hash).not.toBe('#/order/takeaway/DR-TK1');
    expect(backing.get('DR-TK1')!.held).toBe(true);
  });
});

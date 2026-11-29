import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOW } from '../../../test/alert-rows';
import { flush, mount, reply, type Mounted } from '../../../test/dom';
import type { SocketLike } from '../alerts/socket';
import { fakeTimers, recordingSink } from '../alerts/test-fakes';
import type { Device, PageMeta } from '../staff/api';
import { StaffApp } from '../staff/StaffApp';

// 02b-TK C2-1: the kiosk lands on #/takeaway, now the takeaway order screen; these tests are about the shell, so
// it is a probe
vi.mock('../staff/orders/takeaway/TakeawayHome', () => ({ TakeawayHome: () => <div data-probe="takeaway-home" /> }));

// 05 §8 "Cashier screen" (plan §3.1 task 34; brief §3.1.1 Entry): the staff nav's "Bills" (R5: shown with
// `take-payment`) and #/bills mount the cash desk (⚠️ 05 v1.0.43 DU-1); without the grant neither shows. Probes here.

// ⚠️ 05 v1.0.43 DU-1 (owner 2026-11-29 DESK-UI): #/bills mounts the cash desk (rail · bill · pay); a probe here.
vi.mock('../desk/DeskRoute', () => ({
  DeskRoute: () => <div data-probe="desk" />,
  useDeskCount: () => null,
}));
vi.mock('./BillScreen', async (orig) => ({
  ...(await orig<object>()),
  BillScreen: ({ billRef }: { billRef: unknown }) => <div data-probe="bill" data-ref={JSON.stringify(billRef)} />,
}));

// ⚠️ 05 v1.0.43 DU-20: #/shift mounts the shift route (the redrawn My shift, today's ShiftScreen for the rest)
vi.mock('../desk/shift/ShiftRoute', () => ({ ShiftRoute: ({ shiftId }: { shiftId?: string }) => <div data-probe="shift" data-id={shiftId ?? ''} /> }));
// ⚠️ 05 v1.0.43 DU-21, DU-22, DU-24: Manager tools draws the home; its screens are probes here (Today so far was
// Reports / X, Close the day was Day close)
vi.mock('../desk/manager/ManagerRoute', async (orig) => {
  const real = await orig<typeof import('../desk/manager/ManagerRoute')>();
  return {
    ManagerRoute: (p: Parameters<typeof real.ManagerRoute>[0]) =>
      p.screen === 'home' ? <real.ManagerRoute {...p} /> : <div data-probe={p.screen === 'today' ? 'reports' : p.screen === 'day-close' ? 'dayclose' : p.screen} />,
  };
});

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
const KIOSK: Device = { token: 'DEV-TOK', id: 'D-K1', type: 'cashier_kiosk' };

let PERMS: Record<string, unknown> = {};
const fetch = vi.fn(async (url: string, init?: RequestInit) => {
  const path = url.split('?')[0]!;
  switch (`${init?.method ?? 'GET'} ${path}`) {
    case 'GET /queries/staff-roster':
      return reply(200, { data: { staff: [{ staff_id: 'S-IMRAN', display_name: 'Imran', locked_until: null }], active_session: null } });
    case 'POST /auth/pin':
      return reply(200, { data: { session_token: 'SESS-1', session_id: 'X1', staff_id: 'S-IMRAN', display_name: 'Imran', role_ids: [], idle_ttl_ms: 600_000 } });
    case 'GET /queries/session':
      return reply(200, { data: { permissions: { ...PERMS } } });
    case 'GET /queries/alerts-inbox':
      return reply(200, { data: { alerts: [] }, meta: { next_cursor: null } });
    case 'GET /queries/branch-config':
      return reply(200, { data: { config_version: 1, snapshot_hash: 'h', snapshot: {}, hub_time: { now_ms: NOW, utc_offset_ms: 0 } } });
    case 'GET /queries/requests-to-answer':
      return reply(200, { data: { requests: [] } });
    default:
      return reply(404, { error: { code: 'NOT_FOUND', message: path, details: {} } });
  }
});

let m: Mounted;
beforeEach(() => {
  window.location.hash = '';
});
afterEach(() => m?.unmount());

async function signedIn(): Promise<void> {
  const sockets: FakeSocket[] = [];
  const timers = fakeTimers();
  m = mount();
  m.render(
    <StaffApp
      device={KIOSK}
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
  await flush();
  m.click(m.button('Imran'));
  const keys = m.container.querySelector('.pin__keys')!;
  for (const d of '1234') m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === d));
  m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === 'Sign in'));
  await flush(8);
  for (const s of sockets) s.frame({ type: 'catch_up', as_of_seq: 0, state: {} });
  await flush(4);
}

/** 05a C-1: the cash desk is a tab of the kiosk's screens (fallback profile: no `device` in the reply) */
async function openCashDesk(): Promise<void> {
  const tab = [...m.container.querySelectorAll('header.top nav.tabs-top a')].find((a) => a.textContent === 'Cash desk');
  m.click(tab);
  await flush(6);
}

async function atManager(label: string): Promise<void> {
  window.location.hash = '#/manager';
  await flush(6);
  m.click(m.button(label));
  await flush(6);
}

async function at(hash: string): Promise<Element | null> {
  window.location.hash = hash;
  await flush(6);
  return m.container.querySelector('[data-probe]');
}

describe('[05 §8 Cashier screen] Bills in the staff nav (R5)', () => {
  it('with take-payment: the Cash desk tab opens #/bills, which mounts the cash desk (05 v1.0.43 DU-1)', async () => {
    PERMS = { 'take-payment': { grant: 'allowed', scope: 'branch' } };
    await signedIn();
    await openCashDesk();
    expect(window.location.hash).toBe('#/bills');
    expect(m.container.querySelector('[data-probe]')?.getAttribute('data-probe')).toBe('desk');
  });

  it('without take-payment: no Bills button, and #/bills mounts no list', async () => {
    PERMS = {};
    await signedIn();
    expect(m.buttons().some((b) => b.getAttribute('aria-label') === 'Bills' || b.textContent === 'Bills')).toBe(false);
    expect(await at('#/bills')).toBeNull();
  });

  it('[task 35] #/bill?<ref> (01d deep links) mounts the bill screen with that ref; a bad ref mounts nothing', async () => {
    PERMS = { 'take-payment': { grant: 'allowed', scope: 'branch' } };
    await signedIn();
    await openCashDesk();
    const page = await at('#/bill?seating_id=S%207');
    expect(page?.getAttribute('data-probe')).toBe('bill');
    expect(page?.getAttribute('data-ref')).toBe(JSON.stringify({ seating_id: 'S 7' }));
    expect(await at('#/bill?bill_id=B1&order_id=O1')).toBeNull();
  });
});

describe('[05 §8 Shift; task 39] My shift in the staff nav (R5)', () => {
  it('with manage-own-shift: My shift (in the person menu, 02b-TK TK-SH02) opens #/shift, which mounts the shift screen', async () => {
    PERMS = { 'manage-own-shift': { grant: 'allowed', scope: 'branch' } };
    await signedIn();
    m.click(m.container.querySelector('header.top button.me'));
    m.click(m.button('My shift', m.container.querySelector('[role="menu"]')!));
    await flush(6);
    expect(window.location.hash).toBe('#/shift');
    expect(m.container.querySelector('[data-probe]')?.getAttribute('data-probe')).toBe('shift');
  });

  it('without manage-own-shift: no My shift button, and #/shift mounts nothing', async () => {
    PERMS = { 'take-payment': { grant: 'allowed', scope: 'branch' } };
    await signedIn();
    expect(m.buttons().some((b) => b.textContent === 'My shift')).toBe(false);
    expect(await at('#/shift')).toBeNull();
  });
});

describe('[05 §8 Reports; task 42] Reports in the staff nav (R5)', () => {
  it('with view-reports: the manager screen Today so far tool (05 v1.0.43 DU-22, was Reports) opens #/reports, which mounts the reports screen', async () => {
    PERMS = { 'view-reports': { grant: 'allowed', scope: 'branch' } };
    await signedIn();
    await atManager('Today so far');
    expect(window.location.hash).toBe('#/reports');
    expect(m.container.querySelector('[data-probe]')?.getAttribute('data-probe')).toBe('reports');
  });

  it('[02b v1.0.37 SH-3; build-shots A-17] Manager tools home fills the bar\'s context slot ("Manager tools")', async () => {
    PERMS = { 'view-reports': { grant: 'allowed', scope: 'branch' } };
    await signedIn();
    window.location.hash = '#/manager';
    await flush(10);
    expect(m.container.querySelector('header.top .tk-ctx b')?.textContent).toBe('Manager tools');
  });

  it('without view-reports: no Today so far tool, and #/reports mounts nothing', async () => {
    PERMS = { 'take-payment': { grant: 'allowed', scope: 'branch' } };
    await signedIn();
    expect(m.buttons().some((b) => (b.textContent ?? '').includes('Today so far'))).toBe(false);
    expect(await at('#/reports')).toBeNull();
  });
});

describe('[05 §8 Day close; task 41] Close day in the staff nav (R5)', () => {
  it('with close-business-day: the manager screen Close the day… button (05 v1.0.43 DU-21) opens #/day-close, which mounts the day-close screen', async () => {
    PERMS = { 'close-business-day': { grant: 'allowed', scope: 'branch' } };
    await signedIn();
    await atManager('Close the day…');
    expect(window.location.hash).toBe('#/day-close');
    expect(m.container.querySelector('[data-probe]')?.getAttribute('data-probe')).toBe('dayclose');
  });

  it('without close-business-day: no Close the day… button, and #/day-close mounts nothing', async () => {
    PERMS = { 'take-payment': { grant: 'allowed', scope: 'branch' } };
    await signedIn();
    expect(m.buttons().some((b) => b.textContent === 'Close the day…')).toBe(false);
    expect(await at('#/day-close')).toBeNull();
  });

  it('[review M2] #/shift?shift_id=… also opens with close-shift-for-others alone', async () => {
    PERMS = { 'close-business-day': { grant: 'allowed', scope: 'branch' }, 'close-shift-for-others': { grant: 'allowed', scope: 'branch' } };
    await signedIn();
    expect((await at('#/shift?shift_id=SH7'))?.getAttribute('data-id')).toBe('SH7');
    expect(await at('#/shift')).toBeNull();
  });

  it('[Close this shift] #/shift?shift_id=… mounts the shift screen of that shift', async () => {
    PERMS = { 'manage-own-shift': { grant: 'allowed', scope: 'branch' } };
    await signedIn();
    const page = await at('#/shift?shift_id=SH7');
    expect(page?.getAttribute('data-probe')).toBe('shift');
    expect(page?.getAttribute('data-id')).toBe('SH7');
  });
});


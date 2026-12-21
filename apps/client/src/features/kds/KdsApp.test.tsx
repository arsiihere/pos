import 'fake-indexeddb/auto';
import type { LineDetail } from '@pos/domain';
import type { KdsStationBody } from '@pos/events';
import { act, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readDeviceKey } from '../../api/hub-admin';
import { createHubClock } from '../../app/hub-clock';
import { flush, mount, reply, type Mounted } from '../../../test/dom';
import type { SocketLike } from '../alerts/socket';
import { fakeTimers, recordingSink, type FakeTimers } from '../alerts/test-fakes';
import { registerPrintSlots, type PrintTransport } from '../print/register';
import { KdsApp } from './KdsApp';

// #202 K-3 / K-4: the test reads the transport the app hands to the print slots (the real registration still runs)
vi.mock('../print/register', async (original) => {
  const actual = await original<typeof import('../print/register')>();
  return { ...actual, registerPrintSlots: vi.fn(actual.registerPrintSlots) };
});
const lastTransport = (): PrintTransport => {
  const withTransport = vi.mocked(registerPrintSlots).mock.calls.map((c) => c[0]).filter((x): x is PrintTransport => x !== undefined);
  return withTransport[withTransport.length - 1]!;
};

// IR-15: every ULID minted on this page (03c's reprinter and the station api both use app/ulid), so a test can tell
// whose id an envelope carries
const ulids = vi.hoisted(() => ({ minted: [] as string[] }));
vi.mock('../../app/ulid', () => ({
  newUlid: () => {
    const id = `ULID-${ulids.minted.length + 1}`;
    ulids.minted.push(id);
    return id;
  },
}));
import type { KdsPage } from './session';

// 03b v1.0.8 §8 (Q-42), §3.3, #72; 00 v1.9.2 §8.2, §8.4, M53 (K1): the /kds/ shell — station session, the device-key
// rules, the socket states. The pairing store is a real (fake-indexeddb) `pos-device`, so wipes and keeps are proven.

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
  open(): void {
    this.readyState = 1;
    act(() => this.onopen?.({}));
  }
  frame(obj: unknown): void {
    this.readyState = 1;
    act(() => this.onmessage?.({ data: JSON.stringify(obj) }));
  }
  drop(code: number, reason = ''): void {
    this.readyState = 3;
    act(() => this.onclose?.({ code, reason }));
  }
}

const ST = 'ST-TANDOOR';
const PAGE: KdsPage = {
  meta: { tenantId: 'TEN-1', branchId: 'BR-1', branchName: 'Gulberg', hubNowMs: 1_000_000, utcOffsetMs: 0 },
  clock: createHubClock({ now_ms: 1_000_000, utc_offset_ms: 0 }, () => 0),
};

function detail(id: string): LineDetail {
  return {
    order_item_id: id,
    order_id: `O-${id}`,
    station_id: ST,
    point_id: 'P1',
    identifier: { kind: 'table', label: `T-${id}` },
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
    cook_ms: 120_000,
    prep_ms: 0,
    from_stock: false,
    placed_by_name: null,
  };
}

function catchUp(ids: string[]) {
  const body: KdsStationBody = {
    station_id: ST,
    day_open: true,
    sound_volume: 70,
    has_printer: true,
    lanes: { lanes_on: 1, lane_count: 1 },
    now: ids.map((id) => ({ ...detail(id), stage: 'cooking', fired_at: 900_000, started_at: 950_000, mark: null, done_undone: false })),
    details: [],
  };
  return { type: 'catch_up', as_of_seq: 3, state: { kds_station: body } };
}

function putDeviceKeys(keys: Record<string, string>): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('pos-device', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('device');
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('device', 'readwrite');
      for (const [k, v] of Object.entries(keys)) tx.objectStore('device').put(v, k);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
    request.onerror = () => reject(request.error);
  });
}

const PAIRED = { token: 'DEV-KDS', device_id: 'D-K1', device_type: 'kds' };
const SESSION = (n = 1) => reply(200, { data: { session_token: `SS-${n}`, session_id: `SID-${n}`, station_id: ST } });
const CONFIG = () =>
  reply(200, {
    data: {
      config_version: 1,
      snapshot_hash: 'h',
      snapshot: { stations: [{ station_id: ST, name: 'Tandoor', completion_mode: 'single_tap', station_type: 'slot', is_archived: false }] },
      hub_time: { now_ms: 1_000_000, utc_offset_ms: 0 },
    },
  });
const ERR = (status: number, code: string) => reply(status, { error: { code, message: 'x' } });

let m: Mounted;
let sockets: FakeSocket[];
let timers: FakeTimers;
let goes: string[];
beforeEach(async () => {
  vi.mocked(registerPrintSlots).mockClear();
  sockets = [];
  goes = [];
  timers = fakeTimers();
  await putDeviceKeys(PAIRED);
});
afterEach(async () => {
  m?.unmount();
  await new Promise<void>((resolve) => {
    const r = indexedDB.deleteDatabase('pos-device');
    r.onsuccess = () => resolve();
    r.onerror = () => resolve();
  });
});

/** replies to POST /auth/station in order (the last one repeats) */
function start(replies: Array<() => Response | Promise<Response>>, o: { page?: KdsPage | null; strict?: boolean } = {}) {
  const queue = [...replies];
  /** POST /auth/station only (the returned spy) */
  const auth = vi.fn(async (url: string) => {
    expect(url).toBe('/auth/station');
    const next = queue.length > 1 ? queue.shift()! : queue[0]!;
    return next();
  });
  // K4: the live screen reads branch-config on open and on each catch-up
  const fetch = async (url: string) => (url === '/queries/branch-config' ? CONFIG() : auth(url));
  m = mount();
  const app = (
    <KdsApp
      page={o.page === undefined ? PAGE : o.page}
      fetch={fetch}
      timers={timers}
      sink={recordingSink(timers)}
      createSocket={() => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      }}
      go={(p) => goes.push(p)}
    />
  );
  m.render(o.strict === true ? <StrictMode>{app}</StrictMode> : app);
  return auth;
}

async function settle(): Promise<void> {
  await flush(12);
}

describe('[00 §8.4] device keys', () => {
  it('[00 §8.4] 401 DEVICE_TOKEN_INVALID, 403 DEVICE_REVOKED and WS 4403 wipe the device keys → /pair; 403 DEVICE_TYPE_NOT_ALLOWED keeps them and shows "This device isn\'t a kitchen screen" with a /staff/ link', async () => {
    // 401 on /auth/station
    start([() => ERR(401, 'DEVICE_TOKEN_INVALID')]);
    await settle();
    expect(await readDeviceKey('token')).toBeNull();
    expect(await readDeviceKey('device_id')).toBeNull();
    expect(await readDeviceKey('device_type')).toBeNull();
    expect(m.text()).toContain('This screen must be paired again');
    m.click(m.button('Show pairing code'));
    expect(goes).toEqual(['/pair']);
    m.unmount();

    // 403 DEVICE_REVOKED on /auth/station
    await putDeviceKeys(PAIRED);
    start([() => ERR(403, 'DEVICE_REVOKED')]);
    await settle();
    expect(await readDeviceKey('token')).toBeNull();
    expect(m.text()).toContain('This screen must be paired again');
    m.unmount();

    // revoked kds token while live: DeviceRevoked on the socket, then WS close 4403 → wipe → /pair (00 §6.14)
    await putDeviceKeys(PAIRED);
    goes = [];
    const live = start([() => SESSION()]);
    await settle();
    sockets[0]!.frame(catchUp(['A']));
    sockets[0]!.frame({ type: 'event', seq: 9, event: { event_id: 'E9', event_type: 'DeviceRevoked', schema_version: 1, payload: { device_id: 'D-K1' } } });
    sockets[0]!.drop(4403);
    await settle();
    expect(await readDeviceKey('token')).toBeNull();
    expect(await readDeviceKey('device_type')).toBeNull();
    expect(m.text()).toContain('This screen must be paired again');
    m.click(m.button('Show pairing code'));
    expect(goes).toEqual(['/pair']);
    timers.advance(10_000);
    expect(sockets).toHaveLength(1); // no reconnect
    expect(live).toHaveBeenCalledTimes(1);
    m.unmount();

    // 403 DEVICE_TYPE_NOT_ALLOWED: the keys stay
    await putDeviceKeys({ ...PAIRED, device_type: 'tablet' });
    sockets = [];
    start([() => ERR(403, 'DEVICE_TYPE_NOT_ALLOWED')]);
    await settle();
    expect(await readDeviceKey('token')).toBe('DEV-KDS');
    expect(await readDeviceKey('device_id')).toBe('D-K1');
    expect(m.text()).toContain("This device isn't a kitchen screen");
    const link = m.container.querySelector<HTMLAnchorElement>('a[href="/staff/"]');
    expect(link?.textContent).toContain('Open the staff screen');
    expect(sockets).toHaveLength(0);
  });

  it('[00 §8.4] a network failure on /auth/station keeps the stored kds token; the call is tried again and the screen opens', async () => {
    const fetch = start([() => Promise.reject(new TypeError('Failed to fetch')), () => ERR(500, 'INTERNAL_ERROR'), () => SESSION()]);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await readDeviceKey('token')).toBe('DEV-KDS');
    expect(await readDeviceKey('device_type')).toBe('kds');
    expect(m.text()).toContain("Can't reach the hub — retrying…");
    expect(sockets).toHaveLength(0);
    timers.advance(500);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await readDeviceKey('token')).toBe('DEV-KDS');
    expect(m.text()).toContain("Can't reach the hub — retrying…"); // a 5xx is the same
    timers.advance(1_000);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sockets).toHaveLength(1);
    sockets[0]!.open();
    expect(sockets[0]!.sent[0]).toEqual({ type: 'auth', device_token: 'DEV-KDS', session_token: 'SS-1' });
  });

  it('[00 §8.4] WS 4403 without DeviceRevoked (guest network before auth) keeps the keys: /auth/station answers GUEST_NETWORK_FORBIDDEN → "Connect to the staff Wi-Fi", tried again until it opens', async () => {
    const fetch = start([() => SESSION(1), () => ERR(403, 'GUEST_NETWORK_FORBIDDEN'), () => SESSION(2)]);
    await settle();
    sockets[0]!.frame(catchUp(['A']));
    sockets[0]!.drop(4403);
    await settle();
    // re-sign-in through the same backoff (never at once, never a loop)
    expect(fetch).toHaveBeenCalledTimes(1);
    timers.advance(500);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await readDeviceKey('token')).toBe('DEV-KDS');
    expect(await readDeviceKey('device_id')).toBe('D-K1');
    expect(await readDeviceKey('device_type')).toBe('kds');
    expect(m.text()).toContain('Connect to the staff Wi-Fi');
    expect(m.text()).not.toContain('paired again');
    timers.advance(1_000);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sockets).toHaveLength(2);
  });

  it('[00 §8.4] /auth/station codes: 426 update, HOST_NOT_ALLOWED, HUB_NOT_PROVISIONED (opens by itself), another 4xx its errors.<code> with Try again; the keys stay', async () => {
    let fetch = start([() => ERR(426, 'CLIENT_UPGRADE_REQUIRED')]);
    await settle();
    expect(m.text()).toContain('Update the app');
    m.button('Reload');
    timers.advance(10_000);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
    m.unmount();

    fetch = start([() => ERR(403, 'HOST_NOT_ALLOWED')]);
    await settle();
    expect(m.text()).toContain('Open the hub by its address');
    timers.advance(10_000);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
    m.unmount();

    fetch = start([() => ERR(409, 'HUB_NOT_PROVISIONED'), () => SESSION()]);
    await settle();
    expect(m.text()).toContain('The hub is being set up');
    timers.advance(500);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sockets).toHaveLength(1);
    m.unmount();

    fetch = start([() => ERR(400, 'VALIDATION_FAILED'), () => SESSION(2)]);
    await settle();
    expect(m.text()).not.toContain("Can't reach the hub");
    expect(m.text()).toContain('Try again');
    timers.advance(10_000);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
    m.click(m.button('Try again'));
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sockets).toHaveLength(2);
    expect(await readDeviceKey('token')).toBe('DEV-KDS');
  });

  it('[00 §8.4] SERVICE_UNAVAILABLE retries once after retry_after_ms, then "Hub busy, try again"', async () => {
    const busy = () => reply(503, { error: { code: 'SERVICE_UNAVAILABLE', message: 'x', details: { retry_after_ms: 1_500 } } });
    const fetch = start([busy, busy, () => SESSION()]);
    await settle();
    expect(m.text()).not.toContain('Hub busy');
    timers.advance(1_499);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
    timers.advance(1);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(m.text()).toContain('Hub busy, try again.');
    timers.advance(60_000);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
    m.click(m.button('Try again'));
    await settle();
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sockets).toHaveLength(1);
  });

  it('[00 §8.4] the pairing store cannot be read → nothing wiped, read again after the backoff', async () => {
    let reads = 0;
    const readKey = vi.fn(async (key: string) => {
      reads += 1;
      if (reads === 1) throw new Error('IDB broken');
      return readDeviceKey(key);
    });
    const fetch = vi.fn(async (url: string) => (url === '/auth/station' ? SESSION() : CONFIG()));
    m = mount();
    m.render(<KdsApp page={PAGE} fetch={fetch} timers={timers} sink={recordingSink(timers)} readKey={readKey} createSocket={() => new FakeSocket()} />);
    await settle();
    expect(fetch).not.toHaveBeenCalled();
    timers.advance(500);
    await settle();
    expect(fetch.mock.calls.filter(([url]) => url === '/auth/station')).toHaveLength(1);
    expect(await readDeviceKey('token')).toBe('DEV-KDS');
  });

  it('[03b §8] page meta missing with a stored token → a reload message, never "pair again" (/pair would send it straight back)', async () => {
    const fetch = start([() => SESSION()], { page: null });
    await settle();
    expect(fetch).not.toHaveBeenCalled();
    expect(m.text()).toContain("This page didn't load right");
    expect(m.text()).not.toContain('paired again');
    expect(await readDeviceKey('token')).toBe('DEV-KDS');
  });

  it('[00 §8.4] no stored token → pair again, nothing sent', async () => {
    await new Promise<void>((resolve) => {
      const r = indexedDB.deleteDatabase('pos-device');
      r.onsuccess = () => resolve();
    });
    const fetch = start([() => SESSION()]);
    await settle();
    expect(fetch).not.toHaveBeenCalled();
    expect(m.text()).toContain('This screen must be paired again');
  });
});

describe('[03b §8] station socket', () => {
  it('[03b §8] WS close 4401 with REPLACED_REASON → "Open in another window", no reconnect loop (M53)', async () => {
    // 00 §6.11: the hub closes a replaced station socket 4401 with close reason `replaced`
    const fetch = start([() => SESSION(1), () => SESSION(2)]);
    await settle();
    sockets[0]!.frame(catchUp(['A']));
    sockets[0]!.drop(4401, 'replaced');
    await settle();
    expect(m.text()).toContain('This screen is open in another window');
    timers.advance(60_000);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1); // no /auth/station of its own
    expect(sockets).toHaveLength(1); // no reconnect
    m.click(m.button('Use this window'));
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sockets).toHaveLength(2);
    sockets[1]!.open();
    expect(sockets[1]!.sent[0]).toEqual({ type: 'auth', device_token: 'DEV-KDS', session_token: 'SS-2' });
  });

  it('[00 v1.11 §6.21, §8.4; Q-70] offline while replaced: the reconnect auth closes 4401 `replaced` → "Open in another window", no /auth/station of its own', async () => {
    const fetch = start([() => SESSION(1), () => SESSION(2)]);
    await settle();
    sockets[0]!.frame(catchUp(['A']));
    sockets[0]!.drop(1006); // offline; meanwhile a newer window takes the station session
    await settle();
    timers.advance(5_000);
    await settle();
    expect(sockets).toHaveLength(2);
    sockets[1]!.open();
    expect(sockets[1]!.sent[0]).toEqual({ type: 'auth', device_token: 'DEV-KDS', session_token: 'SS-1' });
    sockets[1]!.drop(4401, 'replaced'); // the hub answers the auth: this session was replaced
    await settle();
    expect(m.text()).toContain('This screen is open in another window');
    timers.advance(60_000);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1); // never takes the session back by itself
    expect(sockets).toHaveLength(2);
    m.click(m.button('Use this window'));
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('[00 §8.4] another 4401 (the session ended) → a new station session after the backoff; repeated closes never loop', async () => {
    const fetch = start([() => SESSION(1), () => SESSION(2), () => SESSION(3), () => SESSION(4)]);
    await settle();
    sockets[0]!.frame(catchUp(['A']));
    sockets[0]!.drop(4401, 'logout');
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
    timers.advance(500);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sockets).toHaveLength(2);
    // the new socket closes 4401 before it ever came up: the next try waits longer (1 s), then 2 s
    sockets[1]!.drop(4401, '');
    await settle();
    timers.advance(999);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
    timers.advance(1);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(3);
    sockets[2]!.drop(4401, '');
    await settle();
    timers.advance(1_999);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(3);
    timers.advance(1);
    await settle();
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('[03b §8] StrictMode: one POST /auth/station and one socket auth', async () => {
    const fetch = start([() => SESSION(1), () => SESSION(2)], { strict: true });
    await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
    for (const s of sockets) if (s.onopen !== null) s.open();
    const auths = sockets.flatMap((s) => s.sent.filter((f) => f['type'] === 'auth'));
    expect(auths).toEqual([{ type: 'auth', device_token: 'DEV-KDS', session_token: 'SS-1' }]);
  });

  it('[03b #72] socket down → Reconnecting banner, every tap disabled, rows stay', async () => {
    // IR-15: the Reprint on each row is 03c's, registered by KdsApp with the station transport (has_printer true)
    {
      start([() => SESSION()]);
      await settle();
      // 03b-F02: the skeleton until the first catch-up
      expect(m.container.querySelectorAll('.kl.s-ph')).toHaveLength(3);
      sockets[0]!.frame(catchUp(['A', 'B']));
      expect(m.text()).toContain('Live');
      expect(m.text()).toContain('T-A');
      expect(m.text()).toContain('T-B');
      expect(m.buttons().filter((b) => b.textContent === 'Reprint').every((b) => !(b as HTMLButtonElement).disabled)).toBe(true);

      sockets[0]!.drop(1006);
      expect(m.text()).toContain('Reconnecting… buttons are off until the hub is back');
      expect(m.text()).toContain('T-A');
      expect(m.text()).toContain('T-B');
      const buttons = m.container.querySelectorAll<HTMLButtonElement>('main button');
      expect(buttons.length).toBe(6); // Done + Reprint on each row (K3 stage buttons), Give me more; ⚠️ 03b v1.0.40 KQ23-15: Tidy (off: nothing to tidy)
      for (const b of buttons) expect(b.disabled).toBe(true);
      expect(m.container.querySelectorAll('.kl.s-off')).toHaveLength(2);

      // it comes back by itself; the catch-up replaces the rows
      timers.advance(500);
      expect(sockets).toHaveLength(2);
      sockets[1]!.frame(catchUp(['B']));
      expect(m.text()).not.toContain('Reconnecting…');
      expect(m.text()).not.toContain('T-A');
      for (const b of m.container.querySelectorAll<HTMLButtonElement>('main button')) expect(b.disabled).toBe(false);
    }
  });

  it('[03c §3.5 IR-15] Reprint on a KDS row runs ReprintTicket on the station session with 03c\'s command_id; a retry after a lost reply carries the same id (prints once)', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const heads: Array<Record<string, string>> = [];
    let lose = true;
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/auth/station') return SESSION();
      if (url === '/queries/branch-config') return CONFIG();
      expect(url).toBe('/commands/reprint-ticket');
      bodies.push(JSON.parse(init!.body as string) as Record<string, unknown>);
      heads.push(init!.headers as Record<string, string>);
      if (lose) throw new TypeError('down');
      return reply(200, { data: { command_id: 'x', event_ids: [], result: { ticket_ids: ['TK1'], skipped: [] } } });
    });
    m = mount();
    m.render(<KdsApp page={PAGE} fetch={fetch} timers={timers} sink={recordingSink(timers)} createSocket={() => { const s = new FakeSocket(); sockets.push(s); return s; }} />);
    await settle();
    sockets[0]!.frame(catchUp(['A']));
    const row = () => m.container.querySelector('[data-id="A"]')!;
    const before = ulids.minted.length;
    m.click(m.button('Reprint', row()));
    await settle();
    expect(bodies).toHaveLength(1);
    // the id is the one 03c minted (exactly one new ULID: the station api minted none of its own)
    expect(ulids.minted.length).toBe(before + 1);
    expect(bodies[0]!['command_id']).toBe(ulids.minted[before]);
    expect(bodies[0]).toMatchObject({ command_type: 'ReprintTicket', payload: { order_id: 'O-A' }, actor_id: null, device_id: 'D-K1' });
    expect(heads[0]).toMatchObject({ Authorization: 'Bearer DEV-KDS', 'X-Session-Token': 'SS-1' });
    expect(row().querySelector('.kl__msg')).not.toBeNull(); // the lost reply: the row's own error line
    lose = false;
    m.click(m.button('Reprint', row()));
    await settle();
    expect(bodies).toHaveLength(2);
    expect(bodies[1]!['command_id']).toBe(bodies[0]!['command_id']);
    expect(ulids.minted.length).toBe(before + 1);
    expect(row().querySelector('.kl__msg')?.textContent).toContain('Reprinting 1 ticket');
    // answered: the next tap is a new reprint with a new id
    m.click(m.button('Reprint', row()));
    await settle();
    expect(bodies[2]!['command_id']).not.toBe(bodies[0]!['command_id']);
  });

  it('[03c §3.5 IR-15] the open command_id survives a new station session: lost reply → 4401 → new session → Reprint resends the same id', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    let lose = true;
    let n = 0;
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/auth/station') return SESSION((n += 1));
      if (url === '/queries/branch-config') return CONFIG();
      bodies.push({ ...(JSON.parse(init!.body as string) as Record<string, unknown>), session: (init!.headers as Record<string, string>)['X-Session-Token'] });
      if (lose) throw new TypeError('down');
      return reply(200, { data: { command_id: 'x', event_ids: [], result: { ticket_ids: ['TK1'], skipped: [] } } });
    });
    m = mount();
    m.render(<KdsApp page={PAGE} fetch={fetch} timers={timers} sink={recordingSink(timers)} createSocket={() => { const s = new FakeSocket(); sockets.push(s); return s; }} />);
    await settle();
    sockets[0]!.frame(catchUp(['A']));
    m.click(m.button('Reprint', m.container.querySelector('[data-id="A"]')!));
    await settle();
    expect(bodies).toHaveLength(1);
    // the hub restarts: the session ends, the screen signs in again (after the backoff) and catches up
    sockets[0]!.drop(4401, 'logout');
    await settle();
    expect(m.buttons().some((b) => b.textContent === 'Reprint')).toBe(false);
    timers.advance(500);
    await settle();
    expect(sockets).toHaveLength(2);
    sockets[1]!.frame(catchUp(['A']));
    lose = false;
    m.click(m.button('Reprint', m.container.querySelector('[data-id="A"]')!));
    await settle();
    expect(bodies).toHaveLength(2);
    expect(bodies[1]!['session']).toBe('SS-2');
    expect(bodies[1]!['command_id']).toBe(bodies[0]!['command_id']);
    // answered: the next tap gets a new id
    m.click(m.button('Reprint', m.container.querySelector('[data-id="A"]')!));
    await settle();
    expect(bodies[2]!['command_id']).not.toBe(bodies[0]!['command_id']);
  });
  it('[03c §3.5 IR-15; #202 K-4] canReprint follows the live station session; with none, command answers network and sends nothing', async () => {
    const sent: string[] = [];
    let n = 0;
    const fetch = vi.fn(async (url: string) => {
      if (url === '/auth/station') return SESSION((n += 1));
      if (url === '/queries/branch-config') return CONFIG();
      sent.push(url);
      return reply(200, { data: { command_id: 'x', event_ids: [], result: { ticket_ids: ['TK1'], skipped: [] } } });
    });
    m = mount();
    m.render(<KdsApp page={PAGE} fetch={fetch} timers={timers} sink={recordingSink(timers)} createSocket={() => { const s = new FakeSocket(); sockets.push(s); return s; }} />);
    // before the first session answers: none live
    expect(lastTransport().canReprint()).toBe(false);
    expect(await lastTransport().command('ReprintTicket', { order_id: 'O-A' }, 'C1')).toEqual({ ok: false, error: { kind: 'network' } });
    await settle();
    sockets[0]!.frame(catchUp(['A']));
    expect(lastTransport().canReprint()).toBe(true);
    // the session ends (4401): none live again, the command is not sent
    sockets[0]!.drop(4401, 'logout');
    await settle();
    expect(lastTransport().canReprint()).toBe(false);
    expect(await lastTransport().command('ReprintTicket', { order_id: 'O-A' }, 'C1')).toEqual({ ok: false, error: { kind: 'network' } });
    expect(sent).toEqual([]);
    // a new session: live again, and the command goes out on it
    timers.advance(500);
    await settle();
    sockets[1]!.frame(catchUp(['A']));
    expect(lastTransport().canReprint()).toBe(true);
    expect((await lastTransport().command('ReprintTicket', { order_id: 'O-A' }, 'C1')).ok).toBe(true);
    expect(sent).toEqual(['/commands/reprint-ticket']);
  });

  it('[03c §3.10; #202 K-3] orderTickets on the station transport is a fixed refusal: the staff-only query is never called', async () => {
    const urls: string[] = [];
    const fetch = vi.fn(async (url: string) => {
      urls.push(url);
      if (url === '/auth/station') return SESSION();
      if (url === '/queries/branch-config') return CONFIG();
      return reply(200, { data: { tickets: [] } });
    });
    m = mount();
    m.render(<KdsApp page={PAGE} fetch={fetch} timers={timers} sink={recordingSink(timers)} createSocket={() => { const s = new FakeSocket(); sockets.push(s); return s; }} />);
    await settle();
    sockets[0]!.frame(catchUp(['A']));
    expect(await lastTransport().orderTickets('O-A')).toEqual({ ok: false, error: { kind: 'api', status: 403, code: 'PERMISSION_DENIED', details: { session_kind: 'station' } } });
    expect(urls.some((u) => u.startsWith('/queries/order-tickets'))).toBe(false);
  });
});

// dl h5 — 01d v1.3.2 §3.13 Scope ("The KDS (`/kds/`) is out of scope: it never reads `target`"), story AC 5 ("never on
// the KDS"). A station socket's alert carrying a deep-link `target` renders exactly as the same alert without one: the
// same lock line, no tap handler, no navigation, no glow, and tapping the line does nothing.
describe('[01d §3.13 Scope; story AC5] the KDS ignores target', () => {
  const view = (alert_id: string, target?: unknown) => ({
    alert_id,
    kind: 'ready_to_serve',
    family: 'action',
    step: 0,
    escalation: false,
    set: 'recipient',
    for_staff_id: null,
    lock: { kind_label_key: 'alert.ready_to_serve.lock', table_code: '12', point_code: 'Pass', requester_name: null },
    raised_at: 1_000_000,
    ...(target === undefined ? {} : { target }),
  });

  it('[01d §3.13 Scope; story AC5] an alert frame with a target renders the same lock line as one without; no navigation, no glow, no tap handler', async () => {
    window.location.hash = '#/kds-start';
    start([() => SESSION()]);
    await settle();
    sockets[0]!.frame(catchUp(['A']));
    sockets[0]!.frame({ type: 'alert', alert: view('AL-PLAIN') });
    sockets[0]!.frame({ type: 'alert', alert: view('AL-LINKED', { type: 'order', order_id: 'O-A' }) });
    sockets[0]!.frame({ type: 'alert', alert: view('AL-TABLE', { type: 'table', table_id: 'T12', seating_id: 'S12' }) });
    sockets[0]!.frame({ type: 'alert', alert: view('AL-UNKNOWN', { type: 'station', station_id: ST }) });
    await settle();

    const lines = [...m.container.querySelectorAll<HTMLElement>('.lockp__r.lockp__r--kds')];
    expect(lines).toHaveLength(4);
    // exactly as before: every linked line has the plain line's markup
    for (const line of lines.slice(1)) expect(line.outerHTML).toBe(lines[0]!.outerHTML);
    // no tap handler: nothing focusable or clickable on a lock line, no data attribute naming a place
    for (const line of lines) {
      expect(line.querySelector('button, a, [role="button"], [tabindex]')).toBeNull();
      expect(line.hasAttribute('tabindex')).toBe(false);
      expect(line.outerHTML).not.toMatch(/data-(order|table|seating|zone-item|focus)|O-A|S12/);
    }
    for (const line of lines) act(() => line.click());
    timers.advance(3_000);
    await settle();
    // no navigation, no glow, the lines still there
    expect(window.location.hash).toBe('#/kds-start');
    expect(goes).toEqual([]);
    expect(m.container.querySelector('.pos-glow')).toBeNull();
    expect(document.querySelector('.pos-glow')).toBeNull();
    expect(m.container.querySelectorAll('.lockp__r.lockp__r--kds')).toHaveLength(4);
    window.location.hash = '';
  });
});

// BUG-14 (03b v1.0.16 §3.2, §3.3, §6.4; 03a §6.1 pullEarly): Give me more pulls the next line from Next; the hub answers
// { pulled } and sends the commit's `station_plan` (the line gone from the plan) and then its FireDispatched
// { reason: 'pulled' } — the line enters Now live, at the end, with no reload.
describe('[03b §3.2, §3.3, §6.4] Give me more, live', () => {
  const plan = (ids: string[]) => ({ type: 'station_plan', station_id: ST, as_of_seq: 8, lines: ids.map((id) => ({ order_item_id: id, order_id: `O-${id}`, fire_ms: 1_200_000, deadline_ms: 1_300_000, mark: null, frozen: true, load_id: null })) });

  it('[BUG-14] the pulled line leaves Next and shows in Now without a reload', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url === '/auth/station') return SESSION();
      if (url === '/queries/branch-config') return CONFIG();
      expect(url).toBe('/commands/give-me-more');
      return reply(200, { data: { command_id: 'x', event_ids: ['E8'], result: { pulled: ['B'] } } });
    });
    m = mount();
    m.render(<KdsApp page={PAGE} fetch={fetch} timers={timers} sink={recordingSink(timers)} createSocket={() => { const s = new FakeSocket(); sockets.push(s); return s; }} />);
    await settle();
    const first = catchUp(['A']);
    sockets[0]!.frame({ ...first, state: { ...first.state, kds_station: { ...first.state.kds_station, details: [detail('B'), detail('C')] }, station_plan: [plan(['B', 'C'])] } });
    await settle();
    const now = () => [...m.container.querySelectorAll<HTMLElement>('section.ksec [data-id]')].map((e) => e.getAttribute('data-id'));
    const next = () => [...m.container.querySelectorAll<HTMLElement>('.knx [data-id]')].map((e) => e.getAttribute('data-id'));
    expect([now(), next()]).toEqual([['A'], ['B', 'C']]);
    m.click(m.button('Give me more'));
    await settle();
    // the commit's frames, in the hub's order (after-commit station_plan, then the event)
    sockets[0]!.frame(plan(['C']));
    sockets[0]!.frame({ type: 'event', seq: 8, event: { event_id: 'E8', event_type: 'FireDispatched', schema_version: 1, payload: { station_id: ST, order_item_ids: ['B'], load_id: null, due_at: 1_200_000, reason: 'pulled' } } });
    await settle();
    expect([now(), next()]).toEqual([['A', 'B'], ['C']]);
    expect(m.text()).toContain('T-B');
  });
});

// ⚠️ 12 v1.6 (QA, owner D-18 2026-12-21; QA R3-22 MAJOR): a kitchen screen left open across a hub restart onto a new
// build reloads as soon as nothing is mid-action. /kds/ has no build meta (05b H-1): its own build is the first
// `staff_build` /health names after load.
describe('[12 v1.6 D-18] new version on the kitchen screen', () => {
  function live(o: { build: { v: string }; command?: (url: string) => Promise<Response> }) {
    const commands: string[] = [];
    let reloads = 0;
    const fetch = vi.fn(async (url: string) => {
      if (url === '/auth/station') return SESSION();
      if (url === '/queries/branch-config') return CONFIG();
      if (url === '/health') return reply(200, { data: { status: 'ready', staff_build: o.build.v } });
      commands.push(url);
      return o.command?.(url) ?? reply(200, { data: { command_id: 'x', event_ids: [], result: {} } });
    });
    m = mount();
    m.render(<KdsApp page={PAGE} fetch={fetch} timers={timers} sink={recordingSink(timers)} checkBuild reload={() => void (reloads += 1)} createSocket={() => { const s = new FakeSocket(); sockets.push(s); return s; }} />);
    return { fetch, commands, reloads: () => reloads };
  }

  it('same build across a reconnect → nothing; a new build after a reconnect, nothing mid-action → reloads at once', async () => {
    const build = { v: 'OLD' };
    const k = live({ build });
    await settle();
    sockets[0]!.frame(catchUp(['A']));
    await settle();
    sockets[0]!.drop(1006);
    timers.advance(5_000);
    await settle();
    sockets.at(-1)!.frame(catchUp(['A']));
    await settle();
    expect(k.reloads()).toBe(0);
    build.v = 'NEW';
    sockets.at(-1)!.drop(1006);
    timers.advance(5_000);
    await settle();
    sockets.at(-1)!.frame(catchUp(['A']));
    await settle();
    expect(k.reloads()).toBe(1);
  });

  it('a dialog open → the banner with Reload, and a tap is refused on the screen ("Reload first"), never sent; closed → reloads within 2 s', async () => {
    const build = { v: 'OLD' };
    const k = live({ build });
    await settle();
    sockets[0]!.frame(catchUp(['A']));
    await settle();
    const ask = document.createElement('div');
    ask.setAttribute('role', 'dialog');
    document.body.appendChild(ask);
    build.v = 'NEW';
    sockets[0]!.drop(1006);
    timers.advance(5_000);
    await settle();
    sockets.at(-1)!.frame(catchUp(['A']));
    await settle();
    expect(k.reloads()).toBe(0);
    expect(m.text()).toContain('New version — finish this, then reload');
    const row = () => m.container.querySelector('[data-id="A"]')!;
    m.click(m.button('Done', row()));
    await settle();
    expect(k.commands).toEqual([]);
    expect(row().textContent).toContain('Reload first — a new version is on the hub');
    ask.remove();
    timers.advance(2_000);
    await settle();
    expect(k.reloads()).toBe(1);
  });

  it('a tap waiting for its answer holds the reload until it is answered', async () => {
    const build = { v: 'OLD' };
    let answer: (r: Response) => void = () => {};
    const k = live({ build, command: () => new Promise<Response>((r) => (answer = r)) });
    await settle();
    sockets[0]!.frame(catchUp(['A']));
    await settle();
    m.click(m.button('Done', m.container.querySelector('[data-id="A"]')!));
    await settle();
    expect(k.commands).toHaveLength(1);
    build.v = 'NEW';
    sockets[0]!.frame(catchUp(['A']));
    sockets[0]!.drop(1006);
    timers.advance(5_000);
    await settle();
    sockets.at(-1)!.frame(catchUp(['A']));
    await settle();
    timers.advance(2_000);
    await settle();
    expect(k.reloads()).toBe(0);
    answer(reply(200, { data: { command_id: 'x', event_ids: [], result: { done: ['A'] } } }));
    await settle();
    timers.advance(2_000);
    await settle();
    expect(k.reloads()).toBe(1);
  });
});

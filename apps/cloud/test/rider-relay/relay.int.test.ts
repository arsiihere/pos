import { RELAY_MESSAGE_LIMIT } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listTenantScopes } from '../../src/plugins/tenant-scope';
import { pgCounter } from '../helpers/pg-counter';
import { restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { down, HUB, hub, hubOk, listed, PHONE, phone, phoneOk, threeHubs, up } from './helpers';

// 12r v0.9 §3.11 RL-2 – RL-6, §6.12, §7; R25 (the cloud's side) and R24's "nothing of a message in the cloud database
// or logs". The hub worker (R23) and the phone are not here.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

let cloud: TestCloud;
let f: RestaurantFixture;
let keys: { a: string; b: string; other: string };

beforeEach(async () => {
  cloud = await createTestCloud({ captureLogs: true });
  f = await restaurantFixture(cloud);
  keys = await threeHubs(cloud, f);
});
afterEach(async () => {
  await cloud.close();
});

const list = (key: string, ...devices: ReturnType<typeof listed>[]) => hubOk(cloud, key, { devices });

describe('[12r §6.12] the way of a message', () => {
  it('phone → hub → phone; each side drops what the other acknowledged', async () => {
    await list(keys.a, listed('D1', 'token-1'));
    expect(await phoneOk(cloud, 'token-1', { up: up('tap', 'M1', 'dGFw') })).toEqual({ down: [] });
    const asked = await hubOk(cloud, keys.a);
    expect(asked).toEqual({ up: [{ device_id: 'D1', slot: 'tap', msg_id: 'M1', key_id: 'K1', sealed: 'dGFw' }], need_devices: false });
    // not acknowledged yet: a lost answer to the hub loses nothing
    expect((await hubOk(cloud, keys.a)).up).toHaveLength(1);
    expect((await hubOk(cloud, keys.a, { ack: [{ device_id: 'D1', msg_id: 'M1' }], down: [down('D1', 'M1')] })).up).toEqual([]);
    const answer = { msg_id: 'M1', key_id: 'K1', sealed: 'YW5zd2Vy' };
    expect(await phoneOk(cloud, 'token-1')).toEqual({ down: [answer] });
    expect(await phoneOk(cloud, 'token-1')).toEqual({ down: [answer] });
    expect(await phoneOk(cloud, 'token-1', { ack: ['M1'] })).toEqual({ down: [] });
    expect(await phoneOk(cloud, 'token-1')).toEqual({ down: [] });
  });

  it('[RL-3] carries the hub\'s unsealed `unknown_key`, with no content', async () => {
    await list(keys.a, listed('D1', 'token-1'));
    await hubOk(cloud, keys.a, { down: [{ device_id: 'D1', msg_id: 'M1', error: 'unknown_key' }] });
    expect(await phoneOk(cloud, 'token-1')).toEqual({ down: [{ msg_id: 'M1', error: 'unknown_key' }] });
    const both = await hub(cloud, keys.a, { down: [{ device_id: 'D1', msg_id: 'M2', error: 'unknown_key', reason: 'why' }] });
    expect(both.statusCode).toBe(400);
  });

  it('an envelope with anything beside its five fields is refused (RL-2: no path, method or header)', async () => {
    await list(keys.a, listed('D1', 'token-1'));
    const response = await phone(cloud, 'token-1', { up: { ...up('tap', 'M1'), path: '/auth/pin' } });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_FAILED');
    expect((await phone(cloud, 'token-1', { up: { ...up('tap', 'M1'), slot: 'pin' } })).statusCode).toBe(400);
    expect((await hubOk(cloud, keys.a)).up).toEqual([]);
  });
});

describe('[12r RL-4] who may call', () => {
  it('no token, an unknown token, or no list yet (relay never switched on, RL-8) → 401 RELAY_TOKEN_INVALID', async () => {
    for (const token of [undefined, 'token-1']) {
      const response = await phone(cloud, token);
      expect(response.statusCode).toBe(401);
      expect(response.json().error).toMatchObject({ code: 'RELAY_TOKEN_INVALID', details: {} });
    }
    await list(keys.a, listed('D1', 'token-1'));
    expect((await phone(cloud, 'token-2')).statusCode).toBe(401);
    // the hash itself is no token
    expect((await phone(cloud, listed('D1', 'token-1').token_hash)).statusCode).toBe(401);
  });

  it('[attack 2026-12-30] guessing tokens costs no statement and leaves no log line', async () => {
    await list(keys.a, listed('D1', 'token-1'));
    const counter = pgCounter(cloud.pool);
    const before = cloud.logs().length;
    for (let i = 0; i < 100; i++) expect((await phone(cloud, `guess-${i}`)).statusCode).toBe(401);
    expect([counter.count, cloud.logs().length - before]).toEqual([0, 0]);
  });

  it('the hub route takes only a branch key; a stranger is refused before his body is read', async () => {
    await list(keys.a, listed('D1', 'token-1'));
    for (const credential of ['token-1', f.token, 'nothing']) {
      const response = await hub(cloud, credential);
      expect(response.statusCode).toBe(401);
      expect(response.json().error.code).toBe('BRANCH_API_KEY_INVALID');
    }
    const huge = 'x'.repeat(5 * 1024 * 1024);
    for (const url of [PHONE, HUB]) {
      const response = await cloud.app.inject({ method: 'POST', url, headers: { 'content-type': 'application/json' }, payload: huge });
      expect(response.statusCode).toBe(401);
    }
    const scopes = new Map(listTenantScopes(cloud.app).map((r) => [`${r.method} ${r.url}`, r.tenantScope]));
    expect([scopes.get(`POST ${PHONE}`), scopes.get(`POST ${HUB}`)]).toEqual(['relay-token', 'branch-key']);
  });

  it('a new list replaces the old one; a device that left it is forgotten with its messages', async () => {
    await list(keys.a, listed('D1', 'token-1'), listed('D1', 'token-1-old'), listed('D2', 'token-2'));
    await phoneOk(cloud, 'token-1-old', { up: up('tap', 'M1') }); // the newest and the last used key, one device
    await phoneOk(cloud, 'token-2', { up: up('tap', 'M2') });
    const after = await list(keys.a, listed('D1', 'token-1'));
    expect(after.up.map((m) => m.msg_id)).toEqual(['M1']);
    expect((await phone(cloud, 'token-1-old')).statusCode).toBe(401);
    expect((await phone(cloud, 'token-2')).statusCode).toBe(401);
    expect((await phone(cloud, 'token-1')).statusCode).toBe(200);
    // an answer for a device that is not on the list is not kept
    await hubOk(cloud, keys.a, { down: [down('D2', 'M2')] });
    await list(keys.a, listed('D2', 'token-2'));
    expect(await phoneOk(cloud, 'token-2')).toEqual({ down: [] });
  });
});

describe('[12r §6.12; R25] another tenant or branch sees nothing', () => {
  it('same device id and message id in three branches stay apart, both ways, and an ack touches only its own', async () => {
    await list(keys.a, listed('D1', 'token-a'));
    await list(keys.b, listed('D1', 'token-b'));
    await list(keys.other, listed('D1', 'token-o'));
    await phoneOk(cloud, 'token-a', { up: up('tap', 'M1', 'QUFB') });

    expect((await hubOk(cloud, keys.b)).up).toEqual([]);
    expect((await hubOk(cloud, keys.other)).up).toEqual([]);
    for (const key of [keys.b, keys.other]) {
      await hubOk(cloud, key, { ack: [{ device_id: 'D1', msg_id: 'M1' }], down: [down('D1', 'M1', 'Rk9S')] });
    }
    expect(await phoneOk(cloud, 'token-a')).toEqual({ down: [] });
    expect((await hubOk(cloud, keys.a)).up.map((m) => m.sealed)).toEqual(['QUFB']);
    await phoneOk(cloud, 'token-a', { ack: ['M1'] });
    expect((await phoneOk(cloud, 'token-b')).down).toHaveLength(1);
    expect((await phoneOk(cloud, 'token-o')).down).toHaveLength(1);
  });

  it('a phone sees only its own answers, and a hub acks by device', async () => {
    await list(keys.a, listed('D1', 'token-1'), listed('D2', 'token-2'));
    await phoneOk(cloud, 'token-1', { up: up('tap', 'M1') });
    await phoneOk(cloud, 'token-2', { up: up('tap', 'M1') });
    const left = await hubOk(cloud, keys.a, { ack: [{ device_id: 'D1', msg_id: 'M1' }], down: [down('D1', 'M1')] });
    expect(left.up.map((m) => m.device_id)).toEqual(['D2']);
    expect(await phoneOk(cloud, 'token-2', { ack: ['M1'] })).toEqual({ down: [] });
    expect((await phoneOk(cloud, 'token-1')).down).toHaveLength(1);
  });

  it('tenant, branch and device in the body are refused, never used', async () => {
    await list(keys.a, listed('D1', 'token-1'));
    expect((await phone(cloud, 'token-1', { device_id: 'D2' })).statusCode).toBe(400);
    expect((await hub(cloud, keys.a, { branch_id: f.branches[1] })).statusCode).toBe(400);
  });
});

describe('[12r RL-6; R25] what may wait', () => {
  it('one call of each kind: a newer my-trips replaces, another tap or track → 429, the same one again is taken', async () => {
    await list(keys.a, listed('D1', 'token-1'));
    await phoneOk(cloud, 'token-1', { up: up('trips', 'P1') });
    await phoneOk(cloud, 'token-1', { up: up('trips', 'P2') });
    await phoneOk(cloud, 'token-1', { up: up('track', 'T1') });
    await phoneOk(cloud, 'token-1', { up: up('tap', 'M1') });
    for (const other of [up('tap', 'M2'), up('track', 'T2')]) {
      const response = await phone(cloud, 'token-1', { up: other });
      expect(response.statusCode).toBe(429);
      expect(response.json().error.code).toBe('RATE_LIMITED');
      expect(response.headers['retry-after']).toBe('5');
    }
    await phoneOk(cloud, 'token-1', { up: up('tap', 'M1', 'YWdhaW4=') }); // the answer was lost: sealed again, same id
    const waiting = (await hubOk(cloud, keys.a)).up;
    expect(waiting.map((m) => m.msg_id).sort()).toEqual(['M1', 'P2', 'T1']);
    expect(waiting.find((m) => m.msg_id === 'M1')!.sealed).toBe('YWdhaW4=');
    // the ack of the replaced my-trips leaves the newer one waiting
    expect((await hubOk(cloud, keys.a, { ack: [{ device_id: 'D1', msg_id: 'P1' }, { device_id: 'D1', msg_id: 'M1' }] })).up.map((m) => m.msg_id).sort()).toEqual(['P2', 'T1']);
    await phoneOk(cloud, 'token-1', { up: up('tap', 'M2') });
  });

  it('taps before polls and tracks, the oldest first, 50 at most; the rest at the next ask', async () => {
    const devices = Array.from({ length: 30 }, (_, i) => `D${String(i + 1).padStart(2, '0')}`);
    await list(keys.a, ...devices.map((d) => listed(d, `token-${d}`)));
    for (const d of devices) {
      await phoneOk(cloud, `token-${d}`, { up: up('trips', `P-${d}`) });
      cloud.clock.set(cloud.clock.branchNow() + 1);
    }
    for (const d of devices) {
      await phoneOk(cloud, `token-${d}`, { up: up('tap', `M-${d}`) });
      cloud.clock.set(cloud.clock.branchNow() + 1);
    }
    const first = (await hubOk(cloud, keys.a)).up;
    expect(first.map((m) => m.msg_id)).toEqual([...devices.map((d) => `M-${d}`), ...devices.slice(0, 20).map((d) => `P-${d}`)]);
    const ack = first.map(({ device_id, msg_id }) => ({ device_id, msg_id }));
    expect((await hubOk(cloud, keys.a, { ack })).up.map((m) => m.msg_id)).toEqual(devices.slice(20).map((d) => `P-${d}`));
  });

  it('[attack 2026-12-30] a phone that never collects: 50 answers are kept, the oldest go first', async () => {
    await list(keys.a, listed('D1', 'token-1'), listed('D2', 'token-2'));
    await hubOk(cloud, keys.a, { down: [down('D2', 'OTHER')] });
    for (let i = 0; i < 3; i++) await hubOk(cloud, keys.a, { down: Array.from({ length: 20 }, (_, k) => down('D1', `M${i * 20 + k}`)) });
    const kept = (await phoneOk(cloud, 'token-1')).down.map((m) => m.msg_id);
    expect(kept).toEqual(Array.from({ length: 50 }, (_, i) => `M${i + 10}`));
    expect((await phoneOk(cloud, 'token-2')).down).toHaveLength(1);
    // one that is handed over again is the newest, not a second one
    await hubOk(cloud, keys.a, { down: [down('D1', 'M10'), down('D1', 'M60')] });
    const after = (await phoneOk(cloud, 'token-1')).down.map((m) => m.msg_id);
    expect([after.length, after[0], ...after.slice(-2)]).toEqual([50, 'M12', 'M10', 'M60']);
  });

  it('60 calls a minute per phone, then 429 with Retry-After; another phone goes on', async () => {
    await list(keys.a, listed('D1', 'token-1'), listed('D2', 'token-2'));
    const start = cloud.clock.branchNow();
    for (let i = 0; i < 60; i += 1) await phoneOk(cloud, 'token-1');
    cloud.clock.set(start + 20_000);
    const over = await phone(cloud, 'token-1', { up: up('tap', 'M1') });
    expect(over.statusCode).toBe(429);
    expect(over.json().error).toMatchObject({ code: 'RATE_LIMITED', details: { retry_after_ms: 40_000 } });
    expect(over.headers['retry-after']).toBe('40');
    expect((await hubOk(cloud, keys.a)).up).toEqual([]);
    expect((await phone(cloud, 'token-2')).statusCode).toBe(200);
    cloud.clock.set(start + MINUTE);
    expect((await phone(cloud, 'token-1')).statusCode).toBe(200);
  });

  it('64 KB a message: a call of exactly 64 KB is taken, one byte more → 413; an answer over it → 400', async () => {
    await list(keys.a, listed('D1', 'token-1'));
    const frame = JSON.stringify({ ack: [], up: up('track', 'T1', '') }).length;
    const ok = await phone(cloud, 'token-1', { up: up('track', 'T1', 'A'.repeat(RELAY_MESSAGE_LIMIT - frame)) });
    expect(ok.statusCode).toBe(200);
    const over = await phone(cloud, 'token-1', { up: up('track', 'T1', 'A'.repeat(RELAY_MESSAGE_LIMIT - frame + 1)) });
    expect(over.statusCode).toBe(413);
    expect(over.json().error).toMatchObject({ code: 'PAYLOAD_TOO_LARGE', details: { limit_bytes: 65_536 } });
    // 50 answers of the full size fit one hub call
    const full = 'A'.repeat(RELAY_MESSAGE_LIMIT);
    const answers = Array.from({ length: 50 }, (_, i) => down('D1', `M${i}`, full));
    expect((await hub(cloud, keys.a, { down: answers })).statusCode).toBe(200);
    expect((await hub(cloud, keys.a, { down: [down('D1', 'M1', `${full}A`)] })).statusCode).toBe(400);
  });
});

describe('[12r RL-5; R25] the life of a message', () => {
  // the server's own one-minute timer is the subject: it is built under a fake setInterval
  async function withTimer(run: (timed: TestCloud) => Promise<void>): Promise<void> {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const timed = await createTestCloud();
    try {
      await run(timed);
    } finally {
      await timed.close();
      expect(vi.getTimerCount()).toBe(0);
      vi.useRealTimers();
    }
  }

  it('goes after 1 h by the one-minute timer, up and down, with no hub calling', async () => {
    await withTimer(async (timed) => {
      const start = timed.clock.branchNow();
      await hubOk(timed, keys.a, { devices: [listed('D1', 'token-1')], down: [down('D1', 'M0')] });
      await phoneOk(timed, 'token-1', { up: up('tap', 'M1') });
      timed.clock.set(start + 30 * MINUTE);
      await phoneOk(timed, 'token-1', { up: up('track', 'T1') });

      timed.clock.set(start + HOUR - 1);
      vi.advanceTimersByTime(MINUTE);
      expect((await phoneOk(timed, 'token-1')).down).toHaveLength(1);
      timed.clock.set(start + HOUR);
      vi.advanceTimersByTime(MINUTE);
      expect(await phoneOk(timed, 'token-1')).toEqual({ down: [] });
      expect((await hubOk(timed, keys.a)).up.map((m) => m.msg_id)).toEqual(['T1']);
    });
  });

  it('a branch whose hub has not called for 24 h is forgotten; its next ask is asked for the list', async () => {
    await withTimer(async (timed) => {
      const start = timed.clock.branchNow();
      await hubOk(timed, keys.a, { devices: [listed('D1', 'token-1')] });
      timed.clock.set(start + 24 * HOUR - 1);
      vi.advanceTimersByTime(MINUTE);
      expect((await phone(timed, 'token-1')).statusCode).toBe(200);
      timed.clock.set(start + 24 * HOUR);
      vi.advanceTimersByTime(MINUTE);
      expect((await phone(timed, 'token-1')).statusCode).toBe(401);
      expect((await hubOk(timed, keys.a)).need_devices).toBe(true);
    });
  });

  it('a cloud restart: 401 and need_devices, then the list again and the phone asks again', async () => {
    await list(keys.a, listed('D1', 'token-1'));
    await phoneOk(cloud, 'token-1', { up: up('tap', 'M1') });
    const restarted = await createTestCloud();
    try {
      expect((await phone(restarted, 'token-1')).json().error.code).toBe('RELAY_TOKEN_INVALID');
      // the hub's first ask after the restart hands over an answer it already had
      expect(await hubOk(restarted, keys.a, { down: [down('D1', 'M0')] })).toEqual({ up: [], need_devices: true });
      expect((await phone(restarted, 'token-1')).statusCode).toBe(401);
      expect(await hubOk(restarted, keys.a, { devices: [listed('D1', 'token-1')] })).toEqual({ up: [], need_devices: false });
      expect((await phoneOk(restarted, 'token-1', { up: up('tap', 'M1') })).down.map((m) => m.msg_id)).toEqual(['M0']);
      expect((await hubOk(restarted, keys.a)).up.map((m) => m.msg_id)).toEqual(['M1']);
    } finally {
      await restarted.close();
    }
  });

  it('an empty list is a list: nobody may call, and it is not asked for again', async () => {
    expect((await hubOk(cloud, keys.a, { devices: [] })).need_devices).toBe(false);
    expect((await hubOk(cloud, keys.a)).need_devices).toBe(false);
  });
});

describe('[12r RL-5, §7; R24] nothing of a message in the cloud database or logs', () => {
  it('a phone call runs no statement, a hub call only its key guard; no table and no log line holds a message, key id or token', async () => {
    const counter = pgCounter(cloud.pool);
    const marks = ['U0VBTEVEVVA', 'U0VBTEVERE9XTg', 'KEYMARK', 'relay-secret-token', 'MSGMARK'];
    counter.reset();
    await hubOk(cloud, keys.a, { devices: [listed('D1', 'relay-secret-token')] });
    expect(counter.count).toBe(1);
    counter.reset();
    await phoneOk(cloud, 'relay-secret-token', { up: { slot: 'tap', msg_id: 'MSGMARK', key_id: 'KEYMARK', sealed: 'U0VBTEVEVVA' } });
    expect(counter.count).toBe(0);
    await hubOk(cloud, keys.a, { down: [{ device_id: 'D1', msg_id: 'MSGMARK', key_id: 'KEYMARK', sealed: 'U0VBTEVERE9XTg' }] });
    // refused calls are as quiet
    await phone(cloud, 'relay-secret-token', { up: { slot: 'tap', msg_id: 'MSGMARK', key_id: 'KEYMARK', sealed: { U0VBTEVEVVA: 1 } } });
    await phone(cloud, 'relay-secret-token-wrong', { up: up('tap', 'MSGMARK', 'U0VBTEVEVVA') });
    await phone(cloud, 'relay-secret-token', { up: up('tap', 'M2', 'U0VBTEVEVVA') });

    const logs = cloud.logs();
    for (const mark of [...marks, listed('D1', 'relay-secret-token').token_hash]) expect(logs).not.toContain(mark);
    expect(logs).toContain('/v1/hubs/register'); // the log is captured…
    expect(logs).not.toContain('/v1/rider-relay'); // …and these routes are quiet (row Y-1)

    const tables = await cloud.pool.query<{ tablename: string }>(`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`);
    expect(tables.rows.length).toBeGreaterThan(10);
    for (const { tablename } of tables.rows) {
      const hit = await cloud.pool.query(`SELECT 1 FROM "${tablename}" t WHERE t::text ~ $1 LIMIT 1`, [marks.join('|')]);
      expect(hit.rows, tablename).toEqual([]);
    }
  });
});

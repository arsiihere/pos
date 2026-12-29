import { afterEach, describe, expect, it } from 'vitest';
import { listRouteGuards } from '../../src/auth/guards';
import { idlePause } from '../../src/auth/session-store';
import { commandRegistry } from '../../src/commands/route';
import { queryRegistry } from '../../src/queries/registry';
import { KASHIF, OWAIS, riderPhone, seedRiders } from '../helpers/rider-device';
import { createTestHub, openSession, type TestHub } from '../helpers/test-hub';
import { connectWs } from '../helpers/ws-client';

// 12r v0.9 test R5 (RP-4, row H-2): a rider phone calls only its allow-list. Routes, commands and queries are read from
// the running server, never from a hand list, so whatever is built next is closed until the allow-list names it.

const ROUTES = ['POST /auth/pin', 'POST /auth/logout', 'GET /queries/:resource', 'POST /commands/:name', 'GET /app/android/latest', 'GET /app/android/:file', 'POST /delivery/door-payments/:id/photo', 'POST /delivery/track'];
const QUERIES = ['staff-roster', 'my-trips'];
const COMMANDS = ['mark-delivery-delivered', 'mark-delivery-came-back', 'record-door-payment']; // 12r v0.10 §6.2: + #16

let h: TestHub;
afterEach(async () => {
  await h.close();
});

async function start(): Promise<{ deviceId: string; token: string; headers: Record<string, string> }> {
  h = await createTestHub();
  await seedRiders(h);
  await h.app.ready();
  const phone = riderPhone(h);
  const session = openSession(h, { kind: 'staff', staffId: KASHIF, deviceId: phone.deviceId });
  // an admin session too: "admin included"
  const admin = openSession(h, { kind: 'admin', staffId: 'S_OWNER', deviceId: phone.deviceId });
  return { ...phone, headers: { authorization: `Bearer ${phone.token}`, 'x-session-token': session.token, 'x-admin-session': admin.token } };
}

/** The guard's own refusal: it names every other device type; no route's own list does. */
async function closed(method: string, url: string, headers: Record<string, string>): Promise<boolean> {
  const res = await h.app.inject({ method: method as 'GET', url, headers });
  if (res.statusCode !== 403) return false;
  if (method === 'HEAD') return true; // no body to read
  const { code, details } = res.json().error as { code: string; details?: { allowed?: string[] } };
  return code === 'DEVICE_TYPE_NOT_ALLOWED' && details?.allowed?.length === 4;
}

describe('[12r R5] the rider allow-list (RP-4)', () => {
  it('every guarded device and admin route except the allow-list → 403 DEVICE_TYPE_NOT_ALLOWED', async () => {
    const { headers } = await start();
    const guarded = listRouteGuards(h.app).filter((r) => r.guards.includes('device'));
    expect(guarded.length).toBeGreaterThan(20);
    expect(guarded.some((r) => r.guards.includes('admin'))).toBe(true);
    const names = guarded.map((r) => `${r.method} ${r.url}`);
    for (const route of ROUTES) expect(names, 'a listed route exists').toContain(route);
    const open: string[] = [];
    for (const route of guarded) {
      if (route.url === '/queries/:resource' || route.url === '/commands/:name') continue; // each name, below
      const url = route.url.replace(/:[A-Za-z_]+/g, 'x').replace('*', 'x');
      if (!(await closed(route.method, url, headers))) open.push(`${route.method} ${route.url}`);
    }
    expect(open.sort()).toEqual(ROUTES.filter((r) => !r.includes('/queries/') && !r.includes('/commands/')).sort());
  });

  it('every query except staff-roster and my-trips, and every command except the two outcomes and #16 → 403', async () => {
    const { headers } = await start();
    const queries = queryRegistry(h.app).names();
    const commands = commandRegistry(h.app).names();
    expect(queries.length).toBeGreaterThan(20);
    expect(commands.length).toBeGreaterThan(50);
    expect(commands).toEqual(expect.arrayContaining(COMMANDS));
    const openQueries: string[] = [];
    for (const name of queries) if (!(await closed('GET', `/queries/${name}`, headers))) openQueries.push(name);
    expect(openQueries.sort()).toEqual(QUERIES.filter((q) => queries.includes(q)).sort());
    const openCommands: string[] = [];
    for (const name of commands) if (!(await closed('POST', `/commands/${name}`, headers))) openCommands.push(name);
    expect(openCommands.sort()).toEqual([...COMMANDS].sort());
  });

  it('/ws refuses a rider phone with a valid staff session (4403) and in alert mode (4403), and leaves no socket or pause', async () => {
    const { deviceId, token, headers } = await start();
    for (const session of [{ session_token: headers['x-session-token'] }, {}]) {
      const ws = await connectWs(h.app);
      ws.send({ type: 'auth', device_token: token, ...session });
      expect((await ws.untilClose()).code).toBe(4403);
      expect(ws.messages).toEqual([]);
    }
    expect(idlePause.state(h.deps.db, deviceId)).toBeUndefined();
  });

  it('staff-roster gives a rider phone only its own people: no other staff, no no-PIN names', async () => {
    const { token } = await start();
    const shared = riderPhone(h, [KASHIF, OWAIS]);
    const roster = async (t: string) => (await h.app.inject({ method: 'GET', url: '/queries/staff-roster', headers: { authorization: `Bearer ${t}` } })).json().data;
    const mine = await roster(token);
    expect(mine.staff.map((s: { staff_id: string }) => s.staff_id)).toEqual([KASHIF]);
    expect(mine.no_pin_staff).toEqual([]);
    expect((await roster(shared.token)).staff.map((s: { staff_id: string }) => s.staff_id)).toEqual([KASHIF, OWAIS]);
  });
});

import { writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BranchConfig, DirectoryInput, EventDraft } from '@pos/events';
import { hubTime } from '../../../hub/src/lib/hub-time';
import { cryptoSecrets } from '../../../hub/src/lib/secrets';
import { aDirectory } from '../../../hub/test/helpers/fixtures';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../../../hub/test/helpers/test-hub';
import { loadDeviceMaps } from '../../../hub/src/kds/device-roles';
import { fixtureMenu, openDay } from '../../../hub/test/orders/fixtures';

// ⚠️ 02a-DINE lane U1a build shots (owner proof, never the gate, never `pnpm test:e2e`): a hub per scene shaped like the
// hand-off frames (docs/design/handoff/02a-dine/design/screens Floor*): Ground, Family Hall and Rooftop, Bilal ("You"),
// Owais, Sana; seatings and their orders appended as hub events at the frame's minutes (9:04 PM local). Run with
// `TZ=Asia/Karachi pnpm --filter @pos/client exec playwright test -c playwright.dine-shots.config.ts` after the build.

export interface DineDevice {
  token: string;
  device_id: string;
  device_type: 'tablet' | 'cashier_kiosk' | 'phone';
}

export interface DineDemo {
  hub: TestHub;
  /** the file POS_E2E_HUB points at (02a-support `hub()` reads baseURL from it) */
  file: string;
  tablet: DineDevice;
  kiosk: DineDevice;
  close(): Promise<void>;
  /** ⚠️ U3: a phone owned by `staff_id` (01d DN-16 Food ready, frames WaiterReady / WaiterEmpty) */
  phone(staff_id: string): DineDevice;
}

/** One seating of a scene: minutes before 9:04 PM. */
export interface Seat {
  table: string;
  /** joined tables (one tile, G15) */
  with?: string[];
  holder: 'S_BILAL' | 'S_OWAIS' | 'S_SANA';
  party: number;
  opened: number;
  /** a food order placed this many minutes ago (absent = Seated, no order) */
  ordered?: number;
  /** food on the table */
  served?: boolean;
  /** Bill asked this many minutes ago */
  bill?: number;
  /** paid at the counter: To clean */
  paid?: boolean;
}

export interface Scene {
  floors: Array<{ id: string; name: string; tables: Array<[string, number]> }>;
  seats: Seat[];
  /** ⚠️ U3 (02a v1.1.15 DN-22 shots): the waiter role may also order at a colleague's table (take-order-anywhere) and
   *  ask for a void (requires_approval; the Manager, "Imran", answers) */
  u3?: boolean;
  /** ⚠️ U3: a change to the demo menu (e.g. a roomier kitchen, so promises stay near the frame's minutes) */
  menu?: (menu: BranchConfig) => BranchConfig;
  /** ⚠️ U3: runs after the seats' events, before the clock reaches the frame (orders with lines, stages, locks…) */
  seed?: (s: Seeder) => Promise<void>;
}

/** A staff session on a device of the demo hub (a real command goes through the hub's route with it). */
export interface Who {
  staffId: string;
  deviceId: string;
  token: string;
  sessionId: string;
  sessionToken: string;
}

/** ⚠️ U3: what a scene's `seed` gets — the hub, the clock at the frame's minutes and real commands. */
export interface Seeder {
  hub: TestHub;
  /** the frame's 9:04 PM (ms) */
  frame: number;
  /** moves the hub clock to `min` minutes before the frame (never back) */
  at(min: number): void;
  /** appends one event now (stream table / order), as the scene's seats do */
  event(stream_type: 'table' | 'order', stream_id: string, event_type: string, payload: Record<string, unknown>, actor: string): void;
  /** a staff session on a new tablet (`point_id`: a Pass tablet of that point, 03b) */
  as(staff_id: string, o?: { point_id?: string; name?: string }): Who;
  /** one real command through `/commands/<kebab>`; throws on a refusal */
  command(who: Who, command_type: string, payload: Record<string, unknown>): Promise<Record<string, unknown>>;
}

const t = (prefix: string, n: number, seats: (i: number) => number): Array<[string, number]> => Array.from({ length: n }, (_, i) => [`${prefix}${i + 1}`, seats(i)]);

/** The frames' floor (Floor__*: Ground 8, Family Hall 6, Rooftop 6). */
export const FLOOR: Scene = {
  floors: [
    { id: 'FL_G', name: 'Ground', tables: t('G', 8, (i) => [4, 2, 4, 6, 4, 4, 2, 4][i]!) },
    { id: 'FL_F', name: 'Family Hall', tables: t('F', 6, (i) => [4, 4, 6, 6, 6, 8][i]!) },
    { id: 'FL_R', name: 'Rooftop', tables: t('R', 6, () => 4) },
  ],
  seats: [
    { table: 'G1', holder: 'S_BILAL', party: 4, opened: 22, ordered: 18 },
    { table: 'G2', holder: 'S_BILAL', party: 2, opened: 30, ordered: 25 },
    { table: 'G4', holder: 'S_BILAL', party: 6, opened: 50, ordered: 45, served: true, bill: 6 },
    { table: 'G5', holder: 'S_BILAL', party: 3, opened: 4 },
    { table: 'G6', holder: 'S_OWAIS', party: 4, opened: 35, ordered: 30, served: true },
    { table: 'G7', holder: 'S_OWAIS', party: 2, opened: 12, ordered: 9 },
    { table: 'G8', holder: 'S_OWAIS', party: 3, opened: 60, ordered: 55, served: true, paid: true },
    { table: 'F1', with: ['F2'], holder: 'S_BILAL', party: 8, opened: 40, ordered: 35, served: true },
    { table: 'F3', holder: 'S_BILAL', party: 5, opened: 34, ordered: 30 },
    { table: 'F4', holder: 'S_BILAL', party: 4, opened: 48, ordered: 44, served: true, bill: 2 },
    { table: 'F6', holder: 'S_OWAIS', party: 7, opened: 20, ordered: 16 },
    { table: 'R1', holder: 'S_SANA', party: 4, opened: 15, ordered: 11 },
  ],
};

/** Start of service (FloorEmpty): every table free. */
export const EMPTY: Scene = { floors: FLOOR.floors, seats: [] };

/** A 9 PM rush (FloorRush: 40 tables, 12 seated, 3 bills). */
export const RUSH: Scene = {
  floors: [
    { id: 'FL_G', name: 'Ground', tables: t('G', 16, (i) => (i % 3 === 0 ? 6 : 4)) },
    { id: 'FL_F', name: 'Family Hall', tables: t('F', 12, (i) => (i % 2 === 0 ? 6 : 8)) },
    { id: 'FL_R', name: 'Rooftop', tables: t('R', 12, () => 4) },
  ],
  seats: [
    { table: 'G1', holder: 'S_BILAL', party: 4, opened: 40, ordered: 36, served: true, bill: 7 },
    { table: 'G2', holder: 'S_BILAL', party: 2, opened: 30, ordered: 26 },
    { table: 'G3', holder: 'S_OWAIS', party: 5, opened: 28, ordered: 24 },
    { table: 'G5', holder: 'S_BILAL', party: 3, opened: 6 },
    { table: 'G6', holder: 'S_OWAIS', party: 6, opened: 45, ordered: 41, served: true, bill: 3 },
    { table: 'G9', holder: 'S_SANA', party: 4, opened: 22, ordered: 18, served: true },
    { table: 'G11', holder: 'S_OWAIS', party: 2, opened: 55, ordered: 50, served: true, paid: true },
    { table: 'F1', with: ['F2'], holder: 'S_BILAL', party: 12, opened: 50, ordered: 44, served: true },
    { table: 'F4', holder: 'S_SANA', party: 7, opened: 33, ordered: 29 },
    { table: 'F7', holder: 'S_OWAIS', party: 6, opened: 49, ordered: 45, served: true, bill: 1 },
    { table: 'R2', holder: 'S_SANA', party: 4, opened: 18, ordered: 14 },
    { table: 'R5', holder: 'S_BILAL', party: 3, opened: 12, ordered: 8 },
  ],
};

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const a = probe.address();
      const port = typeof a === 'object' && a !== null ? a.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

async function directory(u3 = false): Promise<DirectoryInput> {
  const base = await aDirectory();
  const owner = base.staff.find((p) => p.staff_id === 'S_OWNER')!;
  const grant = (permission: 'take-order' | 'clean-table' | 'mark-served' | 'take-order-anywhere') => ({ permission, grant_type: 'allowed' as const, approver_role_id: null, approver_role_ids: [], scope: 'branch' as const });
  const voidAsk = { permission: 'void-item' as const, grant_type: 'requires_approval' as const, approver_role_id: 'R_MGR', approver_role_ids: ['R_MGR'], scope: 'branch' as const };
  const waiter = {
    role_id: 'R_TAKER',
    name: 'Waiter',
    session_idle_ttl_ms: 3_600_000,
    permissions: [grant('take-order'), grant('clean-table'), grant('mark-served'), ...(u3 ? [grant('take-order-anywhere'), voidAsk] : [])],
  };
  const person = (staff_id: string, display_name: string) => ({ ...owner, staff_id, display_name, role_ids: ['R_TAKER'] });
  // U3 (frame SheetApproval): the manager who answers is "Imran"
  const staff = u3 ? base.staff.map((p) => (p.staff_id === 'S_MGR' ? { ...p, display_name: 'Imran' } : p)) : base.staff;
  return { ...base, roles: [...base.roles, waiter], staff: [...staff, person('S_BILAL', 'Bilal'), person('S_OWAIS', 'Owais'), person('S_SANA', 'Sana')] };
}

const MIN = 60_000;

export async function startDine(scene: Scene): Promise<DineDemo> {
  const port = await freePort();
  const hub = await createTestHub({ config: { advertised_host: '127.0.0.1', http_port: port } });
  Object.assign(hub.deps.secrets, cryptoSecrets);
  // the frames' 9:04 PM (local, the runner's TZ); the seed starts an hour before it
  const { now_ms, utc_offset_ms } = hubTime(hub.clock);
  const day = 86_400_000;
  const localMidnight = Math.floor((now_ms + utc_offset_ms) / day) * day - utc_offset_ms;
  let frame = localMidnight + (21 * 60 + 4) * MIN;
  if (frame - 70 * MIN <= now_ms) frame += day;
  hub.clock.advance(frame - 70 * MIN - now_ms);
  await seedDirectory(hub, await directory(scene.u3 === true));
  const base = scene.menu === undefined ? fixtureMenu() : scene.menu(fixtureMenu());
  openDay(hub, {
    menu: {
      ...base,
      floors: scene.floors.map((f, fi) => ({
        floor_id: f.id,
        name: f.name,
        sort_order: fi,
        zones: [],
        tables: f.tables.map(([name, seats], i) => ({ table_id: name, name, seats, sort_order: i, zone_id: null })),
      })),
    },
  });

  // every seating's events at their minute, in time order
  const events: Array<{ at: number; draft: Omit<EventDraft, 'occurred_at'> }> = [];
  const ev = (at: number, stream_type: 'table' | 'order', stream_id: string, event_type: string, payload: Record<string, unknown>, actor: string) =>
    events.push({ at: frame - at * MIN, draft: { stream_type, stream_id, event_type, schema_version: 1, payload, actor_id: actor, device_id: 'D_SEED' } as Omit<EventDraft, 'occurred_at'> });
  for (const s of scene.seats) {
    const seating_id = `seat-${s.table}`;
    ev(s.opened, 'table', s.table, 'TableOpened', { table_id: s.table, seating_id, holder_staff_id: s.holder, party_size: s.party }, s.holder);
    if (s.with !== undefined) {
      ev(s.opened - 0.5, 'table', s.table, 'TablesMerged', { into_seating_id: seating_id, into_table_id: s.table, table_ids: s.with, absorbed_seating_id: null, order_ids: [], by_staff_id: s.holder }, s.holder);
    }
    if (s.ordered !== undefined) {
      const order_id = `order-${s.table}`;
      const placed = frame - s.ordered * MIN;
      ev(s.ordered, 'order', order_id, 'OrderPlaced', {
        order_id,
        order_type: 'dine_in',
        table_id: null,
        table_key: `dine_in:${seating_id}`,
        follow_up: false,
        pickup_at_ms: null,
        order_item_ids: [`${order_id}-L1`],
        groups: [{ group_id: `${order_id}:0`, target_land_ms: placed + 15 * MIN, promise_ms: placed + 20 * MIN, order_item_ids: [`${order_id}-L1`] }],
        lines: [],
      }, s.holder);
      if (s.served === true) ev(s.ordered - 12, 'order', order_id, 'OrderFoodServed', { order_id }, s.holder);
    }
    if (s.bill !== undefined) ev(s.bill, 'table', s.table, 'BillRequested', { seating_id, table_id: s.table, by_staff_id: s.holder }, s.holder);
    if (s.paid === true) ev(1, 'table', s.table, 'BillClosed', { seating_id }, s.holder);
  }
  events.sort((a, b) => a.at - b.at);
  for (const e of events) {
    const wait = e.at - hub.clock.branchNow();
    if (wait > 0) hub.clock.advance(wait);
    hub.deps.writer.run((tx) => tx.append([{ ...e.draft, occurred_at: hub.clock.branchNow() } as EventDraft]));
  }
  if (scene.seed !== undefined) await scene.seed(seeder(hub, frame, `127.0.0.1:${port}`));
  hub.clock.advance(Math.max(0, frame - hub.clock.branchNow()));

  const tablet = pairDevice(hub, { type: 'tablet', name: 'Floor tablet', profile: { access: 'listed', staff_ids: ['S_BILAL', 'S_OWAIS', 'S_SANA'], screens: ['dine_in'] } });
  const kiosk = pairDevice(hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: { access: 'everyone', screens: ['takeaway', 'parking', 'dine_in', 'cashier', 'manager'] } });
  await hub.app.listen({ host: '127.0.0.1', port });
  const dev = (d: { token: string; deviceId: string }, device_type: DineDevice['device_type']): DineDevice => ({ token: d.token, device_id: d.deviceId, device_type });
  const file = join(tmpdir(), `pos-dine-shots-${process.pid}-${port}.json`);
  const info = { baseURL: `http://127.0.0.1:${port}`, tenant_id: 'tenant-a', branch_id: 'branch-1' };
  writeFileSync(file, JSON.stringify(info));
  process.env['POS_E2E_HUB'] = file;
  const phone = (staff_id: string): DineDevice => dev(pairDevice(hub, { type: 'phone', name: 'Phone', ownerStaffId: staff_id }), 'phone');
  return { hub, file, tablet: dev(tablet, 'tablet'), kiosk: dev(kiosk, 'cashier_kiosk'), close: () => hub.close(), phone };
}

let commandSeq = 0;

function seeder(hub: TestHub, frame: number, host: string): Seeder {
  return {
    hub,
    frame,
    at: (min) => hub.clock.advance(Math.max(0, frame - min * MIN - hub.clock.branchNow())),
    event: (stream_type, stream_id, event_type, payload, actor) =>
      hub.deps.writer.run((tx) =>
        tx.append([{ stream_type, stream_id, event_type, schema_version: 1, payload, actor_id: actor, device_id: 'D_SEED', occurred_at: hub.clock.branchNow() } as EventDraft]),
      ),
    as: (staff_id, o = {}) => {
      const device = pairDevice(hub, { type: 'tablet', name: o.name ?? 'Seed tablet' });
      if (o.point_id !== undefined) {
        hub.deps.db.prepare('UPDATE devices SET point_id = ? WHERE device_id = ?').run(o.point_id, device.deviceId);
        loadDeviceMaps(hub.deps.db);
      }
      const session = openSession(hub, { kind: 'staff', staffId: staff_id, deviceId: device.deviceId });
      return { staffId: staff_id, deviceId: device.deviceId, token: device.token, sessionId: session.sessionId, sessionToken: session.token };
    },
    command: async (who, command_type, payload) => {
      commandSeq += 1;
      const path = command_type.replace(/[A-Z]/g, (c, i: number) => (i === 0 ? '' : '-') + c.toLowerCase());
      const res = await hub.app.inject({
        method: 'POST',
        url: `/commands/${path}`,
        headers: { host, authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken },
        payload: { command_id: `seed-cmd-${commandSeq}`, tenant_id: 'tenant-a', branch_id: 'branch-1', command_type, payload, occurred_at: hub.clock.branchNow(), actor_id: who.staffId, device_id: who.deviceId },
      });
      const body = res.json() as { data?: { result: Record<string, unknown> }; error?: unknown };
      if (body.data === undefined) throw new Error(`seed ${command_type}: ${res.statusCode} ${JSON.stringify(body.error)}`);
      return body.data.result;
    },
  };
}

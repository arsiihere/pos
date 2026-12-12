import { createServer } from 'node:net';
import { BUSINESS_DAY_END_LOCAL_MS_DEFAULT, businessDayLatestMs, renderText, type Doc } from '@pos/domain';
import type { BranchConfig, ConfigItem, DirectoryInput, EventDraft } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { DEFAULT_ROLES } from '../../cloud/src/modules/staff-roles/default-roles';
import { registeredTicks, registerTick, startTickLoop } from '../../hub/src/alerts/tick';
import { firesAlertsPriorityTick, firesAlertsTick } from '../../hub/src/engine-host/fires-alerts-tick';
import { firesTick } from '../../hub/src/engine-host/fires-tick';
import { noneAdapter } from '../../hub/src/billing/fiscal/none';
import { registerFiscalAdapter } from '../../hub/src/billing/fiscal/port';
import type { EngineState } from '@pos/engine';
import { hubTime } from '../../hub/src/lib/hub-time';
import { cryptoSecrets } from '../../hub/src/lib/secrets';
import { renderJob } from '../../hub/src/print/render/jobs';
import { branchConfig } from '../../hub/src/sync/branch-config-holder';
import { configPoller } from '../../hub/src/sync/config-poller';
import type { StubConfigCloud } from '../../hub/test/helpers/stub-config-cloud';
import { aDirectory, pinHash } from '../../hub/test/helpers/fixtures';
import { appendDeviceProfile, createTestHub, pairDevice, seedDirectory, type DeviceProfileInput, type TestHub } from '../../hub/test/helpers/test-hub';
import { pairPassTablet } from '../../hub/test/kds/fixtures';
import { openDay } from '../../hub/test/orders/fixtures';
import { rushBilling } from './golden-fixture';

// ⚠️ 02a v1.1.13 / 03b v1.0.23 (docs/reviews/02-dinein-qa1.md, process (1), binding): THE GOLDEN SERVICE's hub — shaped
// like the qa-local kit's dinein scenario (lane-05/qa-local-setup qa-local/src/dine.ts + menu.ts): kitchen stations
// Karahi, BBQ, Tandoor (a batch oven) and Drinks, each with its own kitchen screen and the kitchen printer, the Counter
// station (Raita, desserts: no screen), all at one Pass. Two waiter teams: Bilal (lead Imran; Main Hall, Family Hall)
// and Owais (lead Nadia; Upper Hall), each on their own tablet; Sana on Counter 1; Kashif on the Pass tablet; Imran's
// phone. Modifier groups (Spice level, BBQ extras, Naan) and the weighed fish as the kit's. The hub runs in the spec's own
// worker with its tick loop (fires, running late, alerts) on its fixed clock: the spec moves the clock.

export const PEOPLE = {
  arsalan: { staff_id: 'S_ARSALAN', name: 'Arsalan', pin: '1111', role: 'R_OWNER', lead: null, zones: [] as string[] },
  imran: { staff_id: 'S_IMRAN', name: 'Imran', pin: '2222', role: 'R_MGR', lead: null, zones: [] as string[] },
  nadia: { staff_id: 'S_NADIA', name: 'Nadia', pin: '3333', role: 'R_MGR', lead: null, zones: [] as string[] },
  sana: { staff_id: 'S_SANA', name: 'Sana', pin: '4444', role: 'R_CASH', lead: null, zones: [] as string[] },
  bilal: { staff_id: 'S_BILAL', name: 'Bilal', pin: '6161', role: 'R_WAIT', lead: 'S_IMRAN', zones: ['GZ_MAIN', 'GZ_FAMILY'] },
  owais: { staff_id: 'S_OWAIS', name: 'Owais', pin: '6666', role: 'R_WAIT', lead: 'S_NADIA', zones: ['GZ_UPPER'] },
  kashif: { staff_id: 'S_KASHIF', name: 'Kashif', pin: '7777', role: 'R_PASS', lead: null, zones: [] as string[] },
} as const;
export type Who = keyof typeof PEOPLE;

export const STATIONS = {
  karahi: { station_id: 'GS_KARAHI', name: 'Karahi' },
  bbq: { station_id: 'GS_BBQ', name: 'BBQ' },
  tandoor: { station_id: 'GS_TANDOOR', name: 'Tandoor' },
  drinks: { station_id: 'GS_DRINKS', name: 'Drinks' },
  counter: { station_id: 'GS_COUNTER', name: 'Counter' },
  // ⚠️ 03b v1.0.30 KQ15-1 (QA15-5): as the kit's Handi — no kitchen screen, its tickets on the kitchen printer
  handi: { station_id: 'GS_HANDI', name: 'Handi' },
} as const;
export type StationKey = keyof typeof STATIONS;
export const POINT = 'GP_PASS';

const MIN = 60_000;
/** the kit's dine-in menu (qa-local menu.ts + dine.ts DINE_ITEMS): name, category, Rs, station, cook minutes */
const ITEMS: Array<[string, string, number, StationKey, number, { weighed?: true; program?: string; groups?: string[] }?]> = [
  ['Chicken Karahi — Half', 'Karahi', 1450, 'karahi', 20, { groups: ['GM_SPICE'] }],
  ['Mutton Karahi — Half', 'Karahi', 2400, 'karahi', 28, { groups: ['GM_SPICE'] }],
  ['Seekh Kabab ×6', 'BBQ', 1100, 'bbq', 12, { groups: ['GM_BBQ'] }],
  ['Chicken Tikka', 'BBQ', 650, 'bbq', 14, { groups: ['GM_BBQ'] }],
  ['Malai Boti', 'BBQ', 950, 'bbq', 12, { groups: ['GM_BBQ'] }],
  ['Chicken Wings ×6', 'BBQ', 900, 'bbq', 1, { groups: ['GM_BBQ'] }],
  ['Fish (per kg)', 'BBQ', 3200, 'bbq', 15, { weighed: true }],
  ['Naan', 'Tandoor', 40, 'tandoor', 3, { program: 'GPR_NAAN', groups: ['GM_NAAN'] }],
  ['Roghni Naan', 'Tandoor', 80, 'tandoor', 4, { program: 'GPR_ROGHNI', groups: ['GM_NAAN'] }],
  ['Garlic Naan', 'Tandoor', 120, 'tandoor', 4, { program: 'GPR_ROGHNI' }],
  ['Fresh Lime', 'Drinks', 200, 'drinks', 3],
  ['Mint Margarita', 'Drinks', 350, 'drinks', 4],
  ['Raita', 'Sides', 120, 'counter', 1],
  ['Kheer', 'Desserts', 250, 'counter', 1],
  ['Chicken Handi', 'Handi', 1350, 'handi', 15],
  ['Daal Mash', 'Handi', 450, 'handi', 5],
];
const CATEGORIES = ['Karahi', 'BBQ', 'Tandoor', 'Drinks', 'Sides', 'Desserts', 'Handi'];
const FLOORS: Array<[string, string, Array<[string, number]>]> = [
  ['Main Hall', 'GZ_MAIN', [['T1', 4], ['T2', 4], ['T3', 4], ['T4', 4], ['T5', 4], ['T6', 6], ['T7', 6]]],
  ['Upper Hall', 'GZ_UPPER', [['T8', 4], ['T9', 4], ['T10', 4], ['T11', 4], ['T12', 6]]],
  ['Family Hall', 'GZ_FAMILY', [['Family 1', 10]]],
];

const slug = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
export const itemId = (name: string): string => {
  if (!ITEMS.some(([n]) => n === name)) throw new Error(`dine menu: no item ${name}`);
  return `DI_${slug(name)}`;
};
export const priceOf = (name: string): number => ITEMS.find(([n]) => n === name)![2] * 100;
export const stationOfItem = (name: string): StationKey => ITEMS.find(([n]) => n === name)![3];
export const tableId = (name: string): string => `DT_${slug(name)}`;
export const floorOf = (table: string): string => `DF_${FLOORS.findIndex(([, , ts]) => ts.some(([t]) => t === table))}`;
const TAX_CLASS = 'tc-sales';

export function dineMenu(): BranchConfig {
  const base = aBranchConfig();
  const s1 = base.stations[0]!;
  const plain = base.items.find((i) => i.item_id === 'I2')!;
  const station = (k: StationKey, o: Partial<BranchConfig['stations'][number]>) => ({
    ...s1,
    station_id: STATIONS[k].station_id,
    name: STATIONS[k].name,
    point_id: POINT,
    carry_times: [{ point_id: POINT, carry_ms: 0 }],
    ...o,
  });
  const items: ConfigItem[] = ITEMS.map(([name, category, price, st, cook, o], i) => ({
    ...plain,
    item_id: itemId(name),
    name,
    sort_order: i,
    category_id: `DC_${slug(category)}`,
    variant_group_id: null,
    variant_name: null,
    price_minor: price * 100,
    station_id: STATIONS[st].station_id,
    program_id: o?.program ?? null,
    cook_time_ms: cook * MIN,
    tax_class_id: TAX_CLASS,
    stock_time_ms: null,
    stock_draws: [],
    max_early_ms: 3_600_000,
    sale_unit: o?.weighed === true ? 'g' : 'piece',
    requires_weighing: o?.weighed === true,
    modifier_group_ids: o?.groups ?? [],
  }));
  const group = (id: string, name: string, max: number, options: Array<[string, number]>) => ({
    modifier_group_id: id,
    name,
    min_choices: 0,
    max_choices: max,
    sort_order: 0,
    has_plain_options: true,
    options: options.map(([n, rs], k) => ({ option_id: `${id}_${slug(n)}`, name: n, price_minor: rs * 100, max_quantity: 1, is_default: false, linked_item_id: null, sort_order: k })),
  });
  return {
    ...base,
    config_version: 1,
    tax_enabled: true,
    day_min_gap_hours: 0,
    tax_classes: [{ tax_class_id: TAX_CLASS, name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    points: [{ point_id: POINT, name: 'Pass', sort_order: 0, is_archived: false }],
    stations: [
      station('karahi', { capacity: 4 }),
      station('bbq', { capacity: 6 }),
      station('tandoor', {
        station_type: 'batch',
        capacity: 12,
        freshness_window_ms: 10 * MIN,
        programs: [
          { program_id: 'GPR_NAAN', name: 'Naan', cook_time_ms: 3 * MIN, is_archived: false },
          { program_id: 'GPR_ROGHNI', name: 'Roghni Naan', cook_time_ms: 4 * MIN, is_archived: false },
        ],
      }),
      station('drinks', { capacity: 6 }),
      station('counter', { capacity: 20, is_counter: true }), // ⚠️ 01a v2.14 / 03a v1.2.18 LN-5 (lead 2026-12-07): the one marked counter
      station('handi', { capacity: 4 }),
    ],
    stock_items: [],
    variant_groups: [],
    categories: CATEGORIES.map((name, i) => ({ category_id: `DC_${slug(name)}`, name, sort_order: i, availability_windows: [] })),
    modifier_groups: [
      group('GM_SPICE', 'Spice level', 1, [['Mild', 0], ['Medium', 0], ['Hot', 0]]),
      group('GM_BBQ', 'BBQ extras', 3, [['Extra chutney', 50], ['Extra onions', 0], ['Less spicy', 0]]),
      group('GM_NAAN', 'Naan', 1, [['Add butter', 20]]),
    ] as BranchConfig['modifier_groups'],
    items,
    floors: FLOORS.map(([name, zone, tables], f) => ({
      floor_id: `DF_${f}`,
      name,
      sort_order: f,
      zones: [{ zone_id: zone, name: name.replace(' Hall', ''), sort_order: 0, is_archived: false, routes: [], stock_items: [] }],
      tables: tables.map(([t, seats], j) => ({ table_id: tableId(t), name: t, seats, sort_order: j, zone_id: zone })),
    })) as BranchConfig['floors'],
    engine_settings: { ...base.engine_settings, table_lock_ttl_ms: 30 * MIN },
    billing: rushBilling(500),
  };
}

const ROLE_OF: Record<string, string> = { owner: 'R_OWNER', manager: 'R_MGR', cashier: 'R_CASH', order_taker: 'R_WAIT', pass: 'R_PASS' };

async function dineDirectory(): Promise<DirectoryInput> {
  const roles = DEFAULT_ROLES.filter((r) => r.default_key in ROLE_OF).map((r) => ({
    role_id: ROLE_OF[r.default_key]!,
    name: r.name,
    session_idle_ttl_ms: 8 * 3_600_000,
    permissions: r.grants.map((g) =>
      g.grant_type === 'allowed'
        ? { permission: g.permission, grant_type: 'allowed' as const, approver_role_id: null, approver_role_ids: [], scope: g.scope ?? 'branch' }
        : { permission: g.permission, grant_type: 'requires_approval' as const, approver_role_id: 'R_MGR', approver_role_ids: ['R_MGR'], scope: g.scope ?? 'branch' },
    ),
  }));
  const staff = await Promise.all(
    Object.values(PEOPLE).map(async (p) => ({
      staff_id: p.staff_id,
      display_name: p.name,
      pin_hash: await pinHash(p.pin),
      role_ids: [p.role],
      denied_permissions: [],
      lead_staff_id: p.lead,
      floor_ids: [] as string[],
      assigned_zone_ids: [...p.zones],
      assigned_table_ids: [] as string[],
    })),
  );
  return { ...(await aDirectory()), roles, staff } as unknown as DirectoryInput;
}

export interface DineDevice {
  token: string;
  device_id: string;
  device_type: 'tablet' | 'cashier_kiosk' | 'phone' | 'kds';
}
export interface DineHub {
  hub: TestHub;
  baseURL: string;
  tenant_id: string;
  branch_id: string;
  tablet1: DineDevice;
  tablet2: DineDevice;
  counter1: DineDevice;
  imranPhone: DineDevice;
  pass: DineDevice;
  kds: Record<Exclude<StationKey, 'counter' | 'handi'>, DineDevice>;
  /** the hub's print jobs after `mark`, rendered as the paper reads (kitchen tickets and slips: `station_id` set) */
  slips(mark: number): Array<{ kind: string; station_id: string | null; text: string }>;
  /** ⚠️ 03c v1.0.29 PQ17-1 (QA17-3): a ticket's kitchen paper rendered NOW, as the worker reads it when it sends the job */
  paperAtSend(ticket_id: string): string;
  mark(): number;
  minutes(n: number): void;
  state(): EngineState;
  /** the alerts raised since `since` (hub ms), with every staff recipient of every step */
  alerts(since: number): Array<{ kind: string; state: string; values: Record<string, unknown>; staff: string[] }>;
  now(): number;
  close(): Promise<void>;
}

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

const TABLET: DeviceProfileInput['screens'] = ['dine_in', 'takeaway', 'parking', 'cashier', 'manager'];
const KIOSK: DeviceProfileInput['screens'] = ['dine_in', 'takeaway', 'parking', 'cashier', 'manager'];
const PHONE: DeviceProfileInput['screens'] = ['dine_in', 'takeaway', 'parking', 'manager'];

/** `o.menu`: a spec's own change to the kit menu (⚠️ 02b v1.0.62 DN-B83: the layout gate's required choice and longer category row) */
export async function bootDineHub(o: { menu?: (m: BranchConfig) => BranchConfig } = {}): Promise<DineHub> {
  registerFiscalAdapter(noneAdapter);
  const port = await freePort();
  const hub = await createTestHub({ config: { advertised_host: '127.0.0.1', http_port: port } });
  Object.assign(hub.deps.secrets, cryptoSecrets);
  // dinner service: the day opens at 7:00 pm local, 9 h before the business day's end (04:00)
  const before = 9 * 3_600_000;
  const { now_ms, utc_offset_ms } = hubTime(hub.clock);
  hub.clock.advance(businessDayLatestMs(now_ms + before, 0, BUSINESS_DAY_END_LOCAL_MS_DEFAULT, utc_offset_ms) - before - now_ms);
  await seedDirectory(hub, await dineDirectory());
  openDay(hub, { menu: o.menu === undefined ? dineMenu() : o.menu(dineMenu()) });
  const branch_id = hub.deps.config.provisioned!.branch_id;
  const hubEvent = (event_type: string, payload: Record<string, unknown>) => {
    hub.clock.advance(1_000);
    hub.deps.writer.run((tx) => tx.append([{ stream_type: 'hub', stream_id: branch_id, event_type, schema_version: 1, payload, occurred_at: hub.clock.branchNow(), actor_id: null, device_id: 'hub-admin' } as EventDraft]));
  };
  // the kitchen printer and the counter printer: never reached (the jobs stay queued, the e2e renders them as text)
  hubEvent('PrinterSaved', { printer_id: 'PR_KITCHEN', name: 'Kitchen printer', connection: 'lan', address: '127.0.0.1:9', paper_width_mm: 80, archived: false });
  hubEvent('PrinterSaved', { printer_id: 'PR_COUNTER', name: 'Counter printer', connection: 'lan', address: '127.0.0.1:9', paper_width_mm: 80, archived: false });
  hubEvent('BillRouteSet', { scope: 'default', ref_id: '', printer_id: 'PR_COUNTER' });
  for (const k of ['karahi', 'bbq', 'tandoor', 'drinks'] as const) {
    hubEvent('StationOutputSet', { station_id: STATIONS[k].station_id, mode: 'both', printer_id: 'PR_KITCHEN', show_taker: true, show_order_id: false });
  }
  hubEvent('StationOutputSet', { station_id: STATIONS.handi.station_id, mode: 'printer', printer_id: 'PR_KITCHEN', show_taker: true, show_order_id: false });
  // the day's own config as the cloud's snapshot (the applied-config history a bill's pricing reads)
  {
    const cloud = hub.deps.configClient as StubConfigCloud;
    const provisioned = hub.deps.config.provisioned!;
    const confirmed = provisioned.confirmed_at;
    provisioned.confirmed_at = confirmed ?? hub.clock.branchNow();
    const cur = branchConfig()!;
    cloud.respondWithSnapshot({ ...cur, config_version: cur.config_version + 1 } as unknown as Record<string, unknown>);
    const result = await configPoller(hub.app).pollOnce();
    cloud.next = { kind: 'offline' };
    if (confirmed === undefined) delete provisioned.confirmed_at;
    else provisioned.confirmed_at = confirmed;
    if (result.outcome !== 'applied') throw new Error(`dine hub: config not applied (${JSON.stringify(result)})`);
  }
  const everyone = Object.values(PEOPLE).map((p) => p.staff_id);
  const tablet1 = pairDevice(hub, { type: 'tablet', name: 'Tablet 1', profile: { access: 'everyone', screens: TABLET } });
  const tablet2 = pairDevice(hub, { type: 'tablet', name: 'Tablet 2', profile: { access: 'everyone', screens: TABLET } });
  const counter1 = pairDevice(hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: { access: 'listed', staff_ids: everyone, screens: KIOSK } });
  const imranPhone = pairDevice(hub, { type: 'phone', ownerStaffId: PEOPLE.imran.staff_id, name: 'Imran phone', profile: { access: 'listed', staff_ids: [PEOPLE.imran.staff_id], screens: PHONE } });
  const pass = pairPassTablet(hub, { pointId: POINT, name: 'Pass tablet' });
  appendDeviceProfile(hub, pass.deviceId, { access: 'everyone', screens: ['pass'], point_id: POINT });
  const kdsOf = (k: StationKey) => pairDevice(hub, { type: 'kds', stationId: STATIONS[k].station_id, name: `${STATIONS[k].name} screen` });
  const kds = { karahi: kdsOf('karahi'), bbq: kdsOf('bbq'), tandoor: kdsOf('tandoor'), drinks: kdsOf('drinks') };
  // every print job's paper, rendered as the worker would at its creation (a ticket rendered later reads the lines' later state)
  const printed: Array<{ rowid: number; kind: string; station_id: string | null; text: string }> = [];
  const capture = (): void => {
    const last = printed.at(-1)?.rowid ?? 0;
    const rows = hub.deps.db.prepare('SELECT rowid, job_id, kind, station_id, payload, created_at, is_reprint FROM print_jobs WHERE rowid > ? ORDER BY rowid').all(last) as Array<{
      rowid: number;
      job_id: string;
      kind: string;
      station_id: string | null;
      payload: string;
      created_at: number;
      is_reprint: number;
    }>;
    if (rows.length === 0) return;
    // the capture is the printer: what it read is sent (03c PRINTED, so a later MOVED / WEIGHED slip follows it)
    hub.deps.db.prepare('UPDATE print_jobs SET sent_at = ? WHERE rowid > ? AND sent_at IS NULL').run(hub.clock.branchNow(), last);
    const ctx = { db: hub.deps.db, state: hub.deps.state.get() as EngineState, now: hub.clock.branchNow(), utc_offset_ms: hubTime(hub.clock).utc_offset_ms, width_cols: 48 as const };
    for (const r of rows) {
      const p = JSON.parse(r.payload) as Record<string, unknown>;
      const is_reprint = r.is_reprint === 1;
      let doc: Doc | null = null;
      if (r.kind === 'document') doc = (p['doc'] as Doc | undefined) ?? null;
      else if (r.kind === 'kitchen' || r.kind === 'reprint') doc = renderJob(ctx, { kind: r.kind, ticket_id: p['ticket_id'] as string, is_reprint });
      else if (r.kind === 'cancel')
        doc = renderJob(ctx, { kind: 'cancel', job_id: r.job_id, created_at: r.created_at, ticket_id: p['ticket_id'] as string, order_item_id: p['order_item_id'] as string, units: (p['units'] as number | null) ?? null, is_reprint, ...(p['slip'] === 'moved' || p['slip'] === 'refunded' ? { slip: p['slip'] } : {}) }); // ⚠️ 03c v1.0.26 PQ14-1: as the worker
      else if (r.kind === 'first') doc = renderJob(ctx, { kind: 'first', ticket_id: p['ticket_id'] as string, order_item_ids: p['order_item_ids'] as string[], reason: p['reason'] as 'boost', is_reprint, ...(p['slip'] === 'table_moved' || p['slip'] === 'weighed' ? { slip: p['slip'] } : {}), ...(typeof p['from'] === 'string' ? { from: p['from'] } : {}), ...(typeof p['to'] === 'string' ? { to: p['to'] } : {}) });
      printed.push({ rowid: r.rowid, kind: r.kind, station_id: r.station_id, text: doc === null ? '' : renderText(doc, 48) });
    }
  };
  hub.deps.writer.addAfterCommit(() => capture());
  await hub.app.listen({ host: '127.0.0.1', port });
  // the kitchen's own ticks (fires, running late), as boot registers them (03a §6.2, §6.2a): the test hub has none
  for (const t of [firesTick, firesAlertsTick, firesAlertsPriorityTick]) if (!registeredTicks().some((r) => r.name === t.name)) registerTick(t);
  const stopTick = startTickLoop(hub.deps, hub.app.log);
  const dev = (d: { deviceId: string; token: string }, device_type: DineDevice['device_type']): DineDevice => ({ token: d.token, device_id: d.deviceId, device_type });
  return {
    hub,
    baseURL: `http://127.0.0.1:${port}`,
    tenant_id: 'tenant-a',
    branch_id,
    tablet1: dev(tablet1, 'tablet'),
    tablet2: dev(tablet2, 'tablet'),
    counter1: dev(counter1, 'cashier_kiosk'),
    imranPhone: dev(imranPhone, 'phone'),
    pass: dev(pass, 'tablet'),
    kds: { karahi: dev(kds.karahi, 'kds'), bbq: dev(kds.bbq, 'kds'), tandoor: dev(kds.tandoor, 'kds'), drinks: dev(kds.drinks, 'kds') },
    mark: () => {
      capture();
      return hub.deps.db.prepare('SELECT COALESCE(MAX(rowid), 0) FROM print_jobs').pluck().get() as number;
    },
    slips: (mark) => {
      capture();
      return printed.filter((r) => r.rowid > mark).map(({ kind, station_id, text }) => ({ kind, station_id, text }));
    },
    paperAtSend: (ticket_id) => {
      const doc = renderJob({ db: hub.deps.db, state: hub.deps.state.get() as EngineState, now: hub.clock.branchNow(), utc_offset_ms: hubTime(hub.clock).utc_offset_ms, width_cols: 48 }, { kind: 'kitchen', ticket_id, is_reprint: false });
      return doc === null ? '' : renderText(doc, 48);
    },
    minutes: (n) => hub.clock.advance(n * MIN),
    state: () => hub.deps.state.get() as EngineState,
    now: () => hub.clock.branchNow(),
    alerts: (since: number) =>
      (hub.deps.db.prepare('SELECT alert_id, kind, state, values_json FROM alerts WHERE raised_at >= ? ORDER BY raised_at').all(since) as Array<{ alert_id: string; kind: string; state: string; values_json: string }>).map((a) => ({
        kind: a.kind,
        state: a.state,
        values: JSON.parse(a.values_json) as Record<string, unknown>,
        staff: (hub.deps.db.prepare('SELECT DISTINCT staff_id FROM alert_recipients WHERE alert_id = ? AND staff_id IS NOT NULL').all(a.alert_id) as Array<{ staff_id: string }>).map((r) => r.staff_id),
      })),
    close: async () => {
      stopTick();
      await hub.close();
    },
  };
}

/// <reference types="node" />
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ApiError, Cloud, cookOrders, HubAdmin, Staff, type HubCtx } from './api';
import { hubSqlite } from './hubdb';
import {
  DESK_DEVICES,
  DESK_SETUP_FILE,
  DINE_DEVICES,
  DINE_SETUP_FILE,
  OWNER,
  PEOPLE,
  ROLE_NAME,
  PORTS,
  QA,
  readJson,
  SCENARIO_FILE,
  setupState,
  sleep,
  SLIPS,
  wallNow,
  writeJson,
  deviceOrigin,
  pinOf,
  type DevicePlan,
  type DineState,
  type PairedDevice,
  type SetupState,
} from './env';
import { ITEMS, MODIFIER_GROUPS, type ModifierGroupSeed } from './menu';

// QA-only DINE-IN kit (owner 2026-12-03, lane-05/qa-local-setup). Generic demo data, demo PINs. Three steps:
//   setup  — run ONCE on top of the desk baseline (qa.sh builds the dine-in baseline from it, so the desk scenarios
//            stay as they are): through the cloud OWNER API a zone per floor, an archived table, two waiter teams
//            (reports_to: Bilal → Imran, Owais → Nadia) each with its own zones (assignments, 01b B-2), Kashif (default
//            role Pass), a Drinks station, the dine-in items (weighed fish, drinks, a fast BBQ item) and modifier groups,
//            the table lock timeout; then on the hub (hub admin on Counter 2, Arsalan): a KDS per station and the Pass
//            tablet paired, every station on screen + kitchen printer
//   seed   — mid-service, only through hub commands, each by the person who would do it on their own device
//   sheet  — the DINE-IN QA SHEET (`qa.sh prompt-dinein` writes it to qa-local/DINEIN-QA-SHEET.md with localhost URLs)

const MIN = 60_000;
const hubBase = `http://127.0.0.1:${PORTS.hub}`;
const LOCK_TTL_MS = 30 * MIN;

// dine-in round 2: the desk baseline's floors are renamed here (the desk scenarios keep theirs): three floors
// Ground, Family Hall, Rooftop
const FLOOR_RENAME: Record<string, string> = { 'Main Hall': 'Ground', 'Upper Hall': 'Rooftop' };
const ZONES: Array<{ floor: string; zone: string }> = [
  { floor: 'Ground', zone: 'Ground' },
  { floor: 'Rooftop', zone: 'Rooftop' },
  { floor: 'Family Hall', zone: 'Family' },
];
const ARCHIVED = { name: 'T15', floor: 'Rooftop', seats: 4 };
const TEAMS: Record<string, { lead: string; zones: string[] }> = {
  Bilal: { lead: 'Imran', zones: ['Ground', 'Family'] },
  Owais: { lead: 'Nadia', zones: ['Rooftop'] },
};
/** 05a v1.0.12 OT-1: the "Order taker tablet" preset — tablet, everyone, Dine in only */
const ORDER_TAKER_TABLETS = ['tablet1', 'tablet2'];
interface DineItem {
  name: string;
  category: string;
  price: number;
  station: string;
  cook_min: number;
  weighed?: boolean;
}
const DINE_ITEMS: DineItem[] = [
  { name: 'Fresh Lime', category: 'Drinks', price: 200, station: 'Drinks', cook_min: 3 },
  { name: 'Mint Margarita', category: 'Drinks', price: 350, station: 'Drinks', cook_min: 4 },
  // 01a §6.14 / 01c V18: sale_unit g, the price is per 1,000 g; the weight is set on the line (SetLineWeight)
  { name: 'Fish (per kg)', category: 'BBQ', price: 3200, station: 'BBQ', cook_min: 15, weighed: true },
  // a 1-minute item: started on the BBQ screen and never bumped, so it runs late a minute after the seed
  { name: 'Chicken Wings ×6', category: 'BBQ', price: 900, station: 'BBQ', cook_min: 1 },
];
// the dine-in kit's own group; 'Spice level' and 'Naan' come from the desk baseline (menu.ts MODIFIER_GROUPS)
const GROUPS: ModifierGroupSeed[] = [
  { name: 'BBQ extras', max: 3, options: [['Extra chutney', 50], ['Extra onions', 0], ['Less spicy', 0]], links: [{ kind: 'category', name: 'BBQ' }] },
];
const UNAVAILABLE = 'Beef Nihari';

// ------------------------------------------------------------------------------------------------ setup
async function pair(admin: HubAdmin, d: DevicePlan, st: SetupState): Promise<PairedDevice> {
  const req = await fetch(`${hubBase}/pair/requests`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ device_name: d.name }) });
  const r = ((await req.json()) as { data: { request_id: string; display_code: string; poll_secret: string } }).data;
  const profile =
    d.type === 'kds'
      ? { station_id: st.stations[d.station!]! }
      : { access: 'listed', screens: d.screens!, staff_ids: d.listed!.map((n) => st.staff[n]!), ...(d.screens!.includes('pass') ? { point_id: st.point_id } : {}) };
  for (let i = 0; ; i += 1) {
    try {
      await admin.command('ApprovePairingRequest', { request_id: r.request_id, display_code: r.display_code, device_type: d.type, device_name: d.name, ...profile });
      break;
    } catch (e) {
      // the new station / Kashif may still be on their way from the cloud
      if (i < 45 && e instanceof ApiError && e.status < 500) {
        await sleep(2_000);
        continue;
      }
      throw e;
    }
  }
  const polled = await fetch(`${hubBase}/pair/requests/${r.request_id}`, { headers: { 'x-poll-secret': r.poll_secret } });
  const p = ((await polled.json()) as { data: { device_token: string; device_id: string; device_type: PairedDevice['device_type'] } }).data;
  return { key: d.key, device_id: p.device_id, token: p.device_token, device_type: p.device_type };
}

async function setupDine(): Promise<void> {
  const st = readJson<SetupState>(DESK_SETUP_FILE);
  const c = new Cloud();
  await c.login(OWNER.email, OWNER.password);
  const branch_id = st.branch_id;
  const b = `/v1/admin/branches/${branch_id}`;

  // zones (one per floor) and the archived table
  const { floors } = await c.call<{ floors: Array<{ floor_id: string; name: string; tables: Array<{ table_id: string; name: string; seats: number | null }> }> }>('GET', `${b}/floors`);
  for (const f of floors) {
    const to = FLOOR_RENAME[f.name];
    if (to === undefined) continue;
    await c.call('PATCH', `${b}/floors/${f.floor_id}`, { name: to });
    f.name = to;
  }
  const zones: Record<string, string> = {};
  const table_zone: Record<string, string> = {};
  const seats: Record<string, number> = {};
  const tables = { ...st.tables };
  for (const [i, z] of ZONES.entries()) {
    const floor = floors.find((f) => f.name === z.floor)!;
    const { zone } = await c.call<{ zone: { zone_id: string } }>('POST', `${b}/zones`, { floor_id: floor.floor_id, name: z.zone, sort_order: i });
    zones[z.zone] = zone.zone_id;
    for (const t of floor.tables) {
      await c.call('PATCH', `${b}/tables/${t.table_id}`, { zone_id: zone.zone_id });
      table_zone[t.name] = z.zone;
      seats[t.name] = t.seats ?? 0;
    }
    if (z.floor === ARCHIVED.floor) {
      const { table } = await c.call<{ table: { table_id: string } }>('POST', `${b}/tables`, { floor_id: floor.floor_id, name: ARCHIVED.name, seats: ARCHIVED.seats, sort_order: 99, zone_id: zone.zone_id });
      await c.call('PATCH', `${b}/tables/${table.table_id}`, { archived: true });
      tables[ARCHIVED.name] = table.table_id;
      table_zone[ARCHIVED.name] = z.zone;
      seats[ARCHIVED.name] = ARCHIVED.seats;
    }
  }

  // the two waiter teams with their zones (Kashif, default role Pass, and the Pass tablet come from the desk setup)
  const staff = { ...st.staff };
  const list = await c.call<{ staff: Array<{ staff_id: string; version: string }> }>('GET', '/v1/admin/staff');
  for (const [name, t] of Object.entries(TEAMS)) {
    const me = list.staff.find((s) => s.staff_id === staff[name])!;
    await c.call('PATCH', `/v1/admin/staff/${me.staff_id}`, {
      expected_version: me.version,
      reports_to: [{ branch_id, lead_staff_id: staff[t.lead]! }],
      assignments: [{ branch_id, zone_ids: t.zones.map((z) => zones[z]!), table_ids: [] }],
    });
  }

  // the Drinks station (made to order on its own KDS: a kitchen station, NOT is_counter — 01a v2.15), the dine-in
  // items, the modifier groups
  const stations = { ...st.stations };
  const { station } = await c.call<{ station: { station_id: string } }>('POST', `${b}/stations`, { name: 'Drinks', station_type: 'slot', capacity: 6 });
  stations['Drinks'] = station.station_id;
  const menu = await c.call<{ tax_classes: Array<{ tax_class_id: string; name: string }>; categories: Array<{ category_id: string; name: string }>; variant_groups: Array<{ variant_group_id: string; name: string }> }>('GET', '/v1/admin/menu');
  const tax = menu.tax_classes.find((t) => t.name === 'Sales tax')!.tax_class_id;
  const cat = (n: string) => menu.categories.find((x) => x.name === n)!.category_id;
  const items = { ...st.items };
  for (const [i, it] of DINE_ITEMS.entries()) {
    const { item } = await c.call<{ item: { item_id: string } }>('POST', '/v1/admin/menu-items', {
      category_id: cat(it.category),
      tax_class_id: tax,
      name: it.name,
      sort_order: 100 + i,
      price_minor: it.price * 100,
      serve_mode: 'sync',
      cook_time_ms: it.cook_min * MIN,
      sale_unit: it.weighed === true ? 'g' : 'piece',
      requires_weighing: it.weighed === true,
      routes: [{ branch_id, station_id: stations[it.station]!, program_id: null, stock_program_id: null, price_minor_override: null }],
    });
    items[it.name] = item.item_id;
  }
  const options: Record<string, string> = {};
  const groups: Record<string, string[]> = {};
  const item_groups: Record<string, string[]> = {};
  const { modifier_groups: existing } = await c.call<{ modifier_groups: Array<{ name: string; options: Array<{ option_id: string; name: string }> }> }>('GET', '/v1/admin/modifier-groups');
  for (const [i, g] of [...MODIFIER_GROUPS, ...GROUPS].entries()) {
    const target = (l: (typeof g.links)[number]) => (l.kind === 'category' ? cat(l.name) : l.kind === 'variant_group' ? menu.variant_groups.find((v) => v.name === l.name)!.variant_group_id : items[l.name]!);
    const modifier_group =
      existing.find((x) => x.name === g.name) ??
      (
        await c.call<{ modifier_group: { options: Array<{ option_id: string; name: string }> } }>('POST', '/v1/admin/modifier-groups', {
          name: g.name,
          min_choices: 0,
          max_choices: g.max,
          sort_order: i,
          options: g.options.map(([name, rs], k) => ({ name, price_minor: rs * 100, sort_order: k })),
          links: g.links.map((l) => ({ target_kind: l.kind, target_id: target(l), mode: 'attach' })),
        })
      ).modifier_group;
    for (const o of modifier_group.options) options[o.name] = o.option_id;
    groups[g.name] = g.options.map(([n, rs]) => (rs > 0 ? `${n} +${rs}` : n));
    // which items show the group (for the sheet)
    const all = [...ITEMS.map((x) => ({ name: x.name, category: x.category, group: x.variant?.group })), ...DINE_ITEMS.map((x) => ({ name: x.name, category: x.category, group: undefined }))];
    for (const x of all) {
      const hit = g.links.some((l) => (l.kind === 'category' && l.name === x.category) || (l.kind === 'variant_group' && l.name === x.group) || (l.kind === 'item' && l.name === x.name));
      if (hit) (item_groups[x.name] ??= []).push(g.name);
    }
  }

  // the table lock timeout (QA: 30 min, so the seeded lock is still there when QA starts; product default 10 min)
  const { branch: settings } = await c.call<{ branch: { version: string } }>('GET', `${b}/settings`);
  await c.call('PATCH', `${b}/settings`, { expected_version: settings.version, table_lock_ttl_ms: LOCK_TTL_MS });
  console.log('cloud: floors Ground / Family Hall / Rooftop, 3 zones, T15 archived, 2 waiter teams, Drinks station, 4 items, 3 modifier groups, lock timeout 30 min');

  // hub: wait for the Drinks station, then pair the KDS screens and the Pass tablet (hub admin on Counter 2, Arsalan)
  for (let i = 0; ; i += 1) {
    const db = hubSqlite();
    try {
      const row = db.prepare(`SELECT s.body FROM branch_config c JOIN config_snapshots s ON s.snapshot_hash = c.snapshot_hash`).get() as { body: string } | undefined;
      if (row?.body.includes(station.station_id) === true) {
        if (!row.body.includes(`${LOCK_TTL_MS}`)) console.warn('note: the lock timeout is not in this config snapshot yet');
        break;
      }
    } finally {
      db.close();
    }
    if (i > 120) throw new Error('the hub never applied the dine-in config');
    await sleep(1_000);
  }
  const next: SetupState = { ...st, staff, stations, items, tables };
  const ctx: HubCtx = { base: hubBase, tenant_id: st.tenant_id, branch_id };
  const c2 = st.devices['counter2']!;
  const admin = await HubAdmin.onDevice(ctx, { token: c2.token, device_id: c2.device_id }, st.owner_staff_id, OWNER.pin);
  const devices = { ...st.devices };
  for (const d of DINE_DEVICES) {
    devices[d.key] = await pair(admin, d, next);
    console.log(`paired ${d.name} (${d.type})`);
  }
  // 05a v1.0.12 OT-1: Tablet 1 / Tablet 2 get the "Order taker tablet" preset (everyone, Dine in only: no takeaway /
  // parking, no tab bar), as the owner would pick it in the device form
  for (const key of ORDER_TAKER_TABLETS) {
    const db = hubSqlite();
    let version: number;
    try {
      version = (db.prepare('SELECT profile_version FROM device_profiles WHERE device_id = ?').get(devices[key]!.device_id) as { profile_version: number }).profile_version;
    } finally {
      db.close();
    }
    await admin.command('SetDeviceProfile', { device_id: devices[key]!.device_id, expected_version: version, access: 'everyone', screens: ['dine_in'] });
    console.log(`${key}: Order taker tablet preset (everyone, Dine in only)`);
  }
  // every kitchen station on its screen AND the kitchen printer (03c: a ticket per fire → a slip file)
  for (const [name, station_id] of Object.entries(stations)) {
    if (name === 'Counter') continue;
    await admin.command('SetStationOutput', { station_id, mode: 'both', printer_id: st.printers.kitchen, show_taker: true, show_order_id: true });
  }
  await admin.logout();
  const dine: DineState = { zones, table_zone, seats, archived_table: ARCHIVED.name, options, groups, item_groups, assigned: Object.fromEntries(Object.entries(TEAMS).map(([n, t]) => [n, t.zones])), leads: Object.fromEntries(Object.entries(TEAMS).map(([n, t]) => [n, t.lead])) };
  writeJson(DINE_SETUP_FILE, { ...next, devices, dine });
  console.log('dine-in baseline set up');
}

// ------------------------------------------------------------------------------------------------ seed
/** [item, quantity (null = weighed, no weight yet), modifier options?, kitchen note?] */
type Line = [string, number | null, string[]?, string?];
interface FloorRow {
  table: string;
  zone: string;
  seats: number;
  state: string;
  holder: string;
  on_it: string[];
  note?: string;
  cash_minor?: number | null;
  card_minor?: number | null;
  paid_minor?: number;
}
interface BillRead {
  splits: Array<{ split_no: number; state: string; balance_minor: number; totals: { cash: { total_minor: number }; digital: { total_minor: number } }; payments: Array<{ direction: string; amount_minor: number }> }>;
  totals_by_mode?: Array<{ mode_id: string; total_minor: number }>;
}

async function seed(): Promise<void> {
  const st = setupState();
  const dine = st.dine!;
  const ctx: HubCtx = { base: hubBase, tenant_id: st.tenant_id, branch_id: st.branch_id };
  const dev = (key: string) => ({ token: st.devices[key]!.token, device_id: st.devices[key]!.device_id });
  const person = (name: string, device: string) => new Staff(ctx, name, st.staff[name]!, pinOf(name), dev(device)).signIn();
  const tableId = (n: string) => st.tables[n]!;
  let n = 0;
  const oid = (p: string) => `QA-${p.replace(/\W/g, '')}-${wallNow().toString(36)}-${++n}`;
  const lines = (order_id: string, ls: Line[]) =>
    ls.map(([name, quantity, opts, note], i) => ({
      order_item_id: `${order_id}-L${i}`,
      item_id: st.items[name] ?? (() => { throw new Error(`no item ${name}`); })(),
      ...(quantity === null ? {} : { quantity }),
      ...(opts === undefined ? {} : { options: opts.map((o) => ({ option_id: dine.options[o]!, quantity: 1 })) }),
      ...(note === undefined ? {} : { kitchen_note: note }),
    }));
  const say = (ls: Line[]) => ls.map(([name, q, opts, note]) => `${q === null ? `${name} (WAITING FOR WEIGHT)` : name.includes('per kg') ? `${name} ${q} g` : `${q} × ${name}`}${opts === undefined ? '' : ` (${opts.join(', ')})`}${note === undefined ? '' : ` [kitchen note: ${note}]`}`).join(', ');

  // the day and Sana's shift (Counter 1 drawer); Beef Nihari off (86) by Arsalan in hub admin
  const owner = await person('Arsalan', 'counter2');
  await owner.ok('OpenBusinessDay', {});
  const sana = await person('Sana', 'counter1');
  await sana.ok('OpenShift', { float_minor: 5_000_00, as_drawer: true });
  {
    const admin = await HubAdmin.onDevice(ctx, dev('counter2'), st.owner_staff_id, OWNER.pin);
    await admin.command('SetItemAvailability', { item_id: st.items[UNAVAILABLE]!, is_available: false });
    await admin.logout();
  }
  const bilal = await person('Bilal', 'tablet1');
  const owais = await person('Owais', 'tablet2');
  const kashif = await person('Kashif', 'passTablet');

  const rows: FloorRow[] = [];
  const seatingOf: Record<string, string> = {};
  const row = (table: string, holder: string, state: string, on_it: string[], note?: string): FloorRow => {
    const parts = table.split(' + ');
    const seats = parts.reduce((a, t) => a + (dine.seats[t] ?? 0), 0);
    const r: FloorRow = { table, zone: dine.table_zone[parts[0]!]!, seats, state, holder, on_it, ...(note === undefined ? {} : { note }) };
    rows.push(r);
    return r;
  };
  async function open(who: Staff, table: string, party: number): Promise<string> {
    const r = await who.ok('OpenTable', { table_id: tableId(table), party_size: party });
    seatingOf[table] = r['seating_id'] as string;
    return seatingOf[table]!;
  }
  async function round(who: Staff, table: string, ls: Line[], o: { hold?: true } = {}): Promise<string> {
    const order_id = oid(table);
    await who.ok('SubmitOrder', { order_id, order_type: 'dine_in', table_id: tableId(table), seating_id: seatingOf[table]!, ...(o.hold === true ? { hold: true } : {}), lines: lines(order_id, ls) });
    return order_id;
  }
  /**
   * every unit of the order's item lines, read back from the hub (D1-1, 02b §3.2 step 4a: a piece line of n > 1 on a
   * slot / batch station is stored as n parts `<id>`, `<id>-p2` … `<id>-pn`; marking only `<id>` left n − 1 units in
   * the kitchen)
   */
  async function unitIds(order_id: string): Promise<string[]> {
    const v = await kashif.query<{ lines: Array<{ order_item_id: string; line_kind: string }> }>(`order-view?order_id=${encodeURIComponent(order_id)}`);
    return v.lines.filter((l) => l.line_kind === 'item').map((l) => l.order_item_id);
  }
  /**
   * the kitchen cooks the round (Start / Done as each line fires: cookOrders), then Kashif's Ready at the Pass — all
   * units (⚠️ 03b v1.0.23 KQ1-2: Ready no longer forces a Done)
   */
  async function ready(order_id: string, _ls: Line[]) {
    await cookOrders(kashif, [order_id], Object.values(st.stations));
    // QA17 (as rush): no order_item_ids = every line at the Pass. A Counter ("Ready at once", 01a CS-2) line never
    // reaches the Pass, so naming it is ITEM_WRONG_STAGE; an order of Counter lines only has nothing at the Pass (same code)
    const r = await kashif.command('MarkReadyToServe', { order_id, point_id: st.point_id });
    if (r.status >= 300 && r.body.error?.code !== 'ITEM_WRONG_STAGE') throw new Error(`MarkReadyToServe ${order_id} → ${r.status} ${JSON.stringify(r.body.error)}`);
  }
  async function served(who: Staff, order_id: string, _ls: Line[]) {
    await who.ok('MarkServed', { lines: [{ order_id, order_item_ids: await unitIds(order_id) }] });
  }
  const billOf = (table: string) => sana.query<BillRead>(`bill?seating_id=${encodeURIComponent(seatingOf[table]!)}`);

  // ---------------- Ground zone (Bilal's team)
  // T1: eating, 2 rounds — round 1 cooked and served, round 2 cooking
  const t1r1: Line[] = [['Chicken Karahi — Half', 1, ['Hot']], ['Naan', 4, ['Add butter']], ['Raita', 1], ['Soft drink', 2]];
  // QA17: round 2 (cooking) carries an Urdu kitchen note ("مرچ کم" = less chilli) for the KDS / kitchen slip / receipt check
  const t1r2: Line[] = [['Seekh Kabab ×6', 1, ['Extra chutney'], 'مرچ کم'], ['Garlic Naan', 2]];
  await open(bilal, 'T1', 4);
  const t1a = await round(bilal, 'T1', t1r1);
  await ready(t1a, t1r1);
  await served(bilal, t1a, t1r1);
  await round(bilal, 'T1', t1r2);
  const t1 = row('T1', 'Bilal', 'eating — round 2 cooking', [`round 1 (cooked, served): ${say(t1r1)}`, `round 2 (cooking): ${say(t1r2)}`]);
  // T2: a held round (on the bill, not sent to the kitchen)
  const t2r1: Line[] = [['Daal Mash', 1], ['Roghni Naan', 2], ['Lassi — Sweet', 2]];
  const t2r2: Line[] = [['Kheer', 2], ['Gulab Jamun ×2', 1]];
  await open(bilal, 'T2', 2);
  const t2a = await round(bilal, 'T2', t2r1);
  await ready(t2a, t2r1);
  await served(bilal, t2a, t2r1);
  await round(bilal, 'T2', t2r2, { hold: true });
  row('T2', 'Bilal', 'eating — HELD round not sent', [`round 1 (cooked, served): ${say(t2r1)}`, `round 2 HELD (on the bill, not sent to the kitchen): ${say(t2r2)}`]);
  // T3: seated, Bilal has it open on Tablet 1 (locked: Owais / Sana get "locked by Bilal")
  await open(bilal, 'T3', 3);
  row('T3', 'Bilal', 'seated, LOCKED by Bilal on Tablet 1', ['nothing ordered yet'], `test it FIRST from Tablet 2 (Owais) or Counter 1: ANY sign-in on Tablet 1 ends Bilal's seeded session and releases ALL his locks (T1, T2, T3, T4, T5, Family 1). Re-make: Bilal on Tablet 1 opens T3. Lock timeout ${LOCK_TTL_MS / MIN} min; idle sign-out 15 min`);
  // T4: cooking, handover from Bilal to Owais pending
  const t4r1: Line[] = [['Mutton Karahi — Full', 1, ['Medium']], ['Roghni Naan', 4], ['Mint Margarita', 2]];
  await open(bilal, 'T4', 4);
  await round(bilal, 'T4', t4r1);
  await bilal.ok('RequestTableHandover', { table_id: tableId('T4'), seating_id: seatingOf['T4']!, to_staff_id: st.staff['Owais']!, note: 'my shift ends, please take T4' });
  row('T4', 'Bilal → Owais (handover PENDING: Owais accepts / declines)', 'ordered — cooking', [`round 1 (cooking): ${say(t4r1)}`]);
  // T5 + T6: merged, the food ready at the Pass (not served yet)
  const t5r1: Line[] = [['White Karahi', 1, ['Mild']], ['Chicken Tikka', 2, ['Extra onions']], ['Naan', 6], ['Fresh Lime', 4]];
  await open(bilal, 'T5', 8);
  await bilal.ok('MergeTables', { into_table_id: tableId('T5'), into_seating_id: seatingOf['T5']!, table_id: tableId('T6'), table_seating_id: null });
  seatingOf['T6'] = seatingOf['T5']!;
  const t5a = await round(bilal, 'T5', t5r1);
  await ready(t5a, t5r1);
  row('T5 + T6', 'Bilal', 'MERGED — food READY at the Pass, not served', [`round 1 (ready to serve): ${say(t5r1)}`]);
  row('T7', '—', 'FREE', []);

  // ---------------- Family zone (Bilal's team): the large table, weighed fish
  const f1r1: Line[] = [['Fish (per kg)', 1500], ['Mutton Karahi — Half', 1, ['Hot']], ['Chicken Karahi — Full', 1, ['Mild']], ['Roghni Naan', 10], ['Lassi — Salted', 4], ['Fresh Lime', 4]];
  await open(bilal, 'Family 1', 10);
  const f1a = await round(bilal, 'Family 1', f1r1);
  await ready(f1a, f1r1);
  await served(bilal, f1a, f1r1);
  row('Family 1', 'Bilal', 'eating (large party, 10)', [`round 1 (cooked, served): ${say(f1r1)}`]);
  row('Family 2', '—', 'FREE', []);

  // ---------------- Rooftop zone (Owais's team)
  // T8: the running-late item (BBQ screen starts the wings, nobody bumps them)
  const t8r1: Line[] = [['Chicken Wings ×6', 1, ['Less spicy']]];
  await open(owais, 'T8', 2);
  const t8a = await round(owais, 'T8', t8r1);
  {
    const k = dev('kdsBbq');
    const s = await fetch(`${hubBase}/auth/station`, { method: 'POST', headers: { authorization: `Bearer ${k.token}`, 'content-type': 'application/json' }, body: '{}' });
    const session = ((await s.json()) as { data: { session_token: string } }).data.session_token;
    let started = false;
    for (let i = 0; i < 60 && !started; i += 1) {
      const res = await fetch(`${hubBase}/commands/start-item`, {
        method: 'POST',
        headers: { authorization: `Bearer ${k.token}`, 'x-session-token': session, 'content-type': 'application/json' },
        body: JSON.stringify({ command_id: oid('start'), tenant_id: st.tenant_id, branch_id: st.branch_id, command_type: 'StartItem', payload: { order_item_id: `${t8a}-L0` }, occurred_at: wallNow(), actor_id: null, device_id: k.device_id }),
      });
      if (res.ok) started = true;
      else await sleep(2_000);
    }
    if (!started) console.warn('T8: the wings never started on the BBQ screen (not fired?)');
  }
  row('T8', 'Owais', 'ordered — RUNNING LATE', [`round 1 (cooking on the BBQ screen since the seed, 1-min item, never bumped): ${say(t8r1)}`], 'red late on the BBQ KDS ~1 min after the seed; the late alert (slip warning) reaches Owais ~2 min after the seed (T1 and T4 get one too: their cooking rounds pass their target)');
  // T9: bill asked
  const t9r1: Line[] = [['Chicken Karahi — Full', 1, ['Medium']], ['Naan', 6], ['Raita', 2], ['Soft drink', 4]];
  await open(owais, 'T9', 4);
  const t9a = await round(owais, 'T9', t9r1);
  await ready(t9a, t9r1);
  await served(owais, t9a, t9r1);
  await owais.ok('RequestBill', { table_id: tableId('T9'), seating_id: seatingOf['T9']! });
  // Ask for bill never prints (desk QA round 7, 05 v1.0.59): no check bill on T9
  row('T9', 'Owais', 'BILL ASKED', [`round 1 (cooked, served): ${say(t9r1)}`]);
  // T10: paid in cash, waiting to be cleaned
  const t10r1: Line[] = [['Chicken Handi', 1, ['Medium']], ['Naan', 3], ['Mineral water', 1]];
  await open(owais, 'T10', 2);
  const t10a = await round(owais, 'T10', t10r1);
  await ready(t10a, t10r1);
  await served(owais, t10a, t10r1);
  await owais.ok('RequestBill', { table_id: tableId('T10'), seating_id: seatingOf['T10']! });
  let t10paid = 0;
  {
    const ref = { seating_id: seatingOf['T10']! };
    const bill = await billOf('T10');
    const s = bill.splits[0]!;
    const due = bill.totals_by_mode?.find((t) => t.mode_id === 'cash')?.total_minor ?? s.totals.cash.total_minor;
    await sana.ok('AddPayment', { bill_ref: ref, split_no: s.split_no, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due });
    const after = await billOf('T10');
    await sana.ok('CloseSplit', { bill_ref: ref, split_no: s.split_no, expected_total_minor: after.splits[0]!.totals.cash.total_minor });
    t10paid = due;
  }
  row('T10', 'Owais', 'NEEDS CLEANING (paid in cash by Sana)', [`round 1 (served, paid): ${say(t10r1)}`]).paid_minor = t10paid;
  // T11: the weighed fish waiting for its weight (Sana / a cashier sets it: SetLineWeight)
  const t11r1: Line[] = [['Fish (per kg)', null], ['Daal Chana', 1], ['Kulcha', 3]];
  await open(owais, 'T11', 3);
  let t11note = 'the fish line waits for a weight: a cashier (Sana) weighs it (set-line-weight; order takers cannot)';
  try {
    await round(owais, 'T11', t11r1);
  } catch (e) {
    t11note = `could not seed the fish without a weight (${(e as Error).message}); sent with 1,000 g`;
    t11r1[0] = ['Fish (per kg)', 1000];
    await round(owais, 'T11', t11r1);
  }
  row('T11', 'Owais', 'ordered — cooking', [`round 1: ${say(t11r1)}`], t11note);
  for (const t of ['T12', 'T13', 'T14']) row(t, '—', 'FREE', []);
  row(dine.archived_table, '—', 'ARCHIVED (owner app) — must not show anywhere', []);

  // ---------------- Call waiter: Sana at the counter, T1 wants water → Bilal's team
  await sana.ok('CallWaiter', { table_id: tableId('T1'), seating_id: seatingOf['T1']!, chip: 'water' });
  t1.note = 'CALL WAITER (water) raised by Sana at the counter → Bilal; it closes by itself after 5 min';

  // the bill so far, read back from the hub's own bill view
  for (const r of rows) {
    const first = r.table.split(' + ')[0]!;
    if (seatingOf[first] === undefined || r.table === 'T3') continue;
    const v = await billOf(first).catch(() => null);
    if (v === null) continue;
    r.cash_minor = v.totals_by_mode?.find((t) => t.mode_id === 'cash')?.total_minor ?? null;
    r.card_minor = v.totals_by_mode?.find((t) => t.mode_id === 'card')?.total_minor ?? null;
  }
  // Bilal stays signed in on Tablet 1 (his lock on T3 lives with his session); the others sign out
  for (const s of [sana, owais, kashif, owner]) await s.logout();
  writeJson(SCENARIO_FILE, { scenario: 'dinein', bills: [], floor: rows, seeded_at: wallNow() });
  console.log(`scenario dinein: ${rows.length} tables on the sheet`);
}

// ------------------------------------------------------------------------------------------------ sheet
const rs = (m: number | null | undefined) => (m == null ? '—' : `Rs ${(m / 100).toLocaleString('en-PK', { maximumFractionDigits: 2 })}`);

export function buildDineSheet(host?: string): string {
  const st = setupState();
  const dine = st.dine!;
  const ip = host === undefined || host === '' ? st.lan_ip : host;
  // the hub's live table state and lock holder (its SQLite opened read-only), next to the seeded story
  const live = new Map<string, string>();
  try {
    const db = hubSqlite();
    try {
      const name = Object.fromEntries(Object.entries(st.tables).map(([k, v]) => [v, k]));
      const who = Object.fromEntries(Object.entries(st.staff).map(([k, v]) => [v, k]));
      for (const r of db.prepare(`SELECT t.table_id, s.state, s.holder_staff_id, l.staff_id AS lock_staff FROM seating_tables t JOIN seatings s ON s.seating_id = t.seating_id LEFT JOIN table_locks l ON l.seating_id = s.seating_id`).all() as Array<{ table_id: string; state: string; holder_staff_id: string; lock_staff: string | null }>)
        live.set(name[r.table_id] ?? r.table_id, `${r.state}, holder ${who[r.holder_staff_id] ?? '?'}${r.lock_staff === null ? ', no lock' : `, locked by ${who[r.lock_staff] ?? '?'}`}`);
    } finally {
      db.close();
    }
  } catch {
    // no hub data yet
  }
  const scen = readJson<{ scenario: string; floor?: FloorRow[]; seeded_at?: number }>(SCENARIO_FILE);
  const out: string[] = [];
  const p = (s = '') => out.push(s);
  const url = (key: string) => `${deviceOrigin(ip, [...DESK_DEVICES, ...DINE_DEVICES].find((d) => d.key === key)!)}/qa/device`;

  p(`DINE-IN QA SHEET — QA Desi Restaurant (DEMO DATA, DEMO PINS ONLY)   scenario: ${scen.scenario}${scen.seeded_at === undefined ? '' : `, seeded ${new Date(scen.seeded_at).toLocaleTimeString('en-GB')}`}`);
  p('Commands: qa-local/qa.sh dinein (RESET + re-seed)  ·  qa-local/qa.sh restart (hub stop + start, NO reset)  ·  qa-local/qa.sh stop');
  p('          qa-local/qa.sh prompt-dinein (this sheet, localhost URLs)  ·  qa-local/qa.sh sheet (this sheet, LAN URLs)  ·  qa-local/dump-slips.sh');
  p();
  p('DEVICES (open each URL once; it installs that pre-paired device in that origin, then opens the app)');
  const dv: Array<[string, string, string]> = [
    ['Counter 1', url('counter1'), 'cashier kiosk, everyone; Sana\'s shift + drawer (pays the bills)'],
    ['Customer display', `${deviceOrigin(ip, DESK_DEVICES[0]!)}/staff/#/customer-display`, '2nd window of the Counter 1 origin'],
    ['Tablet 1', url('tablet1'), 'Order taker tablet (everyone, Dine in only) — Bilal (Ground + Family zones) is SIGNED IN here (holds T3\'s lock)'],
    ['Tablet 2', url('tablet2'), 'Order taker tablet (everyone, Dine in only) — Owais (Rooftop zone)'],
    ["Imran's phone", url('imranPhone'), 'Imran, manager: approvals, force-release a lock, force-move a table'],
    ["Bilal's phone", url('bilalPhone'), 'Bilal\'s own waiter phone (listed: Bilal; Dine in): Food ready / I served — a 390×844 window'],
    ['KDS Karahi', url('kitchen'), 'station Karahi (Karahi items)'],
    ['KDS BBQ', url('kdsBbq'), 'station BBQ (BBQ items, fish, wings)'],
    ['KDS Tandoor', url('kdsTandoor'), 'station Tandoor (naan, kulcha — batch station)'],
    ['KDS Handi', url('kdsHandi'), 'station Handi (handi, daal, breakfast)'],
    ['KDS Drinks', url('kdsDrinks'), 'station Drinks (Fresh Lime, Mint Margarita)'],
    ['Pass tablet', url('passTablet'), 'the Pass (assembler): Kashif; listed: Kashif, Imran, Arsalan'],
    ['Counter 2', url('counter2'), 'listed kiosk: Nadia, Ali, Zain, Sana, Arsalan; hub admin: ' + `${deviceOrigin(ip, DESK_DEVICES[1]!)}/admin`],
    ['Owner app', `http://${ip}:${PORTS.cloud}/owner/`, `${OWNER.email} / ${OWNER.password}`],
    ['Control', `http://localhost:${PORTS.control}/`, 'cut / restore one device\'s network (offline tests; this laptop only)'],
    ['Kit tab', `http://localhost:${PORTS.control}/kit`, 'kit buttons (health, slips, rush …), slips, questions to the kit operator'],
  ];
  for (const [n, u, w] of dv) p(`  ${n.padEnd(16)} ${u.padEnd(42)} ${w}`);
  p('  Counter items (Raita, Salad, soft drinks, chai, lassi, desserts) are served from the counter at once: no kitchen screen.');
  p();
  p('PEOPLE (name — role — PIN — team / zones)');
  const team = (name: string) => {
    if (dine.assigned[name] !== undefined) return `team ${dine.leads[name]} (reports to ${dine.leads[name]}); zones ${dine.assigned[name]!.join(' + ')}`;
    const leads = Object.entries(dine.leads).filter(([, l]) => l === name).map(([w]) => w);
    return leads.length > 0 ? `lead of ${leads.join(', ')}` : '';
  };
  p(`  ${OWNER.name.padEnd(8)} ${'Owner'.padEnd(12)} ${OWNER.pin}`);
  for (const x of PEOPLE) p(`  ${x.name.padEnd(8)} ${ROLE_NAME[x.role].padEnd(14)} ${x.pin}   ${team(x.name)}`);
  p('  Teams are the reports-to tree (no team entity in 01b): Bilal → Imran, Owais → Nadia. Assignments are per zone (02a / 01b B-2).');
  p();
  p('FLOOR (as seeded; bill so far incl. 5% service charge and tax: cash 16% / card 5%)');
  p('  floors / zones: Ground T1–T7 · Rooftop T8–T14 (+ T15 archived) · Family Hall Family 1–2');
  for (const r of scen.floor ?? []) {
    const money = r.paid_minor ? `paid ${rs(r.paid_minor)}` : r.cash_minor != null ? `cash ${rs(r.cash_minor)} / card ${rs(r.card_minor)}` : '';
    p(`  ${r.table.padEnd(9)} ${(r.zone ?? '?').padEnd(7)} ${String(r.seats).padStart(2)} seats  ${r.state}   holder: ${r.holder}${money === '' ? '' : `   [${money}]`}`);
    const now = r.table.split(' + ').map((t) => live.get(t)).find((x) => x !== undefined);
    if (r.state !== 'FREE' && !r.state.startsWith('ARCHIVED')) p(`              hub now: ${now ?? 'FREE (no open seating)'}`);
    else if (now !== undefined) p(`              hub now: ${now}`);
    for (const l of r.on_it) p(`              ${l}`);
    if (r.note !== undefined) p(`              note: ${r.note}`);
  }
  p('  Mergeable: any two tables (no adjacency rule); merging another waiter\'s table needs the force-release permission (manager).');
  p();
  p('MENU (Rs, before tax; station; modifiers; stock)');
  const all = [...ITEMS.map((x) => ({ ...x, weighed: false })), ...DINE_ITEMS.map((x) => ({ ...x, weighed: x.weighed === true }))];
  for (const it of all) {
    const mods = dine.item_groups[it.name] ?? [];
    const stock = it.name === UNAVAILABLE ? 'OFF (86, hub admin: Arsalan)' : 'available';
    const price = it.weighed ? `${it.price.toLocaleString('en-PK')}/kg (weighed, g)` : it.price.toLocaleString('en-PK');
    p(`  ${it.name.padEnd(24)} ${price.padEnd(26)} ${it.station.padEnd(8)} ${(mods.length === 0 ? '' : mods.join(', ')).padEnd(24)} ${stock}`);
  }
  p('  Modifier groups (optional, 0 to max): ' + Object.entries(dine.groups).map(([g, o]) => `${g}: ${o.join(' / ')}`).join(' · '));
  p('  Counter = ready at once (serve now). Everything else is timed by the engine (sync: a table\'s round lands together).');
  p();
  p('ROUND 2 — the new dine-in screens (what to look at; every item is a check)');
  const r2: Array<[string, string[]]> = [
    ['Seat sheet + guests', [
      'Tablet: a FREE tile → Seat → the seat sheet asks how many guests (party size); Seat opens the order screen for that table',
      'Cancel on the seat sheet leaves the tile FREE (no ghost seating); the guest count shows on the tile and on kitchen tickets',
    ]],
    ['Order screen', [
      'The head names the table; the send button reads "Send to <table>" (e.g. "Send to T6"), never a token / plate word',
      'Naan after karahi: add a karahi + naan → the naan can wait as a held round ("Held · after karahi"); "Send naan" sends it later',
      '  (two commands chained; if the second fails the naan stays in the cart as "not sent")',
    ]],
    ['Table sheet (tap a seated tile)', [
      'Four fixed slots: Add · Serve · Bill · More',
      'Quick add: add a usual item to the table without the full order screen',
      'Serve: "Served all n" when the Pass marked the food ready',
      'Bill → Ask for bill: ONE tap, a 5 s Undo toast; the ask goes when the 5 s end (at once if the sheet closes / page hides);',
      '  nothing prints; the Bill slot then reads "asked · n min". Undo inside 5 s: "Bill not asked yet", no row on the desk',
      'Print check bill: prints at the counter printer (a Check bill slip file, the desk\'s bill number), with a toast',
    ]],
    ['More', [
      'Move (to a free table, grouped by floor, same floor only) · Join (merge with another table) · Give (hand the table to',
      '  another signed-in waiter) · Clean (free a paid table) · Cancel (an empty seating) — Cancel / Clean only for the holder;',
      '  food still in the kitchen → "N items still in the kitchen" + a manager step on the manager\'s own phone',
    ]],
    ['Offline sheet', [
      'Control page → cut Tablet 1\'s network: the sheet pins an offline banner; a new round on an OPEN table queues and is sent',
      '  on restore (opening a new table offline stays blocked); sent rounds stay visible',
    ]],
    ['Floor', [
      'Floor heading = the floor name (Ground / Family Hall / Rooftop); tiles in a fixed layout: code · guests · state word · one',
      '  number (opened / bill minutes); a merged party = ONE wide tile with one label order (e.g. "T4 + T5")',
      'Kiosk (Counter 1 / Counter 2) "Floor now": the bills to take and the tables to clean',
    ]],
    ["Waiter phone (Bilal's phone, :3312)", [
      'Bilal signs in (7777). When the Pass marks his table\'s food ready: "Food ready" names the table; "I served <table>" marks',
      '  the lines served (the tablet\'s Serve slot follows)',
    ]],
    ['Order taker tablet (Tablet 1 / Tablet 2)', [
      'The "Order taker tablet" preset: everyone, Dine in only — no tab bar, no Takeaway / Parking / token / plate anywhere',
    ]],
  ];
  for (const [h, lines] of r2) {
    p(`  ${h}`);
    for (const l of lines) p(`    - ${l}`);
  }
  p();
  p('SETTINGS that matter');
  p('  Service charge 5% ON for EVERY bill (takeaway and parking too: the kit sets "Every bill"; a new restaurant defaults to Dine-in only; a manager removes it per bill) · tax by method: Cash 16% · Card · HBL / Card · Meezan / wallets 5%');
  p('  Cash rounded to Rs 1; card and wallet totals whole rupees');
  p(`  Table lock timeout ${LOCK_TTL_MS / MIN} min (QA kit; product default 10 min); a lock also ends with its session; manager: force release`);
  p('  Handover: the holder asks a signed-in waiter; the receiver accepts / declines; reminder at 60 s, the sender\'s lead told at 120 s; never expires');
  p('  Call waiter: to the table\'s team (minus the caller), closes by itself after 5 min');
  p('  Running late: the KDS shows red "late" past the planned ready time; the late alert (slip warning) fires 2 min over the target (slip threshold, default)');
  p('  Pass: Kashif marks Ready; the waiter serves (Served) · kitchen tickets print per station on each fire (kitchen printer :9302 → slip files)');
  p(`  Slips: ${SLIPS}/ (kitchen tickets, check bills, receipts as text)`);
  return out.join('\n');
}

const step = process.argv[2];
const run =
  step === 'setup'
    ? setupDine()
    : step === 'seed'
      ? seed()
      : step === 'sheet'
        ? Promise.resolve(console.log(buildDineSheet(process.argv[3])))
        : step === 'prompt'
          ? Promise.resolve().then(() => {
              const text = buildDineSheet('localhost');
              writeFileSync(join(QA, 'DINEIN-QA-SHEET.md'), '```\n' + text + '\n```\n');
              console.log(text);
            })
          : Promise.reject(new Error(`unknown step ${step}`));
run.catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

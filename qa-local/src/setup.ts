/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
// eslint-disable-next-line no-restricted-imports -- QA dev CLI like apps/cloud/src/cli/seed-demo.ts: the tenant and its branch code are born outside the owner API (M56)
import { SystemContext } from '../../apps/cloud/src/cli/system-context';
import { issueRegistrationCode } from '../../apps/cloud/src/cli/issue-registration-code';
import { seedTenant } from '../../apps/cloud/src/cli/seed-tenant';
import { createPool } from '../../apps/cloud/src/db/migrate';
import { systemClock } from '../../apps/cloud/src/lib/clock';
import { ulidGen } from '../../apps/cloud/src/lib/ids';
import { cryptoSecrets } from '../../apps/cloud/src/lib/secrets';
import { ApiError, Cloud, HubAdmin, type HubCtx } from './api';
import { hubSqlite } from './hubdb';
import { DB, DESK_SETUP_FILE, DEVICES, DINE_SETUP_FILE, lanIp, printerHost, USB_PRINTER, OWNER, PEOPLE, ROLE_NAME, type RoleKey, PORTS, readJson, RESTAURANT, SETUP_FILE, setupState, sleep, STATE, writeJson, type PairedDevice, type SetupState } from './env';
import { CATEGORIES, FLOORS, ITEMS, MODIFIER_GROUPS, STATIONS, VARIANT_GROUPS } from './menu';

// QA-only set-up, in three steps run by qa.sh around the process starts:
//   cloud     — the tenant + branch code (as seed-demo / issue-registration-code write them), then everything else through
//               the OWNER API of the running cloud (what the owner app calls): floors, tables, stations, menu, staff and
//               PINs, branch settings, billing (modes, tax per mode, QR images, card methods, limits, service charge)
//   register  — the hub's own /setup/provision with the code and this machine's LAN address
//   devices   — after the hub restarts: the owner signs in to hub admin with the first-admin link, every device is paired
//               through /pair/requests + ApprovePairingRequest, the printers are saved and routed (hub admin commands)

const MIN = 60_000;
const PART = join(STATE, 'setup-part.json');
type Part = Partial<SetupState> & { code?: string; bootstrap_token?: string };
const part = (): Part => {
  try {
    return readJson<Part>(PART);
  } catch {
    return {};
  }
};
const save = (p: Part) => writeJson(PART, { ...part(), ...p });

// ------------------------------------------------------------------------------------------------ cloud
async function seedCloud(): Promise<void> {
  const pool = createPool(DB.url);
  const clock = systemClock();
  const ids = ulidGen(clock);
  const sys = new SystemContext(pool);
  let tenant_id: string;
  let owner_staff_id: string;
  let code: string;
  let branch_id: string;
  try {
    const owner = await seedTenant(sys, { name: RESTAURANT.tenant, currency: 'PKR', ownerEmail: OWNER.email, ownerName: OWNER.name, password: OWNER.password, pin: OWNER.pin }, { clock, ids });
    tenant_id = owner.tenant_id;
    owner_staff_id = owner.staff_id;
    const issued = await issueRegistrationCode(sys, { tenantId: tenant_id, branchName: RESTAURANT.branch }, { clock, ids, secrets: cryptoSecrets });
    code = issued.code;
    branch_id = issued.branch_id;
  } finally {
    await pool.end();
  }
  const c = new Cloud();
  await c.login(OWNER.email, OWNER.password);
  const b = `/v1/admin/branches/${branch_id}`;

  // floors and tables
  const tables: Record<string, string> = {};
  for (const [i, f] of FLOORS.entries()) {
    const { floor } = await c.call<{ floor: { floor_id: string } }>('POST', `${b}/floors`, { name: f.name, sort_order: i });
    for (const [j, [name, seats]] of f.tables.entries()) {
      const { table } = await c.call<{ table: { table_id: string } }>('POST', `${b}/tables`, { floor_id: floor.floor_id, name, seats, sort_order: j });
      tables[name] = table.table_id;
    }
  }
  // stations and their programs
  const stations: Record<string, string> = {};
  const programs: Record<string, string> = {};
  for (const s of STATIONS) {
    const { station } = await c.call<{ station: { station_id: string } }>('POST', `${b}/stations`, {
      name: s.name,
      station_type: s.type,
      capacity: s.capacity,
      ...(s.freshness_min !== undefined ? { freshness_window_ms: s.freshness_min * MIN } : {}),
      ...(s.is_counter === true ? { is_counter: true } : {}),
    });
    stations[s.name] = station.station_id;
    for (const [name, minutes] of s.programs ?? []) {
      const { program } = await c.call<{ program: { program_id: string } }>('POST', `${b}/stations/${station.station_id}/programs`, { name, cook_time_ms: minutes * MIN });
      programs[name] = program.program_id;
    }
  }
  // tax class, categories, variant groups, items
  const { tax_class } = await c.call<{ tax_class: { tax_class_id: string } }>('POST', '/v1/admin/tax-classes', { name: 'Sales tax', rate_bp: 1600 });
  const cats: Record<string, string> = {};
  for (const [i, name] of CATEGORIES.entries()) {
    const { category } = await c.call<{ category: { category_id: string } }>('POST', '/v1/admin/categories', { name, sort_order: i, availability_windows: [] });
    cats[name] = category.category_id;
  }
  const groups: Record<string, string> = {};
  for (const [i, g] of VARIANT_GROUPS.entries()) {
    const { variant_group } = await c.call<{ variant_group: { variant_group_id: string } }>('POST', '/v1/admin/variant-groups', { name: g.name, category_id: cats[g.category]!, sort_order: i + 1 });
    groups[g.name] = variant_group.variant_group_id;
  }
  const items: Record<string, string> = {};
  for (const [i, it] of ITEMS.entries()) {
    const { item } = await c.call<{ item: { item_id: string } }>('POST', '/v1/admin/menu-items', {
      category_id: cats[it.category]!,
      tax_class_id: tax_class.tax_class_id,
      name: it.name,
      variant_group_id: it.variant === undefined ? null : groups[it.variant.group]!,
      variant_name: it.variant?.name ?? null,
      sort_order: i,
      price_minor: it.price * 100,
      serve_mode: it.station === 'Counter' ? 'immediate' : 'sync',
      cook_time_ms: it.cook_min * MIN,
      stock_time_ms: null,
      sale_unit: 'piece',
      stock_draws: [],
      routes: [{ branch_id, station_id: stations[it.station]!, program_id: it.program === undefined ? null : programs[it.program]!, stock_program_id: null, price_minor_override: null }],
    });
    items[it.name] = item.item_id;
  }
  // modifier groups (optional, 0 to max): Naan "Add butter" +Rs 20, Karahi "Hot" free — the modifier test in every kit
  for (const [i, g] of MODIFIER_GROUPS.entries()) {
    await c.call('POST', '/v1/admin/modifier-groups', {
      name: g.name,
      min_choices: 0,
      max_choices: g.max,
      sort_order: i,
      options: g.options.map(([name, rs], k) => ({ name, price_minor: rs * 100, sort_order: k })),
      links: g.links.map((l) => ({ target_kind: l.kind, target_id: l.kind === 'variant_group' ? groups[l.name]! : l.kind === 'item' ? items[l.name]! : cats[l.name]!, mode: 'attach' })),
    });
  }
  // people: default roles by default_key (01b §3.8), one branch, a PIN each
  type Grant = { permission: string; grant_type: 'allowed' | 'requires_approval'; approver_role_ids: string[]; scope: string };
  const { roles } = await c.call<{ roles: Array<{ role_id: string; name: string; is_default: boolean; idle_minutes: number; grants: Grant[] }> }>('GET', '/v1/admin/roles');
  const defaultRole = (key: RoleKey) => roles.find((r) => r.is_default && r.name === ROLE_NAME[key])!;
  // the custom role "Senior cashier": the Cashier role's grants, Give a discount (apply-discount) Allowed
  const cashier = defaultRole('cashier');
  const senior = (
    await c.call<{ role: { role_id: string } }>('POST', '/v1/admin/roles', {
      name: ROLE_NAME.senior_cashier,
      idle_minutes: cashier.idle_minutes,
      grants: [
        ...cashier.grants.filter((g) => g.permission !== 'apply-discount'),
        { permission: 'apply-discount', grant_type: 'allowed', approver_role_ids: [], scope: 'branch' },
      ],
    })
  ).role;
  const roleId = (key: RoleKey) => (key === 'senior_cashier' ? senior.role_id : defaultRole(key).role_id);
  const staff: Record<string, string> = { [OWNER.name]: owner_staff_id };
  for (const p of PEOPLE) {
    const { staff: s } = await c.call<{ staff: { staff_id: string } }>('POST', '/v1/admin/staff', { display_name: p.name, role_ids: [roleId(p.role)], branch_ids: [branch_id] });
    await c.call('PUT', `/v1/admin/staff/${s.staff_id}/pin`, { pin: p.pin });
    staff[p.name] = s.staff_id;
  }
  // branch settings: tax on; ⚠️ QA only (docs/manual-test-e2e.md §2c): a day can close right after it opened
  const { branch: settings } = await c.call<{ branch: { version: string } }>('GET', `${b}/settings`);
  await c.call('PATCH', `${b}/settings`, { expected_version: settings.version, tax_enabled: true, day_min_gap_hours: 0 });
  await putBilling(c, branch_id, tax_class.tax_class_id, 100_000);
  for (const [mode, file] of [['easypaisa', 'qa-easypaisa.png'], ['jazzcash', 'qa-jazzcash.png'], ['raast', 'qa-raast.png']] as const) {
    const png = readFileSync(join(STATE, 'qr', file));
    await c.call('PUT', `${b}/payment-modes/${mode}/qr-image`, { content_type: 'image/png', data_base64: png.toString('base64') });
  }
  save({ tenant_id, branch_id, owner_staff_id, staff, items, tables, stations, code });
  console.log(`cloud seeded: ${ITEMS.length} items, ${Object.keys(tables).length} tables, ${PEOPLE.length + 1} people`);
}


/** The billing document through the owner API (PUT, expected_version as read) — also `qa.sh drawer-limit`. */
export async function putBilling(c: Cloud, branch_id: string, taxClassId: string | null, drawerLimitRs: number): Promise<void> {
  const path = `/v1/admin/branches/${branch_id}/billing`;
  const { billing } = await c.call<{ billing: Record<string, unknown> & { version: string; service_charge_tax_profile_id: string | null } }>('GET', path);
  const { version, branch_id: _b, ...doc } = billing;
  void _b;
  const qr = (mode_id: string, name: string, wallet: string, sort_order: number) => ({ mode_id, name, kind: 'static_qr', wallet, payment_class: 'digital', reference_required: true, is_active: true, sort_order, authority_codes: [], tax_rate_bp: 500 });
  const next = {
    ...doc,
    expected_version: version,
    jurisdiction_id: 'PK',
    rounding_step_minor: 100,
    rounding_method: 'nearest',
    rounding_applies_to: 'cash',
    payment_modes: [
      { mode_id: 'cash', name: 'Cash', kind: 'cash', payment_class: 'cash', reference_required: false, is_active: true, sort_order: 0, authority_codes: [], tax_rate_bp: 1600 },
      // 05 v1.0.50 S1: a card is a payment method (no card machines): two, named by bank, each with its code rule
      { mode_id: 'card', name: 'Card · HBL', kind: 'card', payment_class: 'digital', reference_required: true, reference_pattern: '^[A-Z0-9]{6}$', is_active: true, sort_order: 1, authority_codes: [], tax_rate_bp: 500 },
      { mode_id: 'card_meezan', name: 'Card · Meezan', kind: 'card', payment_class: 'digital', reference_required: true, reference_pattern: '^[A-Z0-9]{6}$', is_active: true, sort_order: 1, authority_codes: [], tax_rate_bp: 500 },
      qr('easypaisa', 'Easypaisa', 'easypaisa', 2),
      qr('jazzcash', 'JazzCash', 'jazzcash', 3),
      qr('raast', 'Bank / Raast', 'bank_raast', 4),
    ],
    // 05 v1.0.50 S1: the day close asks one typed total per card method
    card_check_at_day_close: true,
    // 05 v1.0.50 S7: one branch setting — ON → every bill at the branch's rate (5 %)
    service_charge_on: true,
    service_charge_bp: 500,
    // 05 v1.0.67 SM-1: a new restaurant defaults to "Dine-in only"; the QA scenarios assume every bill
    service_charge_scope: 'every_bill',
    service_charge_tax_profile_id: taxClassId ?? billing.service_charge_tax_profile_id,
    // QA12: a real cap (the default is 100 %), so the own-PIN discount on a shared counter (05 v1.0.67) meets it
    max_discount_pct: 20,
    petty_cash_limit_minor: 5_000_00,
    advance_daily_cap_minor: 5_000_00,
    drawer_drop_limit_minor: drawerLimitRs * 100,
    receipt: {
      header_lines: [`NTN ${RESTAURANT.ntn}`],
      footer_lines: ['Thank you! Come again.', 'QA DEMO — not a real restaurant'],
      show: { tax_reg_no: true, address: true, phone: true, cashier: true, order_no: true, bill_no: true },
      tax_registrations: [],
      address: RESTAURANT.address,
      phone: RESTAURANT.phone,
      invoice_prefix: 'QA',
    },
  };
  await c.call('PUT', path, next);
}

// ------------------------------------------------------------------------------------------------ hub
const hubBase = `http://127.0.0.1:${PORTS.hub}`;

async function register(): Promise<void> {
  const p = part();
  const ip = lanIp();
  const res = await fetch(`${hubBase}/setup/provision`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', host: `localhost:${PORTS.hub}` },
    // the customer Wi-Fi range is a dummy that never holds this LAN (docs/manual-test-e2e.md §4a)
    body: JSON.stringify({ registration_code: p.code, advertised_host: ip, guest_network_cidrs: ['10.255.255.0/24'] }),
  });
  const json = (await res.json()) as { data?: { first_admin_url?: string } & Record<string, unknown>; error?: unknown };
  if (!res.ok) throw new Error(`setup/provision → ${res.status} ${JSON.stringify(json.error)}`);
  const url = JSON.stringify(json.data);
  const t = /#t=([^"\\]+)/.exec(url);
  if (t === null) throw new Error(`no first-admin link in ${url}`);
  save({ bootstrap_token: t[1]!, lan_ip: ip });
  console.log(`hub registered at ${ip}:${PORTS.hub}`);
}

/** waits until the hub has applied a branch config that holds the stations and the billing modes */
async function waitConfig(): Promise<string> {
  for (let i = 0; i < 120; i += 1) {
    try {
      const db = hubSqlite();
      try {
        const row = db.prepare(`SELECT s.body FROM branch_config c JOIN config_snapshots s ON s.snapshot_hash = c.snapshot_hash`).get() as { body: string } | undefined;
        if (row !== undefined) return (JSON.parse(row.body) as { points: Array<{ point_id: string }> }).points[0]!.point_id;
      } finally {
        db.close();
      }
    } catch {
      // not yet
    }
    await sleep(1_000);
  }
  throw new Error('the hub never applied the branch config (is the cloud up?)');
}

async function pair(admin: HubAdmin, d: (typeof DEVICES)[number], st: Part, point_id: string): Promise<PairedDevice> {
  const req = await fetch(`${hubBase}/pair/requests`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ device_name: d.name }) });
  const r = ((await req.json()) as { data: { request_id: string; display_code: string; poll_secret: string } }).data;
  const profile =
    d.type === 'kds'
      ? { station_id: st.stations![d.station!]! }
      : { access: d.listed === null ? 'everyone' : 'listed', screens: d.screens!, ...(d.listed === null ? {} : { staff_ids: d.listed.map((n) => st.staff![n]!) }), ...(d.screens!.includes('pass') ? { point_id } : {}) };
  for (let i = 0; ; i += 1) {
    try {
      await admin.command('ApprovePairingRequest', { request_id: r.request_id, display_code: r.display_code, device_type: d.type, device_name: d.name, ...profile });
      break;
    } catch (e) {
      // the config (stations) may still be on its way
      if (i < 30 && e instanceof ApiError && e.status === 404) {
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

async function devices(): Promise<void> {
  const point_id = await waitConfig();
  const st = part();
  const ctx: HubCtx = { base: hubBase, tenant_id: st.tenant_id!, branch_id: st.branch_id! };
  const admin = await HubAdmin.bootstrap(ctx, st.bootstrap_token!, st.owner_staff_id!, OWNER.pin);
  const paired: Record<string, PairedDevice> = {};
  for (const d of DEVICES) {
    paired[d.key] = await pair(admin, d, st, point_id);
    console.log(`paired ${d.name} (${d.type})`);
  }
  const ip = printerHost(); // QA22: fixed, not the Wi-Fi address (it was st.lan_ip)
  const counterId = 'PR_QA_COUNTER';
  const kitchenId = 'PR_QA_KITCHEN';
  await admin.command('SavePrinter', { printer_id: counterId, name: 'Counter printer', connection: 'lan', address: `${ip}:${PORTS.counterPrinter}`, paper_width_mm: 80 });
  await admin.command('SavePrinter', { printer_id: kitchenId, name: 'Kitchen printer', connection: 'lan', address: `${ip}:${PORTS.kitchenPrinter}`, paper_width_mm: 80 });
  // a real USB thermal printer on this laptop takes every bill (receipt, check bill, token slip, credit note, report)
  const usbId = USB_PRINTER !== 'off' && existsSync(USB_PRINTER) ? 'PR_QA_USB' : null;
  if (usbId !== null) await admin.command('SavePrinter', { printer_id: usbId, name: 'USB thermal', connection: 'usb', address: USB_PRINTER, paper_width_mm: 80 });
  // the baseline routes bills to the fake counter printer, so a scenario's seeded history costs no paper; `usb-route`
  // (qa.sh, after the scenario) moves them to the USB printer
  await admin.command('SetBillRoute', { scope: 'default', ref_id: '', printer_id: counterId });
  await admin.command('SetBillRoute', { scope: 'report', ref_id: '', printer_id: counterId });
  console.log(usbId === null ? 'no USB thermal printer found: bills stay on the fake counter printer' : `USB thermal printer ${USB_PRINTER} saved`);
  for (const [name, station_id] of Object.entries(st.stations!)) {
    // Karahi has the kitchen screen and prints too; every other station prints its tickets
    await admin.command('SetStationOutput', { station_id, mode: name === 'Karahi' ? 'both' : 'printer', printer_id: kitchenId, show_taker: true, show_order_id: true });
  }
  await admin.logout();
  const state: SetupState = {
    lan_ip: st.lan_ip!,
    printer_host: ip,
    tenant_id: st.tenant_id!,
    branch_id: st.branch_id!,
    owner_staff_id: st.owner_staff_id!,
    staff: st.staff!,
    devices: paired,
    items: st.items!,
    tables: st.tables!,
    stations: st.stations!,
    point_id,
    printers: { counter: counterId, kitchen: kitchenId, usb: usbId },
  };
  writeJson(SETUP_FILE, state);
  console.log('hub set up: devices paired, printers routed');
}

/** after a scenario: every bill from now on prints on the USB thermal printer (hub admin, Counter 2, Arsalan) */
async function usbRoute(): Promise<void> {
  const st = readJson<SetupState>(SETUP_FILE);
  if (st.printers.usb == null) return;
  const d = st.devices['counter2']!;
  const admin = await HubAdmin.onDevice({ base: hubBase, tenant_id: st.tenant_id, branch_id: st.branch_id }, { token: d.token, device_id: d.device_id }, st.owner_staff_id, OWNER.pin);
  await admin.command('SetBillRoute', { scope: 'default', ref_id: '', printer_id: st.printers.usb });
  await admin.command('SetBillRoute', { scope: 'report', ref_id: '', printer_id: st.printers.usb });
  await admin.logout();
  console.log('bills now print on the USB thermal printer (a text copy of each lands in qa-local/slips/ too)');
}

/**
 * `qa.sh restart` when this machine's LAN address changed since set-up (QA9 kit fix: after a power cut the router may
 * hand out another address): the hub saves the two fake LAN printers at <LAN_IP>:930x (the printer address must be a
 * private IPv4, never 127.0.0.1), so they are saved again at the new address (hub admin, Counter 2, Arsalan; same
 * printer ids, routes kept), and the kit's set-up files take the new address (the forwarder and the sheet print it).
 * qa.sh rewrites the hub's own advertised_host before it starts the hub. Data kept: no reset.
 */
async function relan(ip: string): Promise<void> {
  const files = [DESK_SETUP_FILE, DINE_SETUP_FILE].filter((f) => existsSync(f));
  const st = setupState();
  const d = st.devices['counter2']!;
  const admin = await HubAdmin.onDevice({ base: hubBase, tenant_id: st.tenant_id, branch_id: st.branch_id }, { token: d.token, device_id: d.device_id }, st.owner_staff_id, OWNER.pin);
  // QA22: the printers sit at the fixed printer host (docker0), so a Wi-Fi change leaves them alone; an older baseline
  // that still has them on the LAN address gets them moved to the fixed host
  const ph = st.printer_host ?? printerHost();
  if (st.printer_host === undefined || st.printer_host === st.lan_ip) {
    await admin.command('SavePrinter', { printer_id: st.printers.counter, name: 'Counter printer', connection: 'lan', address: `${ph}:${PORTS.counterPrinter}`, paper_width_mm: 80 });
    await admin.command('SavePrinter', { printer_id: st.printers.kitchen, name: 'Kitchen printer', connection: 'lan', address: `${ph}:${PORTS.kitchenPrinter}`, paper_width_mm: 80 });
  }
  await admin.logout();
  for (const f of files) writeJson(f, { ...readJson<SetupState>(f), lan_ip: ip, printer_host: ph });
  console.log(`re-registered the hub at ${ip} (was ${st.lan_ip}); printers at ${ph}:${PORTS.counterPrinter} / ${ph}:${PORTS.kitchenPrinter}`);
}

/** `low` (Rs 20,000, the lowlimit scenario's: the rush drawer passes it after a few cash bills), `high` (Rs 100,000, the setup default), or a Rs amount */
function drawerPreset(arg: string | undefined): number {
  if (arg === 'low') return 20_000;
  if (arg === 'high') return 100_000;
  const rs = Number(arg);
  if (!Number.isInteger(rs) || rs <= 0) throw new Error('drawer-limit low | high | <whole Rs amount>');
  return rs;
}

/**
 * `qa.sh drawerlimit <Rs>` (alias `drawer-limit`) on the RUNNING data, no reset: the owner API changes ONLY
 * drawer_drop_limit_minor in the branch's billing document (every other setting, incl. ones QA changed mid-round, is
 * kept as read), then waits until the hub has applied the new config (read-only check of its branch config snapshot).
 */
async function drawerLimit(rs: number): Promise<void> {
  const st = readJson<SetupState>(SETUP_FILE);
  const c = new Cloud();
  await c.login(OWNER.email, OWNER.password);
  const path = `/v1/admin/branches/${st.branch_id}/billing`;
  const { billing } = await c.call<{ billing: Record<string, unknown> & { version: string } }>('GET', path);
  const { version, branch_id: _b, ...doc } = billing;
  void _b;
  await c.call('PUT', path, { ...doc, expected_version: version, drawer_drop_limit_minor: rs * 100 });
  console.log(`drawer limit set to Rs ${rs.toLocaleString('en-PK')} in the owner settings (nothing else changed); waiting for the hub…`);
  const want = `"drawer_drop_limit_minor":${rs * 100}`;
  for (let t = 0; t < 120; t += 1) {
    const db = hubSqlite();
    try {
      const row = db.prepare(`SELECT s.body FROM branch_config b JOIN config_snapshots s ON s.snapshot_hash = b.snapshot_hash WHERE b.branch_id = ?`).get(st.branch_id) as { body: string } | undefined;
      if (row?.body.includes(want) === true) {
        console.log(`the hub has it: drawer limit Rs ${rs.toLocaleString('en-PK')} (data kept; "Cash to safe" follows it on the next desk refresh)`);
        return;
      }
    } finally {
      db.close();
    }
    await sleep(1_000);
  }
  console.log('the hub has not applied it after 2 min: is the hub running (qa.sh status)? It applies the config on its next cloud sync.');
}

const step = process.argv[2];
const run = step === 'cloud' ? seedCloud() : step === 'register' ? register() : step === 'devices' ? devices() : step === 'usb-route' ? usbRoute() : step === 'relan' ? relan(process.argv[3] ?? lanIp()) : step === 'drawer-limit' ? drawerLimit(drawerPreset(process.argv[3])) : Promise.reject(new Error(`unknown step ${step}`));
run.catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

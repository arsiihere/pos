/* eslint-disable no-restricted-syntax, no-undef -- a tool beside the product: real time, real ids, Node's own globals */
// Fills the kit's own database and hub, once, through the product's own ways only: the cloud's CLI and owner API, the hub's setup, pairing
// and commands. Demo people and prices. Run by kit.sh; the hub is started and restarted by kit.sh.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import console from 'node:console';
import { AREAS, at, CLOUD, DB, DEVICES, DISH, http, httpFrom, HUB, HUB_PORT, kitState, PEOPLE, Person, Pg, PG, POINT, PRINTER, readJson, REPO, RIDERS, Sqlite, ulid, writeSafe } from './lib.mjs';

const OWNER = { email: 'owner@arifchatkhara.pk', password: 'chatkhara-demo-1' };
const [step, arg] = (process.argv[2] ?? '').split(':');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, f, seconds = 90) {
  let why = '';
  for (let i = 0; i < seconds * 2; i++) {
    const x = await f().catch((e) => ((why = e.message), null));
    if (x !== null && x !== undefined && x !== false) return x;
    await sleep(500);
  }
  throw new Error(`waited ${seconds} s for ${what}. ${why}`);
}

async function database(drop) {
  if (DB !== 'pos_qa_rider') throw new Error('never another database'); // the only one this kit makes or drops
  const db = new (Pg().Client)({ connectionString: `${PG}/postgres` });
  await db.connect();
  try {
    if (drop) await db.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    const have = await db.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB]);
    if (have.rowCount === 0) await db.query(`CREATE DATABASE ${DB}`);
  } finally {
    await db.end();
  }
}

/** `kit.sh save` and `back`: a copy of the kit's own database under its name and the copy's. Nobody may be connected (the cloud is off). */
async function copyDb(name, back) {
  if (DB !== 'pos_qa_rider' || !/^[a-z0-9]{1,30}$/.test(name)) throw new Error('never another database');
  const kept = `${DB}_${name}`;
  const db = new (Pg().Client)({ connectionString: `${PG}/postgres` });
  await db.connect();
  try {
    if (back) await db.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`); // its data was kept under another name just before
    await db.query(back ? `CREATE DATABASE ${DB} TEMPLATE ${kept}` : `CREATE DATABASE ${kept} TEMPLATE ${DB}`);
  } finally {
    await db.end();
  }
}

function hubConfig() {
  if (existsSync(at('hub/config.json'))) return;
  for (const d of ['hub/data', 'hub/backup']) mkdirSync(at(d), { recursive: true });
  writeSafe(at('hub/config.json'), JSON.stringify({ cloud_base_url: CLOUD, http_port: HUB_PORT, data_dir: at('hub/data'), backup_dir: at('hub/backup'), min_client_version: '0.0.0', auth: { pin_lockout_ms: 120000 } }, null, 2));
}

async function ownerApi() {
  const login = await http('POST', `${CLOUD}/v1/auth/login`, {}, OWNER);
  if (login.status !== 200) throw new Error(`owner login: ${login.status} ${login.error?.code}`);
  return async (method, path, body) => {
    const r = await http(method, `${CLOUD}${path}`, { authorization: `Bearer ${login.data.access_token}`, ...(method === 'POST' ? { 'idempotency-key': ulid() } : {}) }, body);
    if (r.status >= 300) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(r.error)}`);
    return r.data;
  };
}

/** 16 % in cash, 5 % by a wallet or a card. The methods as the owner app makes them: a wallet is a `static_qr` with its app's name (05 DB-1). */
async function money(api, branch_id) {
  const { version, ...doc } = (await api('GET', `/v1/admin/branches/${branch_id}/billing`)).billing;
  delete doc.branch_id;
  const cash = doc.payment_modes.find((m) => m.payment_class === 'cash');
  const digital = (mode_id, name, kind, sort_order) => ({ mode_id, name, kind, ...(kind === 'static_qr' ? { wallet: mode_id } : {}), payment_class: 'digital', reference_required: true, is_active: true, sort_order, authority_codes: [], tax_rate_bp: 500 });
  await api('PUT', `/v1/admin/branches/${branch_id}/billing`, {
    expected_version: version,
    ...doc,
    payment_modes: [{ ...cash, tax_rate_bp: 1600 }, digital('jazzcash', 'JazzCash', 'static_qr', 1), digital('easypaisa', 'Easypaisa', 'static_qr', 2), digital('card', 'Card', 'card', 3)],
  });
}

/** The restaurant in the cloud: the repo's own demo tenant, then what the riders need on its branch Gulberg. */
async function cloud() {
  const out = execFileSync('pnpm', ['-s', 'seed-demo', '--cloud', CLOUD, '--day-min-gap-hours', '0'], { cwd: join(REPO, 'apps/cloud'), encoding: 'utf8', env: process.env });
  const [, branch_id, code] = /branch Gulberg\s+(\S+)\s+registration code (\S+)/.exec(out) ?? [];
  const tenant_id = /tenant_id (\S+)/.exec(out)?.[1];
  if (code === undefined) throw new Error(`the demo tenant is there already or half made: kit.sh reset\n${out}`);
  const api = await ownerApi();
  const roles = (await api('GET', '/v1/admin/roles')).roles;
  const role = (key) => roles.find((r) => r.name.toLowerCase() === key).role_id;
  const staff = {};
  for (const s of (await api('GET', '/v1/admin/staff')).staff) staff[s.display_name] = s.staff_id;
  for (const p of PEOPLE.filter((x) => !['Arif', 'Hamza', 'Usman'].includes(x.name))) {
    const s = (await api('POST', '/v1/admin/staff', { display_name: `${p.name}`, role_ids: [role(p.role)], branch_ids: [branch_id] })).staff;
    await api('PUT', `/v1/admin/staff/${s.staff_id}/pin`, { pin: p.pin });
    staff[p.name] = s.staff_id;
  }
  const settings = await api('GET', `/v1/admin/branches/${branch_id}/settings`);
  await api('PATCH', `/v1/admin/branches/${branch_id}/settings`, { expected_version: (settings.settings ?? settings.branch ?? settings).version, tax_enabled: true });
  await money(api, branch_id);
  const { tax_classes, categories } = await api('GET', '/v1/admin/menu');
  const sales = tax_classes.find((t) => t.rate_bp === 1600);
  const free = (await api('POST', '/v1/admin/tax-classes', { name: 'No tax', rate_bp: 0 })).tax_class;
  const { points } = await api('GET', `/v1/admin/branches/${branch_id}/stations`);
  // "ready at once" (01a CS-3): no kitchen screen has to cook the QA dish; every other dish goes the kitchen's way
  const { station } = await api('POST', `/v1/admin/branches/${branch_id}/stations`, { name: 'QA counter', station_type: 'slot', capacity: 50, is_counter: true });
  const dish = (await api('POST', '/v1/admin/menu-items', {
    category_id: categories.find((c) => c.name === 'Rice').category_id, tax_class_id: sales.tax_class_id, name: DISH.name, variant_group_id: null, variant_name: null, sort_order: 0, price_minor: DISH.rupees * 100,
    serve_mode: 'immediate', cook_time_ms: 60_000, stock_time_ms: null, sale_unit: 'piece', stock_draws: [],
    routes: [{ branch_id, station_id: station.station_id, program_id: null, stock_program_id: null, price_minor_override: null }],
  })).item;
  await api('PUT', '/v1/admin/delivery/charge-item', { name: 'Delivery charge', tax_class_id: free.tax_class_id });
  const areas = (await api('PUT', `/v1/admin/branches/${branch_id}/delivery-areas`, { areas: AREAS.map((a) => ({ name: a.name, travel_ms: a.minutes * 60_000, min_order_minor: null, is_active: true })) })).areas;
  await api('PUT', `/v1/admin/branches/${branch_id}/delivery-charge-rules`, { rules: AREAS.map((a, i) => ({ area_id: areas[i].area_id, min_amount_minor: null, max_amount_minor: null, charge_minor: a.charge * 100 })) });
  await api('PUT', `/v1/admin/branches/${branch_id}/delivery-settings`, { enabled: true, default_charge_minor: 0, float_max_minor: 200_000, rider_app_enabled: true, door_card_enabled: true, rider_tracking_enabled: true, rider_online_enabled: false, branch_lat: POINT.lat, branch_lng: POINT.lng });
  writeSafe(at('state.json'), JSON.stringify({ tenant_id, branch_id, code, staff, dish: dish.item_id, point_id: points[0].point_id, areas: Object.fromEntries(areas.map((a) => [a.name, a.area_id])), devices: {} }, null, 2));
}

/** The hub's own setup page's call; the hub answers and restarts itself (kit.sh starts it again). */
async function provision() {
  const state = readJson(at('state.json'));
  const host = Object.values(networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'))?.address;
  if (host === undefined) throw new Error('this machine has no network address of its own; the hub\'s setup wants one');
  const r = await until('the hub in setup', () => http('POST', `${HUB}/setup/provision`, {}, { registration_code: state.code, advertised_host: host, guest_network_cidrs: ['10.255.255.0/24'] }));
  if (r.status !== 200) throw new Error(`setup: ${r.status} ${JSON.stringify(r.error)}`);
  const rest = { ...state };
  delete rest.code; // used once
  writeSafe(at('state.json'), JSON.stringify({ ...rest, first_admin: r.data.first_admin_url.split('#t=')[1] }, null, 2));
}

/** Pairs every device, opens the day. */
async function hub() {
  const { first_admin, ...state } = readJson(at('state.json'));
  await until('the hub', async () => (await http('GET', `${HUB}/health`)).data?.status === 'ready');
  const admin = await until('the first admin', async () => {
    const r = await http('POST', `${HUB}/admin/auth/bootstrap`, {}, { bootstrap_token: first_admin, staff_id: state.staff.Arif, pin: '1234' });
    return r.status === 200 ? r.data : null;
  }, 30);
  const adminCall = async (type, payload) => {
    const r = await http('POST', `${HUB}/admin/commands/${type.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()}`, { 'x-admin-session': admin.admin_session_token }, {
      command_id: ulid(), tenant_id: state.tenant_id, branch_id: state.branch_id, command_type: type, payload, occurred_at: Date.now(), actor_id: state.staff.Arif, device_id: 'hub-admin',
    });
    if (r.status !== 200) throw new Error(`${type}: ${r.status} ${JSON.stringify(r.error)}`);
    return r.data;
  };
  let last = 100;
  const pair = async (name, profile) => {
    const q = (await httpFrom(`127.0.0.${(last += 1)}`, 'POST', '/pair/requests', { device_name: name, ...(profile.device_type === 'rider' ? { hardware_hint: 'rider' } : {}) })).data;
    // the menu and the people come with the first config poll: until then a screen or a rider may be unknown
    await until(`approving ${name}`, async () => (await adminCall('ApprovePairingRequest', { request_id: q.request_id, display_code: q.display_code, device_name: name, ...profile }), true), 75);
    const d = (await http('GET', `${HUB}/pair/requests/${q.request_id}`, { 'x-poll-secret': q.poll_secret })).data;
    return { device_id: d.device_id, token: d.device_token, device_type: profile.device_type };
  };
  const devices = {};
  const staffIds = (names) => names.map((n) => state.staff[n]);
  for (const d of DEVICES.filter((x) => x.name !== null)) devices[d.key] = await pair(d.name, { device_type: d.type, screens: d.screens, ...(d.people === undefined ? { access: 'everyone' } : { access: 'listed', staff_ids: staffIds(d.people) }) });
  devices.robot = await pair('Kit robot', { device_type: 'cashier_kiosk', screens: ['takeaway', 'cashier', 'delivery', 'manager'], access: 'listed', staff_ids: staffIds(['Usman', 'Hamza']) });
  devices.robot2 = await pair('Kit robot of Hamza', { device_type: 'cashier_kiosk', screens: ['manager', 'cashier'], access: 'listed', staff_ids: staffIds(['Hamza']) });
  for (const r of RIDERS) {
    devices[`phone:${r.name}`] = await pair(`${r.name}'s rider phone`, { device_type: 'rider', access: 'listed', staff_ids: staffIds([r.name]) });
    devices[`robot:${r.name}`] = await pair(`Kit phone ${r.name}`, { device_type: 'rider', access: 'listed', staff_ids: staffIds([r.name]) });
  }
  const { printer } = (await adminCall('SavePrinter', { name: 'QA printer', connection: 'lan', address: `${PRINTER.address}:${PRINTER.port}`, paper_width_mm: 80 })).result;
  await adminCall('SetBillRoute', { scope: 'default', ref_id: '', printer_id: printer.printer_id });
  const done = { ...state, devices };
  // a day opened before the menu came knows no stock
  await until('the menu on the hub', async () => {
    const db = new (Sqlite())(at('hub/data/hub.sqlite'), { readonly: true });
    try {
      return db.prepare("SELECT 1 FROM events WHERE event_type = 'BranchConfigApplied' LIMIT 1").get();
    } finally {
      db.close();
    }
  }, 90);
  await adminCall('OpenBusinessDay', {});
  writeSafe(at('state.json'), JSON.stringify(done, null, 2));
  const usman = await new Person(done, devices.robot, 'Usman').signIn();
  for (const r of RIDERS) await until(`${r.name} marked in`, async () => (await usman.command('SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: state.staff[r.name], present: true }), true), 75);
  console.log(`demo data ready: ${DISH.name} = Rs 1,740 in cash, Rs 1,575 by JazzCash, Easypaisa or card`);
}

/** `kit.sh rider-app on|off`: the owner's switch (12r v0.12 SW-1), stored as the owner app stores it; then it waits until the hub has it. */
async function riderApp(want) {
  if (want !== 'on' && want !== 'off') throw new Error('say on or off');
  const { branch_id } = kitState();
  const api = await ownerApi();
  const path = `/v1/admin/branches/${branch_id}/delivery-settings`;
  const { enabled, default_charge_minor, float_max_minor, rider_app_enabled } = (await api('GET', path)).settings;
  if (rider_app_enabled === (want === 'on')) return console.log(`the rider app was ${want} already`);
  const applied = () => {
    const db = new (Sqlite())(at('hub/data/hub.sqlite'), { readonly: true });
    try {
      return db.prepare("SELECT MAX(seq) FROM events WHERE event_type = 'BranchConfigApplied'").pluck().get() ?? 0;
    } finally {
      db.close();
    }
  };
  const before = applied();
  await api('PUT', path, { enabled, default_charge_minor, float_max_minor, rider_app_enabled: want === 'on' });
  await until('the hub to get it', async () => applied() > before, 180);
  console.log(`the rider app is ${want}`);
}

// `money`: the payment methods again, on a kit that is filled already (node seed.mjs money)
const steps = { riderapp: () => riderApp(arg), money: async () => money(await ownerApi(), kitState().branch_id), database: () => database(false), drop: () => database(true), config: async () => hubConfig(), cloud, provision, hub, keep: () => copyDb(arg, false), back: () => copyDb(arg, true) };
await steps[step]().catch((e) => {
  console.error(`seed ${step}: ${e.message}`);
  process.exit(1);
});

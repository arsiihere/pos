/// <reference types="node" />
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// QA-only (owner 2026-11-29, lane-05/qa-local-setup): the fixed ports, folders and demo logins of the local QA kit.
// Nothing here is product code or a real secret: every password and PIN below is demo-only.

export const QA = join(dirname(fileURLToPath(import.meta.url)), '..');
export const ROOT = join(QA, '..');
/**
 * TWO KITS (owner 2026-12-14): `a` (default) = the Chrome tester's kit as before; `b` (QA_KIT=b, `qa.sh --kit b`) = the
 * audit kit for headless Playwright only: every port + 100, its own folders (.state-b, slips-b, logs-b), databases
 * pos_qa_b*, inbox-b.md, no USB printer. Kit B never touches kit A's data, ports, printers or sessions.
 */
export const KIT_ID: 'a' | 'b' = process.env['QA_KIT'] === 'b' ? 'b' : 'a';
const SUF = KIT_ID === 'b' ? '-b' : '';
export const PORT_OFFSET = KIT_ID === 'b' ? 100 : 0;
export const STATE = join(QA, `.state${SUF}`);
export const SLIPS = join(QA, `slips${SUF}`);
export const LOGS = join(QA, `logs${SUF}`);

export const PORTS = {
  cloud: 4300 + PORT_OFFSET,
  hub: 3300 + PORT_OFFSET,
  /** the forwarder's control page (device list, offline switch per device) */
  control: 3399 + PORT_OFFSET,
  /** fake LAN printers (ESC/POS over TCP) */
  counterPrinter: 9301 + PORT_OFFSET,
  kitchenPrinter: 9302 + PORT_OFFSET,
} as const;

/** the real USB thermal printer (QA_USB_PRINTER=off: none; another /dev/usb/lpN: that one) */
export const USB_PRINTER = process.env['QA_USB_PRINTER'] ?? (KIT_ID === 'b' ? 'off' : '/dev/usb/lp0');

const DBP = KIT_ID === 'b' ? 'pos_qa_b' : 'pos_qa';
export const DB = { name: DBP, base: `${DBP}_base`, url: `postgres://pos:pos@127.0.0.1:5433/${DBP}` } as const;

/**
 * QA22: the fake printers' address the hub saves. Docker's bridge (docker0, 172.17.0.1 by default: private 172.16/12 as
 * the hub requires, fixed, and on this laptop whatever Wi-Fi it is on; the Postgres test container keeps Docker up), so
 * a Wi-Fi change can't drop the printers as in QA21. QA_PRINTER_HOST overrides; no docker0 → the LAN address as before.
 */
export function printerHost(): string {
  const forced = process.env['QA_PRINTER_HOST'];
  if (forced !== undefined && forced !== '') return forced;
  try {
    const m = /\binet\s+(\d+\.\d+\.\d+\.\d+)\//.exec(execSync('ip -4 addr show docker0', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    if (m !== null) return m[1]!;
  } catch {
    // no docker0: fall back below
  }
  return lanIp();
}

export function lanIp(): string {
  const forced = process.env['QA_LAN_IP'];
  if (forced !== undefined && forced !== '') return forced;
  const out = execSync('ip -4 route get 1.1.1.1', { encoding: 'utf8' });
  const m = /\bsrc\s+(\d+\.\d+\.\d+\.\d+)/.exec(out);
  if (m === null) throw new Error('no LAN IPv4 address (set QA_LAN_IP)');
  return m[1]!;
}

// ------------------------------------------------------------------------------------------------ demo people
export const RESTAURANT = {
  tenant: 'QA Desi Restaurant',
  branch: 'QA Desi Restaurant',
  address: '12 Food Street, Gulberg III, Lahore',
  phone: '042-3575-0000',
  ntn: '1234567-8',
} as const;
export const OWNER = { email: 'owner@qa-desi.test', password: 'qa-desi-demo-1', name: 'Arsalan', pin: '1111' } as const;

export type RoleKey = 'manager' | 'cashier' | 'senior_cashier' | 'order_taker' | 'pass';
/** role names as the owner app shows them; 'senior_cashier' is the kit's one custom role (setup.ts), the rest are defaults */
export const ROLE_NAME: Record<RoleKey, string> = { manager: 'Manager', cashier: 'Cashier', senior_cashier: 'Senior cashier', order_taker: 'Order taker', pass: 'Pass' };
export interface PersonPlan {
  name: string;
  role: RoleKey;
  pin: string;
}
export const PEOPLE: PersonPlan[] = [
  { name: 'Imran', role: 'manager', pin: '2222' },
  { name: 'Nadia', role: 'manager', pin: '3333' },
  { name: 'Sana', role: 'cashier', pin: '4444' },
  { name: 'Ali', role: 'cashier', pin: '5555' },
  // QA15: a custom role "Senior cashier" = the Cashier role's grants with Give a discount: Allowed (no manager PIN)
  { name: 'Zain', role: 'senior_cashier', pin: '6666' },
  { name: 'Bilal', role: 'order_taker', pin: '7777' },
  { name: 'Owais', role: 'order_taker', pin: '8888' },
  // the person who runs the Pass (default role Pass, 03b §3.4), in every kit since QA13 (QA12: no Pass user)
  { name: 'Kashif', role: 'pass', pin: '9999' },
];
/** UX audit people: kit B only (owner 2026-12-14: the audit runs on its own kit) */
const AUDIT_PEOPLE: PersonPlan[] = [
  // UX audit (2026-12-14): the headless screenshot run's OWN people (tools/qa/ux-shots.cjs), never used by a Chrome
  // tester, so the audit never signs a tester out (the hub allows one session per device)
  { name: 'Tahir', role: 'pass', pin: '1357' },
  { name: 'Rehan', role: 'manager', pin: '2468' },
  { name: 'Junaid', role: 'order_taker', pin: '8642' },
  // a second audit manager (approves live on his own phone, so a request is never answered from the device that asked)
  { name: 'Sadiq', role: 'manager', pin: '2580' },
  // the audit cashier: opens his own shift on Desk (audit) for the pay-flow shots
  { name: 'Faraz', role: 'cashier', pin: '4567' },
];
if (KIT_ID === 'b') PEOPLE.push(...AUDIT_PEOPLE);
export const pinOf = (name: string): string => (name === OWNER.name ? OWNER.pin : PEOPLE.find((p) => p.name === name)!.pin);

// ------------------------------------------------------------------------------------------------ devices
export type DeviceType = 'tablet' | 'cashier_kiosk' | 'kds' | 'phone';
export interface DevicePlan {
  key: string;
  name: string;
  type: DeviceType;
  /** its own browser origin: http://<LAN_IP>:<port> (the forwarder) */
  port: number;
  /** null = `everyone`; a list = `listed` (05a §3.3a: approvals and money answers only on a listed device) */
  listed: string[] | null;
  screens?: string[];
  /** a phone's owner (05a) */
  owner?: string;
  /** a kitchen screen's station name */
  station?: string;
  /** where the device opens */
  path: string;
  note: string;
}
const KIOSK_SCREENS = ['cashier', 'takeaway', 'parking', 'dine_in', 'manager'];
const TABLET_SCREENS = ['dine_in', 'takeaway', 'parking'];
export const DESK_DEVICES: DevicePlan[] = [
  { key: 'counter1', name: 'Counter 1', type: 'cashier_kiosk', port: 3301, listed: null, screens: KIOSK_SCREENS, path: '/staff/', note: 'shared kiosk (everyone signs in); its drawer is the scenarios\' drawer' },
  { key: 'counter2', name: 'Counter 2', type: 'cashier_kiosk', port: 3302, listed: ['Nadia', 'Ali', 'Zain', 'Sana', OWNER.name], screens: KIOSK_SCREENS, path: '/staff/', note: 'listed kiosk: Nadia (manager answers), Ali, Zain, Sana (QA17-22), Arsalan' },
  { key: 'tablet1', name: 'Tablet 1', type: 'tablet', port: 3303, listed: ['Bilal', 'Owais', 'Zain'], screens: TABLET_SCREENS, path: '/staff/', note: 'waiter tablet (Bilal, Owais) + Zain (Senior cashier, own-PIN discount) for the senior-role tablet test' },
  { key: 'tablet2', name: 'Tablet 2', type: 'tablet', port: 3304, listed: ['Bilal', 'Owais'], screens: TABLET_SCREENS, path: '/staff/', note: 'waiter tablet (Bilal, Owais)' },
  { key: 'imranPhone', name: 'Imran phone', type: 'phone', port: 3305, listed: ['Imran'], owner: 'Imran', screens: ['manager', 'dine_in'], path: '/staff/', note: "Imran's own phone: the approver (open it on a real phone on the same Wi-Fi)" },
  { key: 'kitchen', name: 'Kitchen screen', type: 'kds', port: 3306, listed: null, station: 'Karahi', path: '/kds/', note: 'kitchen screen of the Karahi station' },
  // the Pass tablet in every kit since QA13 (03b §3.1: a tablet profile with the `pass` screen and the branch's point); port 3311 as in the dine-in kit
  { key: 'passTablet', name: 'Pass tablet', type: 'tablet', port: 3311, listed: ['Kashif', 'Imran', OWNER.name], screens: ['pass'], path: '/staff/', note: 'the Pass (assembler): Kashif; Imran, Arsalan too' },
];
/** UX audit devices: kit B only (ports + 100 there: 3421-3425) */
const AUDIT_DEVICES: DevicePlan[] = [
  // UX audit (2026-12-14): the headless screenshot run's OWN devices (tools/qa/ux-shots.cjs, tools/qa/seed-rush.sh);
  // a Chrome tester never opens them, so the audit never takes a tester's device session
  { key: 'passAudit', name: 'Pass (audit)', type: 'tablet', port: 3321, listed: ['Tahir', 'Rehan'], screens: ['pass'], path: '/staff/', note: 'AUDIT ONLY (headless screenshots): the Pass, Tahir' },
  { key: 'phoneAudit', name: 'Phone (audit)', type: 'phone', port: 3322, listed: ['Rehan'], owner: 'Rehan', screens: ['manager', 'dine_in'], path: '/staff/', note: 'AUDIT ONLY (headless screenshots): manager phone, Rehan' },
  { key: 'kdsAudit', name: 'KDS (audit)', type: 'kds', port: 3323, listed: null, station: 'Karahi', path: '/kds/', note: 'AUDIT ONLY (headless screenshots): Karahi kitchen screen' },
  { key: 'deskAudit', name: 'Desk (audit)', type: 'cashier_kiosk', port: 3325, listed: ['Rehan', 'Faraz'], screens: KIOSK_SCREENS, path: '/staff/', note: 'AUDIT ONLY (headless screenshots): cashier desk, Faraz (own shift) / Rehan' },
  { key: 'phone2Audit', name: 'Phone 2 (audit)', type: 'phone', port: 3326, listed: ['Sadiq'], owner: 'Sadiq', screens: ['manager', 'dine_in'], path: '/staff/', note: 'AUDIT ONLY: second manager phone (Sadiq) for live approvals' },
  { key: 'tabletAudit', name: 'Tablet (audit)', type: 'tablet', port: 3324, listed: ['Junaid'], screens: TABLET_SCREENS, path: '/staff/', note: 'AUDIT ONLY (headless screenshots): waiter tablet, Junaid' },
];
if (KIT_ID === 'b') DESK_DEVICES.push(...AUDIT_DEVICES);
/** dine-in kit only (`qa.sh dinein`): one kitchen screen per other station and Bilal's phone (the Pass tablet :3311 is in
 *  DESK_DEVICES). Ports 3307-3310, 3312. */
export const DINE_DEVICES: DevicePlan[] = [
  { key: 'kdsBbq', name: 'KDS BBQ', type: 'kds', port: 3307, listed: null, station: 'BBQ', path: '/kds/', note: 'kitchen screen of the BBQ station' },
  { key: 'kdsTandoor', name: 'KDS Tandoor', type: 'kds', port: 3308, listed: null, station: 'Tandoor', path: '/kds/', note: 'kitchen screen of the Tandoor station (batch)' },
  { key: 'kdsHandi', name: 'KDS Handi', type: 'kds', port: 3309, listed: null, station: 'Handi', path: '/kds/', note: 'kitchen screen of the Handi station' },
  { key: 'kdsDrinks', name: 'KDS Drinks', type: 'kds', port: 3310, listed: null, station: 'Drinks', path: '/kds/', note: 'kitchen screen of the Drinks station' },
  // dine-in round 2: Bilal's own waiter phone (Food ready / I served on his tables)
  { key: 'bilalPhone', name: "Bilal's phone", type: 'phone', port: 3312, listed: ['Bilal'], owner: 'Bilal', screens: ['dine_in'], path: '/staff/', note: "Bilal's own waiter phone: Food ready / I served (a 390×844 window)" },
];
/** which kit the running data is: `desk` (setup / fresh / ready / rush / …) or `dine` (`qa.sh dinein`); qa.sh writes it on reset */
export const KIT_FILE = join(STATE, 'kit');
const kitWord = existsSync(KIT_FILE) ? readFileSync(KIT_FILE, 'utf8').trim() : '';
/** `blank` = `qa.sh blank`: a restaurant from zero (tenant + branch + owner only), set up by the tester in the owner app / hub admin */
export const KIT: 'desk' | 'dine' | 'blank' = kitWord === 'dine' ? 'dine' : kitWord === 'blank' ? 'blank' : 'desk';
/** the blank kit has no pre-paired devices (its ports are in BLANK_PORTS) */
const shift = (d: DevicePlan): DevicePlan => ({ ...d, port: d.port + PORT_OFFSET });
export const DEVICES: DevicePlan[] = (KIT === 'dine' ? [...DESK_DEVICES, ...DINE_DEVICES] : KIT === 'blank' ? [] : DESK_DEVICES).map(shift);
export const deviceOrigin = (ip: string, d: DevicePlan): string => `http://${ip}:${d.port}`;

// ------------------------------------------------------------------------------------------------ state files
export interface PairedDevice {
  key: string;
  device_id: string;
  token: string;
  device_type: DeviceType;
}
export interface SetupState {
  lan_ip: string;
  /** QA22: where the hub reaches the fake printers (printerHost()); absent in an older baseline → lan_ip */
  printer_host?: string;
  tenant_id: string;
  branch_id: string;
  owner_staff_id: string;
  staff: Record<string, string>;
  devices: Record<string, PairedDevice>;
  /** item name → item_id */
  items: Record<string, string>;
  /** table name → table_id */
  tables: Record<string, string>;
  /** station name → station_id */
  stations: Record<string, string>;
  point_id: string;
  /** usb: the real USB thermal printer the bills print on, when one was found at set-up (null = bills go to the fake counter printer) */
  printers: { counter: string; kitchen: string; usb?: string | null };
  /** dine-in kit only */
  dine?: DineState;
}
export interface DineState {
  /** zone name → zone_id; table name → zone name */
  zones: Record<string, string>;
  table_zone: Record<string, string>;
  /** table name → seats */
  seats: Record<string, number>;
  archived_table: string;
  /** option name → option_id; group name → option names; item name → group names */
  options: Record<string, string>;
  groups: Record<string, string[]>;
  item_groups: Record<string, string[]>;
  /** person → zones assigned; person → lead */
  assigned: Record<string, string[]>;
  leads: Record<string, string>;
}
export const DESK_SETUP_FILE = join(STATE, 'setup.json');
export const DINE_DIR = join(STATE, 'dine');
export const DINE_SETUP_FILE = join(DINE_DIR, 'setup.json');
export const SETUP_FILE = KIT === 'dine' ? DINE_SETUP_FILE : DESK_SETUP_FILE;
export const SCENARIO_FILE = join(STATE, 'scenario.json');

export function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
}
export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}
export function setupState(): SetupState {
  if (!existsSync(SETUP_FILE)) throw new Error('no QA set-up yet: run `qa-local/qa.sh setup`');
  return readJson<SetupState>(SETUP_FILE);
}

export const hubConfigPath = (): string => join(STATE, 'hub', 'config.json');
export const hubDbPath = (): string => join(STATE, 'hub', 'data', 'hub.sqlite');

/** `qa.sh printer off | on`: the fake printers switched off (`counter`, `kitchen`), one name per line; the slip printers read it */
export const PRINTERS_OFF_FILE = join(STATE, 'printers-off');

/**
 * The HUB's clock (S47: every stamp and screen use it), read from the `pos-hub-now-ms` meta of its /staff/ page; null
 * while the hub does not answer. QA9 kit fix: the kit times what the hub does on the hub's clock, never its own.
 */
export async function hubNowMs(): Promise<number | null> {
  try {
    const r = await fetch(`http://127.0.0.1:${PORTS.hub}/staff/`, { headers: { host: `localhost:${PORTS.hub}` }, signal: AbortSignal.timeout(2_000) });
    const m = /<meta name="pos-hub-now-ms" content="(\d+)">/.exec(await r.text());
    return m === null ? null : Number(m[1]);
  } catch {
    return null;
  }
}

/** wall time (QA tool: not product code, no Clock) */
// eslint-disable-next-line no-restricted-syntax -- QA dev tool, outside the product; F §6.7 applies to the apps
export const wallNow = (): number => Date.now();
export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------------------------------------ blank kit (`qa.sh blank`)
// A restaurant from ZERO: only what the owner API cannot create (no signup, no "create branch", M56) comes from the
// cloud CLI functions (seedTenant + issueRegistrationCode); everything else the tester sets up in the owner app and hub
// admin. Demo values only.
export const BLANK_DIR = join(STATE, 'blank');
export const BLANK_FILE = join(BLANK_DIR, 'blank.json');
export const BLANK_SAVED_DIR = join(BLANK_DIR, 'saved');
export const BLANK_ASSETS = join(QA, 'blank-assets');
export const BLANK_RESTAURANT = { tenant: 'QA Blank Restaurant', branch: 'Branch 1' } as const;
export const BLANK_OWNER = { email: 'blank-owner@qa.test', password: 'qa-blank-demo-1', name: 'Owner', pin: '1111' } as const;
export interface BlankState {
  lan_ip: string;
  /** unused in the blank kit (the tester adds printers in hub admin); here so health reads one field */
  printer_host?: string;
  tenant_id: string;
  branch_id: string;
  owner_staff_id: string;
  registration_code: string;
  code_expires_at: number;
}
export const blankState = (): BlankState => {
  if (!existsSync(BLANK_FILE)) throw new Error('no blank kit yet: run `qa-local/qa.sh blank`');
  return readJson<BlankState>(BLANK_FILE);
};
/** the forwarder's ports in the blank kit (no pre-paired device: the tester pairs each at /pair) and what each is suggested for */
const BLANK_PORTS_A: Array<{ port: number; use: string }> = [
  { port: 3301, use: 'Counter 1' },
  { port: 3302, use: 'Counter 2' },
  { port: 3303, use: 'Tablet 1' },
  { port: 3304, use: 'Tablet 2' },
  { port: 3305, use: 'Manager phone' },
  { port: 3306, use: 'kitchen screen' },
  { port: 3307, use: 'kitchen screen' },
  { port: 3308, use: 'kitchen screen' },
  { port: 3309, use: 'kitchen screen' },
  { port: 3310, use: 'spare' },
  { port: 3311, use: 'Pass' },
];
export const BLANK_PORTS = BLANK_PORTS_A.map((b) => ({ ...b, port: b.port + PORT_OFFSET }));

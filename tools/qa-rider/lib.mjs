/* eslint-disable no-restricted-syntax, no-undef -- a tool beside the product: real time, real ids, Node's own globals */
// Shared by the rider QA kit: where things are, who the demo people are, and how to call the hub. Demo data only.
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

export const REPO = fileURLToPath(new URL('../..', import.meta.url));
export const HERE_KIT = fileURLToPath(new URL('.', import.meta.url));
export const HOME = process.env.POS_RIDER_QA_HOME ?? join(homedir(), 'pos-qa-rider');
export const at = (...p) => join(HOME, ...p);
export const DB = 'pos_qa_rider';
export const PG = process.env.POS_RIDER_QA_PG ?? 'postgres://pos:pos@127.0.0.1:5433'; // the test-only Postgres of the repo's CLAUDE.md
export const CLOUD = 'http://127.0.0.1:4300';
export const HUB_PORT = 3300;
export const HUB = `http://127.0.0.1:${HUB_PORT}`;
export const BOARD = 7800;

/** Each device has an address of its own, so that one Chrome can be all of them. */
export const DEVICES = [
  { port: 3301, key: 'counter', name: 'Counter', type: 'cashier_kiosk', screens: ['takeaway', 'cashier', 'delivery', 'manager'], what: 'Sana: takes orders, sends riders, settles' },
  { port: 3302, key: 'counter2', name: 'Counter 2', type: 'cashier_kiosk', screens: ['takeaway', 'cashier', 'delivery', 'manager'], what: 'a second desk, for two people at once' },
  { port: 3303, key: 'tablet', name: 'Delivery tablet', type: 'tablet', screens: ['takeaway', 'delivery'], what: 'the Delivery screen on a tablet' },
  { port: 3304, key: 'manager', name: 'Hamza phone', type: 'phone', screens: ['manager'], people: ['Hamza', 'Arif'], what: 'the manager answers requests, To verify, Rider trips' },
  { port: 3305, key: 'console', name: null, what: 'the hub PC itself: /admin (Screens and phones, Approve a screen)' },
];
export const RIDERS = [
  { name: 'Owais', pin: '7001', port: 3311 },
  { name: 'Bilal', pin: '7002', port: 3312 },
  { name: 'Kashif', pin: '7003', port: 3313 },
  { name: 'Junaid', pin: '7004', port: 3314 },
  { name: 'Waqas', pin: '7005', port: 3315 },
];
/** For the emulator's app: the hub as it is, no kit in between but the address. */
export const EMULATOR_PORT = 3319;
/** The kit's printer (paper.mjs). The hub wants a private address; loopback.cjs leads this made-up one to 127.0.0.1. */
export const PRINTER = { address: '10.254.0.9', port: 9100 };
export const PEOPLE = [
  { name: 'Arif', role: 'owner', pin: '1234', what: 'owner; owner app: owner@arifchatkhara.pk / chatkhara-demo-1' },
  { name: 'Hamza', role: 'manager', pin: '2222', what: 'manager' },
  { name: 'Sana', role: 'cashier', pin: '3131', what: 'cashier: yours. Open her shift with a drawer first' },
  { name: 'Usman', role: 'cashier', pin: '3333', what: 'cashier of the kit\'s own evenings; leave him alone' },
  { name: 'Nida', role: 'waiter', pin: '5151', what: 'waiter, no rider, may do nothing here' },
  ...RIDERS.map((r) => ({ ...r, role: 'rider', what: 'rider' })),
];
/** One QA Handi: Rs 1,500 + 16 % = Rs 1,740 in cash; + 5 % = Rs 1,575 by JazzCash, Easypaisa or card. Area "Lake City": delivery free. */
export const DISH = { name: 'QA Handi', rupees: 1500 };
export const AREAS = [
  { name: 'Lake City', minutes: 20, charge: 0 },
  { name: 'Valencia', minutes: 35, charge: 100 },
];
export const POINT = { lat: 31.3712, lng: 74.2486 }; // the middle of the made-up city

const hubRequire = createRequire(join(REPO, 'apps/hub/package.json'));
const cloudRequire = createRequire(join(REPO, 'apps/cloud/package.json'));
export const Sqlite = () => hubRequire('better-sqlite3');
export const Pg = () => cloudRequire('pg');

const A32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function ulid(now = Date.now()) {
  let t = '';
  for (let i = 0, x = now; i < 10; i++, x = Math.floor(x / 32)) t = A32[x % 32] + t;
  return t + [...randomBytes(16)].map((b) => A32[b % 32]).join('');
}

export function writeSafe(file, text) {
  const t = `${file}.tmp`;
  writeFileSync(t, text, { mode: 0o600 });
  chmodSync(t, 0o600);
  renameSync(t, file);
}
export const readJson = (file, none) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : none);
export const kitState = () => {
  const s = readJson(at('state.json'), null);
  if (s === null) throw new Error('the kit has no data yet: kit.sh up');
  return s;
};

export async function http(method, url, headers = {}, body) {
  const res = await fetch(url, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const json = await res.json().catch(() => null);
  return { status: res.status, data: json?.data, error: json?.error };
}
/** The same from an address of its own (127.0.0.x), as every phone in a restaurant has one: the hub counts pairing by address. */
export function httpFrom(localAddress, method, path, body) {
  return new Promise((resolve, reject) => {
    const r = request({ host: '127.0.0.1', port: HUB_PORT, localAddress, method, path, headers: { host: `127.0.0.1:${HUB_PORT}`, 'content-type': 'application/json' } }, (res) => {
      let t = '';
      res.on('data', (x) => (t += x));
      res.on('end', () => resolve({ status: res.statusCode, ...JSON.parse(t) }));
    });
    r.on('error', reject);
    r.end(JSON.stringify(body));
  });
}
const kebab = (t) => t.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

/** One person signed in on one device of the kit. */
export class Person {
  constructor(state, device, name) {
    Object.assign(this, { state, device, name, staff_id: state.staff[name] });
  }
  async signIn() {
    const pin = PEOPLE.find((p) => p.name === this.name).pin;
    const r = await http('POST', `${HUB}/auth/pin`, { authorization: `Bearer ${this.device.token}` }, { staff_id: this.staff_id, pin, takeover: true });
    if (r.status !== 200) throw new Error(`${this.name} cannot sign in: ${r.status} ${r.error?.code}`);
    this.session = r.data.session_token;
    return this;
  }
  get headers() {
    return { authorization: `Bearer ${this.device.token}`, 'x-session-token': this.session };
  }
  /** The hub's answer as it is. `at` = when a rider's tap was made (X-Queued-At). */
  send(type, payload, atMs) {
    return http('POST', `${HUB}/commands/${kebab(type)}`, { ...this.headers, ...(atMs === undefined ? {} : { 'x-queued-at': String(atMs) }) }, {
      command_id: ulid(), tenant_id: this.state.tenant_id, branch_id: this.state.branch_id, command_type: type, payload, occurred_at: atMs ?? Date.now(), actor_id: this.staff_id, device_id: this.device.device_id,
    });
  }
  async command(type, payload, atMs) {
    const r = await this.send(type, payload, atMs);
    if (r.status !== 200) throw new Error(`${type} by ${this.name}: ${r.status} ${r.error?.code} ${JSON.stringify(r.error?.details ?? {})}`);
    return r.data.result;
  }
  async query(name, params = {}) {
    const r = await http('GET', `${HUB}/queries/${name}?${new URLSearchParams(params)}`, this.headers);
    if (r.status !== 200) throw new Error(`${name} by ${this.name}: ${r.status} ${r.error?.code}`);
    return r.data;
  }
}
export const rupees = (minor) => `Rs ${(minor / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
export const riderNamed = (name) => {
  const r = RIDERS.find((x) => x.name.toLowerCase() === String(name).toLowerCase());
  if (r === undefined) throw new Error(`which rider? ${RIDERS.map((x) => x.name).join(', ')}`);
  return r;
};

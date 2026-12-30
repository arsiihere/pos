/* eslint-disable no-restricted-syntax, no-undef -- a tool beside the product: real time, real ids, Node's own globals */
// kit.sh check: does the kit itself work? One Chromium goes through every device before QA is told KIT READY. A fault here is class C.
import console from 'node:console';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import process from 'node:process';
import { at, BOARD, DEVICES, kitState, Person, PEOPLE, PRINTER, REPO, RIDERS, ulid } from './lib.mjs';
import { papers } from './paper.mjs';
import { execFileSync } from 'node:child_process';

const { chromium } = createRequire(join(REPO, 'apps/client/package.json'))('@playwright/test');
const kit = (...a) => execFileSync('bash', ['kit.sh', ...a], { encoding: 'utf8' });
const shots = at('check');
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ ...(process.env.POS_RIDER_QA_CHROME === undefined ? {} : { executablePath: process.env.POS_RIDER_QA_CHROME }) });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const wrong = [];
async function part(what, f) {
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  try {
    await f(page);
    console.log(`  ok    ${what}`);
  } catch (e) {
    wrong.push(what);
    console.log(`  WRONG ${what}: ${e.message.split('\n').slice(0, 3).join(' ')}`);
  }
  await page.screenshot({ path: join(shots, `${what.replace(/\W+/g, '-')}.png`) }).catch(() => undefined);
  return page;
}
const pin = async (page, name) => {
  await page.getByRole('button', { name: new RegExp(name) }).first().click();
  const type = async () => {
    for (const c of PEOPLE.find((p) => p.name === name).pin) await page.getByRole('button', { name: c, exact: true }).first().click();
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  };
  const title = page.getByRole('heading', { name: 'enter your PIN' });
  const other = page.getByText('is signed in on this device'); // QA left someone signed in: the PIN once more takes over
  await type();
  await Promise.race([title.waitFor({ state: 'detached' }), other.waitFor()]);
  if (await other.isVisible()) await type();
  await title.waitFor({ state: 'detached' });
};
const open = (page, port) => page.goto(`http://localhost:${port}/qa/device`);
const row = (page, id) => page.locator(`.rd [data-order="${id}"]`);
const state = kitState();
// a rider whose phone still works (QA removes phones too) with nothing on the road, the ones QA uses least first
const { Sqlite } = await import('./lib.mjs');
const db = new (Sqlite())(at('hub/data/hub.sqlite'), { readonly: true });
const rider = RIDERS.toReversed().find((r) =>
  db.prepare('SELECT 1 FROM devices WHERE device_id = ? AND revoked_at IS NULL').get(state.devices[`phone:${r.name}`].device_id) !== undefined &&
  db.prepare("SELECT 1 FROM delivery_keys WHERE state = 'out' AND rider_staff_id = ?").get(state.staff[r.name]) === undefined);
if (rider === undefined) throw new Error('no rider with a working phone and nothing on the road: settle one, or start with fresh data');

const counter = await part('counter: Sana signs in, the Delivery board', async (page) => {
  await open(page, 3301);
  await page.waitForURL('**/staff/**');
  await pin(page, 'Sana');
  await page.waitForURL(/#\/./); // the app opens its first screen by itself; only then go on
  await page.getByText('New takeaway').first().waitFor();
  await page.evaluate(() => (location.hash = '#/delivery'));
  await page.locator('.dl.dl-s--board').waitFor();
});
await part('manager phone: Hamza signs in', async (page) => {
  await open(page, 3304);
  await page.waitForURL('**/staff/**');
  await pin(page, 'Hamza');
});
await part('the hub PC: the admin sign-in', async (page) => {
  await open(page, 3305);
  await page.waitForURL('**/admin**');
  await page.getByText('Hamza').first().waitFor();
});

// a trip for him: one order the kit makes, sent as Usman
const label = /^(D\d+)/m.exec(kit('order', '2'))[1];
const usman = await new Person(state, state.devices.robot, 'Usman').signIn();
const phone = await part(`${rider.name}'s phone: PIN, the rules, his trip`, async (page) => {
  await open(page, rider.port);
  await page.waitForURL('**/rider/');
  await pin(page, rider.name);
  await page.getByRole('button', { name: 'I understand' }).click();
});
const ids = db.prepare("SELECT root_order_id FROM delivery_keys WHERE state = 'waiting' ORDER BY rowid DESC LIMIT 2").pluck().all();
const stateOf = (id) => db.prepare('SELECT state FROM delivery_keys WHERE root_order_id = ?').pluck().get(id);
const sent = Date.now();
await usman.command('DispatchTrip', { trip_id: ulid(), rider_staff_id: state.staff[rider.name], order_ids: ids });
const until = async (what, f) => { for (let i = 0; i < 60; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 500)); } throw new Error(`never: ${what}`); };
const step = async (what, f) => { try { await f(); console.log(`  ok    ${what}`); } catch (e) { wrong.push(what); console.log(`  WRONG ${what}: ${e.message.split('\n')[0]}`); } await phone.screenshot({ path: join(shots, `${what.replace(/\W+/g, '-')}.png`) }); };
await step(`the trip reaches him (${label} and one more)`, async () => {
  const understood = phone.getByRole('button', { name: 'I understand' }); // the notice about his location
  await Promise.race([understood.click().catch(() => undefined), row(phone, ids[0]).waitFor()]);
  await row(phone, ids[0]).waitFor();
});
await part('the slip of his trip is on the board, under Paper', async (page) => {
  await until('a paper', () => papers().some((p) => p.at >= sent));
  await page.goto(`http://localhost:${BOARD}/paper`);
  await page.locator('img[alt=paper]').first().waitFor();
});
await step('without a signal his tap waits on the phone, a reload keeps it', async () => {
  kit('wifi', 'off', rider.name);
  await row(phone, ids[0]).click();
  await phone.getByRole('button', { name: 'Delivered', exact: true }).click();
  await phone.locator('[data-mode="cash"]').click();
  await phone.getByRole('button', { name: 'Yes, I have the cash' }).click();
  await phone.waitForTimeout(12_000);
  if (stateOf(ids[0]) !== 'out') throw new Error(`the hub has it already: ${stateOf(ids[0])}`);
  await phone.reload();
  await row(phone, ids[0]).waitFor();
});
await step('with the signal it goes by itself', async () => {
  kit('wifi', 'on', rider.name);
  await until('delivered', () => stateOf(ids[0]) === 'delivered');
});
await part('the map: his road is on the counter\'s board', async (page) => {
  kit('move', rider.name, '8');
  await page.close();
  await counter.locator('[data-seg="map"]').click();
  await counter.locator('[data-map="ready"]').waitFor();
  await counter.waitForFunction(() => document.querySelectorAll('[data-pin]').length > 1); // the restaurant and him
  await counter.waitForTimeout(1_500);
  await counter.screenshot({ path: join(shots, 'map.png') });
});
await step('the answer of a tap is lost: it is sent again, once in the hub', async () => {
  kit('lose', rider.name);
  await row(phone, ids[1]).click();
  await phone.getByRole('button', { name: 'Delivered', exact: true }).click();
  await phone.locator('[data-mode="cash"]').click();
  await phone.getByRole('button', { name: 'Yes, I have the cash' }).click();
  await until('delivered', () => stateOf(ids[1]) === 'delivered');
  await phone.waitForTimeout(3_000);
  const n = db.prepare("SELECT COUNT(*) FROM events WHERE event_type = 'DeliveryDelivered' AND stream_id = ?").pluck().get(ids[1]);
  if (n !== 1) throw new Error(`${n} times in the log`);
});
await part('exact size: the counter in a frame of 390 × 844', async (page) => {
  await page.goto(`http://localhost:${BOARD}/size?port=3301&w=390&h=844`);
  await page.frameLocator('iframe').getByText('Who is signing in?').waitFor();
  const w = await page.frames()[1].evaluate(() => innerWidth);
  if (w !== 390 || !page.frames()[1].url().includes('/staff/')) throw new Error(`the frame shows ${page.frames()[1].url()} at ${w}`);
});
await part('the board refuses a finding with a part missing', async (page) => {
  await page.goto(`http://localhost:${BOARD}/new`);
  await page.locator('[name=title]').fill('nothing');
  await page.getByRole('button', { name: 'Write it down' }).click();
  await page.getByText('missing:').waitFor();
});
await step('only 127.0.0.1 is open', async () => {
  const mine = [4300, 3300, BOARD, ...DEVICES.map((d) => d.port), ...RIDERS.map((r) => r.port), 3319, PRINTER.port].map((p) => p.toString(16).toUpperCase().padStart(4, '0'));
  const { existsSync, readFileSync } = await import('node:fs');
  const bad = ['/proc/net/tcp', '/proc/net/tcp6'].filter((f) => existsSync(f)).flatMap((f) => readFileSync(f, 'utf8').split('\n').slice(1)).map((l) => l.trim().split(/\s+/)).filter((c) => c[3] === '0A' && mine.includes(c[1]?.split(':')[1]) && c[1].split(':')[0] !== '0100007F');
  if (bad.length > 0) throw new Error(`open wider: ${bad.map((c) => parseInt(c[1].split(':')[1], 16)).join()}`);
});
db.close();
await browser.close();
console.log(wrong.length === 0 ? `the kit works; pictures in ${shots}` : `${wrong.length} parts of the kit are wrong; pictures in ${shots}`);
process.exit(wrong.length === 0 ? 0 : 1);

import { spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { cpSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SnapshotTableQrSchema, type BranchConfig, type EventDraft } from '@pos/events';
import { guestServiceOf, startGuestDoor } from '../../src/guest/index.js';
import { qrSvg } from '../../src/lib/qr.js';
import { cryptoSecrets } from '../../src/lib/secrets.js';
import { createTestHub, seedDirectory } from '../helpers/test-hub.js';
import { fixtureMenu, openDay } from '../orders/fixtures.js';

// 02q plan task 4, started by tools/phone-test/run.sh on the owner's laptop: a hub with an invented menu in a throwaway
// folder and the real guest door on the laptop's Wi-Fi address, so that real phones can scan. Not a test of the gate.

const PORT = Number(process.env.PORT ?? 8090);

/** the address a phone on the same Wi-Fi reaches: the one this machine uses for the way out (nothing is sent) */
const address = await new Promise<string>((ok, no) => {
  const s = createSocket('udp4');
  s.on('error', no);
  s.connect(53, '192.0.2.1', () => {
    ok(s.address().address);
    s.close();
  });
}).catch(() => '');
if (address === '') {
  console.log('STOP: this laptop is not on a network. Join the Wi-Fi first.');
  process.exit(1);
}

const base = fixtureMenu();
const naan = base.items.find((i) => i.item_id === 'I_NAAN')!;
const dish = (item_id: string, name: string, price: number, category_id: string, sort_order: number, description: string | null = null) => ({ ...naan, item_id, name, price_minor: price * 100, category_id, sort_order, description });
const category = (category_id: string, name: string, sort_order: number) => ({ ...base.categories[0]!, category_id, name, sort_order });
const menu: BranchConfig = {
  ...base,
  floors: base.floors.map((f) => ({ ...f, tables: f.tables.map((t) => ({ ...t, name: t.table_id === 'T1' ? '1' : '2' })) })),
  categories: [...base.categories, category('DEMO_BBQ', 'BBQ', 90), category('DEMO_DRINKS', 'Drinks', 91)],
  items: [
    ...base.items,
    { ...dish('DEMO_1', 'Seekh kebab', 960, 'DEMO_BBQ', 1, 'Four skewers, for two people'), companions: [{ item_id: 'I_NAAN', quantity: 4 }, { item_id: 'DEMO_4', quantity: 2 }] },
    dish('DEMO_2', 'Malai boti', 1150, 'DEMO_BBQ', 2),
    dish('DEMO_3', 'Chicken tikka', 620, 'DEMO_BBQ', 3),
    dish('DEMO_4', 'Lassi', 250, 'DEMO_DRINKS', 1, 'Sweet or salted'),
    dish('DEMO_5', 'Doodh patti', 180, 'DEMO_DRINKS', 2),
    dish('DEMO_6', 'Fresh lime', 220, 'DEMO_DRINKS', 3),
  ],
  table_qr: SnapshotTableQrSchema.parse({ enabled: true, template: process.env.TEMPLATE ?? 'bands', show_item_time: process.env.TIMES !== undefined, highlights: [{ item_id: 'DEMO_2', windows: [] }, { item_id: 'DEMO_4', windows: [] }], repeat_category_ids: [naan.category_id, 'DEMO_DRINKS'], after_meal_item_id: 'DEMO_5', note_chips: [{ chip_id: 'mild', en: 'Less spicy', ur: 'کم مرچ', allergy: false }, { chip_id: 'nuts', en: 'No nuts', ur: 'میوہ نہیں', allergy: true }], shortcuts: [{ shortcut_id: 'water', kind: 'call', name_en: 'Water', name_ur: 'پانی', icon: 'water' }, { shortcut_id: 'clean', kind: 'call', name_en: 'Clean the table', name_ur: 'میز صاف کریں', icon: 'clean' }, { shortcut_id: 'roti', kind: 'order', name_en: '4 naan', name_ur: '4 نان', icon: '', item_id: 'I_NAAN', quantity: 4 }] }),
};

const hub = await createTestHub();
hub.deps.secrets = cryptoSecrets;
await seedDirectory(hub);
openDay(hub, { menu });
const CODES = { T1: hub.deps.secrets.crockford(12), T2: hub.deps.secrets.crockford(12) };
hub.deps.writer.run((tx) =>
  void tx.append(
    Object.entries(CODES).map(([table_id, code]) => ({ stream_type: 'table', stream_id: table_id, event_type: 'TableQrCodeSet', schema_version: 1, payload: { table_id, code, by_staff_id: 'S_MGR' }, occurred_at: tx.clock.branchNow(), actor_id: 'S_MGR', device_id: 'D1' }) as unknown as EventDraft),
  ),
);
// SERVE=1: what is sent stands on the table a moment later (the page after the meal)
if (process.env.SERVE !== undefined) {
  setInterval(() => {
    const open = hub.deps.db.prepare('SELECT order_id, json_group_array(order_item_id) AS ids FROM order_lines WHERE served_at IS NULL GROUP BY order_id').all() as Array<{ order_id: string; ids: string }>;
    for (const o of open) hub.deps.writer.run((tx) => void tx.append([{ stream_type: 'order', stream_id: o.order_id, event_type: 'ItemServed', schema_version: 1, payload: { order_item_ids: JSON.parse(o.ids), source: 'tap' }, occurred_at: tx.clock.branchNow(), actor_id: 'S_MGR', device_id: 'D1' } as unknown as EventDraft]));
  }, 1_000);
}
// the test hub's clock stands still: here it goes with the real one
const mono = (): number => Number(process.hrtime.bigint() / 1_000_000n);
const from = { hub: hub.clock.branchNow(), real: mono() };
setInterval(() => hub.clock.set(from.hub + mono() - from.real), 100);

// PHOTOS=<folder with <item_id>.webp|jpg>: the menu with pictures (B-13)
if (process.env.PHOTOS !== undefined) cpSync(process.env.PHOTOS, join(hub.deps.config.data_dir, 'media', 'items'), { recursive: true });
hub.deps.ownIPv4 = [address];
hub.deps.config.guest = { enabled: true, address, port: PORT };
if ((await startGuestDoor(hub.app, hub.deps)) === null) {
  console.log(`STOP: port ${PORT} is taken. Close the other window of this test, or run it with PORT=8095.`);
  process.exit(1);
}

const link = (code: string) => `http://${address}:${PORT}/q/${code}`;
const cards = Object.values(CODES).map((code, i) => `<figure>${qrSvg(link(code))}<figcaption>Table ${i + 1}</figcaption></figure>`);
const STEPS = [
  'Android: camera se <b>Table 1</b> scan karein. Naam likhein, menu kholein.',
  'iPhone: camera se <b>Table 1</b> scan karein. Poochay ga "Are you together?" → <b>Yes</b>.',
  'Dono phones par + dabayein. "Our order" mein dono par wohi cheezein honi chahiyein, 1 second ke andar.',
  'iPhone ki screen 1 minute band karein. Is dauran Android par kuch daalein. iPhone kholein: khud theek ho jana chahiye.',
  'Dono par page refresh karein. Wohi table, wohi naam, wohi cart.',
  'Ek phone ka Wi-Fi band karein: "Reconnecting…". Wapas on karein: khud theek.',
  'Ek phone par <b>اردو</b> dabayein. Kuch kata hua ya ulta to nahi?',
  '"Our order" → <b>Send to kitchen</b> → <b>Yes, send it</b>. Dono phones par 5 se ginti. Doosre phone se <b>Stop, take it back</b>: cheezein dono par wapas. Phir dobara bhejein aur rukein: dono par "Order received".',
  'iPhone se <b>Table 2</b> scan karein. Sirf us ki apni cheezein saath jani chahiyein.',
];
const page = join(tmpdir(), 'pos-phone-test.html');
writeFileSync(
  page,
  `<!doctype html><meta charset="utf-8"><title>Phone test</title><style>body{font:19px/1.6 system-ui;margin:32px auto;max-width:900px;padding:0 16px}div{display:flex;gap:40px;flex-wrap:wrap}figure{margin:0;text-align:center;font-weight:700;font-size:26px}svg{width:300px;height:300px}li{margin:10px 0}</style>
<h1>Asli phones ka test, 10 minute</h1><p>Dono phones isi Wi-Fi par hon jis par ye laptop hai.</p><div>${cards.join('')}</div><ol>${STEPS.map((s) => `<li>${s}</li>`).join('')}</ol>
<p>Page abhi sada hai (tasveerein baad mein): ye theek hai. Order sirf is laptop tak jata hai, kisi kitchen ko nahi. Jo step ghalat ho, us ka number aur phone lead chat mein likh dein.</p>`,
);
spawn('xdg-open', [page], { stdio: 'ignore', detached: true }).on('error', () => undefined).unref();
console.log(`\nTAYAR. Laptop par ye page khul gaya hai: ${page}\n`);
Object.values(CODES).forEach((code, i) => console.log(`  Table ${i + 1}: ${link(code)}`));
console.log('\nPhone par page na khule: phone usi Wi-Fi par hai? Phir bhi nahi, to laptop ka firewall:');
console.log(`  sudo ufw allow ${PORT}/tcp        (test ke baad: sudo ufw delete allow ${PORT}/tcp)`);
console.log('\nKhatam karne ke liye Ctrl+C.\n');

const stop = async (): Promise<void> => {
  guestServiceOf(hub.app).stop();
  await hub.close();
  process.exit(0);
};
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());

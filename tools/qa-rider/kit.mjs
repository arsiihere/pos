/* eslint-disable no-restricted-syntax, no-undef -- a tool beside the product: real time, real ids, Node's own globals */
// What the rider kit can do from the terminal and from its Actions page. The hub is only spoken to as its own screens and the rider's phone do.
// `ledger` reads the hub's event log and adds it up by its own rules; it uses no table and no sum of the hub's.
import console from 'node:console';
import { readFile, writeFile } from 'node:fs/promises';
import process from 'node:process';
import { asText, count, load, secretIn } from './board.mjs';
import { at, BOARD, DISH, HUB, kitState, Person, POINT, RIDERS, riderNamed, rupees, Sqlite, ulid } from './lib.mjs';

const [what, ...rest] = process.argv.slice(2);
const MARK = '<!-- kit: everything below is written by kit.sh sync -->';
const flag = (n, none) => { const i = rest.indexOf(`--${n}`); return i < 0 ? none : rest[i + 1] === undefined || rest[i + 1].startsWith('--') ? true : rest[i + 1]; };
const plain = rest.filter((a, i) => !a.startsWith('--') && !(rest[i - 1]?.startsWith('--') && !['--paid', '--mock'].includes(rest[i - 1])));
const state = () => (kitState.known ??= kitState());
const usman = () => new Person(state(), state().devices.robot, 'Usman').signIn();
const hamza = () => new Person(state(), state().devices.robot2, 'Hamza').signIn();
const price = (foods, mode, charge = 0) => Math.round(foods * DISH.rupees * 100 * (mode === 'cash' ? 1.16 : 1.05)) + charge * 100;
const events = (types) => {
  const db = new (Sqlite())(at('hub/data/hub.sqlite'), { readonly: true });
  try {
    return db.prepare(`SELECT seq, event_type AS type, payload, occurred_at AS at, actor_id FROM events ${types === undefined ? '' : `WHERE event_type IN (${types.map(() => '?').join()})`} ORDER BY seq`).all(...(types ?? [])).map((e) => ({ ...e, p: JSON.parse(e.payload) }));
  } finally {
    db.close();
  }
};

// ---------------------------------------------------------------- order
const GUESTS = ['Omar', 'Ayesha', 'Saad', 'Hina', 'Tariq', 'Zoya', 'Fahad', 'Mariam'];
async function place(by, cook, { foods = 1, area = 'Lake City', name, paid = false } = {}) {
  const s = state();
  if (s.areas[area] === undefined) throw new Error(`the areas: ${Object.keys(s.areas).join(', ')}`);
  const order_id = ulid();
  const n = Math.floor(Math.random() * 9000) + 1000;
  const who = name ?? GUESTS[n % GUESTS.length];
  const { token } = await by.command('SubmitOrder', {
    order_id, order_type: 'delivery', lines: [{ order_item_id: ulid(), item_id: s.dish, quantity: foods }],
    delivery: { phone: `0300555${n}`, customer_name: who, pay_plan: paid ? 'prepaid' : 'cod', area_id: s.areas[area], address_text: `House ${n % 200}, Block ${'ABCDE'[n % 5]}`, landmark: 'Near the made-up park' },
  });
  const lines = events(['ItemAdded']).filter((e) => e.p.order_id === order_id);
  if (paid) {
    const amount = price(foods, 'cash', area === 'Valencia' ? 100 : 0);
    await openShift(by);
    await by.command('AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: amount, expected_due_minor: amount });
    await by.command('CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: amount });
  }
  // the hub hands the dish to its station on its next tick; then the Pass says Done and Ready
  const order_item_ids = lines.filter((l) => l.p.item_id === s.dish).map((l) => l.p.order_item_id);
  for (const order_item_id of order_item_ids) {
    for (let i = 0; ; i++) {
      const r = await cook.send('DoneItem', { order_item_id, confirm: true });
      if (r.status === 200) break;
      if (r.error?.code !== 'ITEM_WRONG_STAGE' || i > 60) throw new Error(`Done: ${r.error?.code} ${JSON.stringify(r.error?.details)}`);
      await new Promise((x) => setTimeout(x, 250));
    }
  }
  await cook.command('MarkReadyToServe', { order_id, point_id: s.point_id, order_item_ids });
  return { order_id, foods, area, who, token };
}
async function openShift(by) {
  const r = await by.send('OpenShift', { float_minor: 5_000_00, as_drawer: true });
  if (r.status !== 200 && !['SHIFT_ALREADY_OPEN', 'DRAWER_SHIFT_OPEN'].includes(r.error?.code)) throw new Error(`Usman's shift: ${r.error?.code} ${JSON.stringify(r.error?.details)}`);
}

// ---------------------------------------------------------------- evening
/** Five riders, four orders each, Usman at the desk. The book is kept by hand here: prices worked out above, cash as it changes hands. */
async function evening() {
  const seed = Number(plain[0] ?? Date.now() % 100000);
  const leave = Number(flag('leave', 2));
  let a = seed >>> 0;
  const r = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const [by, cook] = [await usman(), await hamza()];
  await openShift(by);
  const s = state();
  const shift = events(['ShiftOpened']).filter((e) => e.p.staff_id === s.staff.Usman).at(-1).p.shift_id;
  const before = ledger().shifts.get(shift).cash;
  const book = { cash: 0, jazzcash: 0, card: 0, lines: [] };
  let n = 0;
  const base = Date.now() % 10_000_000; // a number is used once, also when the same evening is played again
  const trips = [];
  for (const rider of RIDERS) {
    const bags = [];
    for (let i = 0; i < 4; i++) bags.push(await place(by, cook, { foods: 1 + Math.floor(r() * 3) }));
    const trip_id = ulid();
    await by.command('DispatchTrip', { trip_id, rider_staff_id: s.staff[rider.name], order_ids: bags.map((b) => b.order_id) });
    trips.push({ rider, bags, trip_id, left: Date.now() });
  }
  for (const [i, t] of trips.entries()) {
    const phone = await new Person(s, s.devices[`robot:${t.rider.name}`], t.rider.name).signIn();
    const cash = [], ticks = [];
    for (const [k, b] of t.bags.entries()) {
      const it = { order_id: b.order_id, trip_id: t.trip_id };
      const how = k === 3 ? 'back' : k === 0 ? 'cash' : r() < 0.4 ? 'jazzcash' : r() < 0.4 ? 'card' : 'cash';
      const when = t.left + 100 + k * 100; // his own time, sent later (X-Queued-At)
      if (how === 'back') { await phone.command('MarkDeliveryCameBack', { ...it, came_back_id: ulid(), reason: 'customer_not_found' }, when); continue; }
      if (how === 'cash') { await phone.command('MarkDeliveryDelivered', { ...it, rider_said: 'cash' }, when); cash.push(b); continue; }
      const id = ulid();
      const reference = how === 'card' ? `${'ABCDEFGHJK'[seed % 10]}${String((base + (n += 1)) % 100000).padStart(5, '0')}` : `TID${base}${String((n += 1)).padStart(2, '0')}`;
      await phone.command('RecordDoorPayment', { ...it, door_payment_id: id, mode_id: how, shown_minor: price(b.foods, how), reference }, when);
      await phone.command('MarkDeliveryDelivered', it, when);
      ticks.push({ b, how, id, reference });
    }
    const brings = cash.reduce((x, b) => x + price(b.foods, 'cash'), 0);
    const line = `${t.rider.name.padEnd(7)} brings ${rupees(brings)} in cash (${cash.length} orders)${ticks.map((x) => `, ${x.how} ${rupees(price(x.b.foods, x.how))} number ${x.reference}`).join('')}, one bag back`;
    if (i >= RIDERS.length - leave) { book.lines.push(`${line}: NOT settled, for you`); continue; }
    await by.command('ConfirmBag', { order_id: t.bags[3].order_id, trip_id: t.trip_id, here: true });
    await by.command('SettleRider', {
      settlement_id: ulid(), attempt_id: ulid(), rider_staff_id: s.staff[t.rider.name], order_ids: t.bags.slice(0, 3).map((b) => b.order_id), trip_ids: [], given_minor: brings, mode_id: 'cash',
      door_paid: ticks.map((x) => ({ order_id: x.b.order_id, door_payment_id: x.id, mode_id: x.how, reference: x.reference, seen_minor: price(x.b.foods, x.how) })), door_payments_seen: ticks.map((x) => x.id),
    });
    book.cash += brings;
    for (const x of ticks) book[x.how] += price(x.b.foods, x.how);
    book.lines.push(`${line}: settled`);
  }
  const l = ledger().shifts.get(shift);
  const ok = l.cash - before === book.cash && l.cash === l.hub;
  console.log(`evening ${seed}\n  ${book.lines.join('\n  ')}\nUsman's drawer: the book says + ${rupees(book.cash)}, the hub's log says + ${rupees(l.cash - before)}, the hub says it holds ${rupees(l.hub)}: ${ok ? 'RIGHT' : 'WRONG'}\nby JazzCash ${rupees(book.jazzcash)}, by card ${rupees(book.card)}`);
  if (!ok) process.exitCode = 1;
}

// ---------------------------------------------------------------- the ledger
/** Σ cash of every shift, and what each rider should have on him, from the events alone. */
function ledger() {
  const s = state();
  const name = Object.fromEntries(Object.entries(s.staff).map(([k, v]) => [v, k]));
  const shifts = new Map(), orders = new Map(), riders = new Map(), unknown = new Map(), bills = new Map(), charges = new Map(), lines = new Map();
  const rider = (id) => riders.get(id) ?? riders.set(id, { name: name[id] ?? id, floats: 0, debts: new Map() }).get(id);
  const order = (id) => orders.get(id) ?? orders.set(id, { id, foods: 0, other: false, charge: 0, state: 'waiting', paid: [], said: null, door: [], rider: null, trip: null, bag: null }).get(id);
  const cash = (shift, x, why) => { const h = shifts.get(shift); if (h === undefined || x === 0) return; h.cash += x; h.why[why] = (h.why[why] ?? 0) + x; };
  for (const { type, p } of events()) {
    switch (type) {
      case 'ShiftOpened': shifts.set(p.shift_id, { who: name[p.staff_id] ?? p.staff_id, cash: p.float_minor, why: { 'opened with': p.float_minor }, open: true, counted: null }); break;
      case 'ShiftCounted': shifts.get(p.shift_id).counted = p.counted_minor; break;
      case 'ShiftClosed': shifts.get(p.shift_id).open = false; break;
      case 'ItemAdded': { const o = order(p.order_id); lines.set(p.order_item_id, { o, dish: p.item_id === s.dish }); if (p.item_id === s.dish) o.foods += p.quantity ?? 0; else if (p.name !== 'Delivery charge') o.other = true; break; }
      case 'OrderPlaced': { const o = order(p.order_id), key = String(p.table_key ?? ''); o.token = p.token ?? o.token; if (key.startsWith('delivery:') && key.slice(9) !== p.order_id) o.root = key.slice(9); break; }
      case 'OrderCancelled': order(p.order_id).state = 'cancelled'; break;
      // a dish taken off, voided or free is one dish less to pay; any other line, a free one voided later, or a discount: on paper
      case 'ItemRemoved': case 'ItemVoided': case 'LineComped': {
        const l = lines.get(p.order_item_id);
        if (l === undefined) break;
        if (!l.dish || p.units === undefined || (p.comp_voided_minor ?? 0) > 0) l.o.other = true; else l.o.foods -= p.units;
        break;
      }
      case 'DiscountApplied': case 'DiscountRemoved': if (bills.has(p.bill_id)) order(bills.get(p.bill_id)).other = true; break;
      case 'DeliveryDetailsSet': { const o = order(p.order_id); o.delivery = true; o.charge = p.charge_minor; charges.set(p.charge_line_id, o); break; }
      case 'LinePriceSet': if (charges.has(p.order_item_id)) charges.get(p.order_item_id).charge = p.price_minor; break; // a new area, or a manager's charge
      case 'TripDispatched': for (const id of p.order_ids) Object.assign(order(id), { state: 'out', rider: p.rider_staff_id, trip: p.trip_id, said: null, bag: null }); rider(p.rider_staff_id).floats += p.float_minor; if (p.shift_id !== undefined) cash(p.shift_id, -p.float_minor, 'change money to riders'); break;
      case 'DeliveryDelivered': { const o = order(p.order_id); Object.assign(o, { state: 'delivered', bag: null, said: p.rider_said ?? o.said }); break; }
      case 'DeliveryCameBack': Object.assign(order(p.order_id), { state: 'came back', bag: p.by === 'rider' ? 'NOT ASKED YET' : 'here' }); break;
      case 'DeliveryBagChecked': order(p.order_id).bag = p.here ? 'here' : 'missing'; break;
      case 'BillOpened': if (String(p.bill_key).startsWith('delivery:')) bills.set(p.bill_id, p.bill_key.slice(9)); break;
      case 'InvoiceIssued': if (bills.has(p.bill_id)) order(bills.get(p.bill_id)).billed = true; break;
      case 'BillReopened': if (bills.has(p.bill_id)) order(bills.get(p.bill_id)).billed = false; break;
      case 'DoorPaymentRecorded': order(p.order_id).door.push({ id: p.door_payment_id, mode: p.mode_id, minor: p.shown_minor, trip: p.trip_id }); break;
      case 'PaymentAdded': cash(p.shift_id, p.payment_class !== 'cash' ? 0 : p.direction === 'out' ? -p.amount_minor : p.amount_minor, 'paid on bills'); break;
      case 'PaymentRemoved': cash(p.shift_id, p.payment_class !== 'cash' ? 0 : p.direction === 'out' ? p.amount_minor : -p.amount_minor, 'taken off bills'); break;
      case 'RiderSettled': {
        cash(p.shift_id, p.drawer_delta_minor, 'riders: change money back, extra, short');
        rider(p.rider_staff_id).floats -= p.float_minor;
        for (const id of p.order_ids) order(id).state = 'settled';
        // what he put on the table must be exactly what the drawer rose by: his cash orders + this delta
        const paid = (p.orders ?? []).filter((o) => o.booked === 'cash').reduce((x, o) => x + o.cash_minor, 0);
        if (p.orders !== undefined && paid + p.drawer_delta_minor !== p.given_minor) odd.push(`a settle of ${rider(p.rider_staff_id).name}: he gave ${rupees(p.given_minor)}, the drawer rose by ${rupees(paid + p.drawer_delta_minor)}`);
        break;
      }
      case 'RiderShortBooked': rider(p.rider_staff_id).debts.set(p.receivable_id, p.amount_minor); break;
      case 'DoorPaymentChargedToRider': rider(p.rider_staff_id).debts.set(p.receivable_id, p.amount_minor - p.extra_used.reduce((x, y) => x + y.amount_minor, 0)); break;
      case 'DoorPaymentChargeLifted': rider(p.rider_staff_id).debts.delete(p.receivable_id); break;
      case 'RiderShortRepaid': cash(p.shift_id, p.amount_minor, 'riders pay their debts'); // falls through
      case 'RiderShortWrittenOff': { const d = rider(p.rider_staff_id).debts; if (d.has(p.receivable_id)) d.set(p.receivable_id, d.get(p.receivable_id) - p.amount_minor); break; }
      case 'DoorPaymentReturned': { cash(p.shift_id, -p.cash_minor, `given back for payments at the door`); if (p.covered_receivable_id !== undefined) for (const x of riders.values()) if (x.debts.has(p.covered_receivable_id)) x.debts.set(p.covered_receivable_id, x.debts.get(p.covered_receivable_id) - p.covered_minor); break; }
      case 'PettyCashAdvanced': case 'PettyCashOut': case 'PettyCashDropped': cash(p.shift_id, -p.amount_minor, 'petty cash and safe'); break;
      case 'PettyCashIn': cash(p.shift_id, p.amount_minor, 'petty cash and safe'); break;
      case 'PettyCashSettled': cash(p.shift_id, p.returned_minor, 'petty cash and safe'); break;
      default: if (/Cash|Khata|Supplier.*Paid/.test(type)) unknown.set(type, (unknown.get(type) ?? 0) + 1);
    }
  }
  for (const [id, o] of orders) if (o.root !== undefined) { const r = order(o.root); r.foods += o.foods; r.other ||= o.other; orders.delete(id); }
  // only to compare: what the hub itself believes
  const db = new (Sqlite())(at('hub/data/hub.sqlite'), { readonly: true });
  for (const [id, h] of shifts) h.hub = db.prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(id);
  for (const [id, r] of riders) r.hub = db.prepare('SELECT COALESCE(SUM(amount_minor - repaid_minor - written_off_minor - covered_minor), 0) FROM rider_receivables WHERE rider_staff_id = ? AND lifted_at IS NULL').pluck().get(id);
  db.close();
  return { shifts, riders, orders, unknown };
}
const odd = [];

function showLedger() {
  const { shifts, riders, orders, unknown } = ledger();
  const mark = (mine, hub) => (mine === hub ? 'the hub says the same' : `THE HUB SAYS ${rupees(hub)}`);
  console.log('DRAWERS (added up from the hub\'s log)');
  for (const h of shifts.values()) {
    console.log(`  ${h.who}${h.open ? '' : ' (closed)'}: ${rupees(h.cash)}, ${mark(h.cash, h.hub)}${h.counted === null ? '' : `; counted ${rupees(h.counted)}`}`);
    for (const [why, x] of Object.entries(h.why)) console.log(`      ${x < 0 ? '−' : '+'} ${rupees(Math.abs(x))}  ${why}`);
  }
  console.log('RIDERS (what each should have on him now)');
  for (const [id, r] of riders) {
    const mine = [...orders.values()].filter((o) => o.rider === id && ['out', 'delivered', 'came back'].includes(o.state));
    const debt = [...r.debts.values()].reduce((x, y) => x + y, 0);
    let sum = r.floats;
    console.log(`  ${r.name}: change money ${rupees(r.floats)}, debts ${rupees(debt)} (${mark(debt, r.hub)})`);
    for (const o of mine) {
      const label = o.token === undefined ? o.id.slice(-5) : `D${o.token}`;
      if (o.state === 'came back') { console.log(`      ${label} came back, bag ${o.bag}`); continue; }
      if (o.other) { console.log(`      ${label} ${o.state}: changed by hand (another dish, a void, a discount): work it out on paper`); continue; }
      if (o.billed === true) { console.log(`      ${label} ${o.state}: PAID before, he takes no money`); continue; }
      const [c, w] = [price(o.foods, 'cash') + o.charge, price(o.foods, 'jazzcash') + o.charge];
      const tapped = o.door.filter((d) => d.trip === o.trip).map((d) => `${d.mode} ${rupees(d.minor)}${d.minor === w ? '' : ' (THE PRICE IS ' + rupees(w) + ')'}`).join(', ');
      if (tapped === '' && o.state === 'delivered' && o.said !== 'already_paid') sum += c;
      console.log(`      ${label} ${o.state}: ${rupees(c)} in cash or ${rupees(w)} by wallet or card; he said ${tapped || o.said || 'nothing'}`);
    }
    console.log(`      = he should have ${rupees(sum)} (change money + delivered orders with no wallet or card tap)`);
  }
  for (const x of odd) console.log(`ODD: ${x}`);
  for (const [t, n] of unknown) console.log(`NOT COUNTED HERE: ${n} × ${t}; the ledger does not know what it does to a drawer`);
}

// ---------------------------------------------------------------- move
async function move() {
  const r = riderNamed(plain[0]);
  const minutes = Math.min(60, Math.max(1, Number(plain[1] ?? 10)));
  const s = state();
  const id = s.staff[r.name];
  const trip = events(['TripDispatched']).filter((e) => e.p.rider_staff_id === id).at(-1);
  if (trip === undefined) throw new Error(`${r.name} has no trip`);
  const place = (east, north) => ({ lat: POINT.lat + north / 111_195, lng: POINT.lng + east / (111_195 * Math.cos((POINT.lat * Math.PI) / 180)) });
  // out to the east, a stop of 4 minutes, then north: the last point is now
  const end = Date.now(), from = Math.max(trip.at, end - minutes * 60_000);
  const points = [];
  for (let t = from; t <= end; t += 15_000) {
    const m = (t - from) / 60_000, go = Math.min(m, 3) + Math.max(0, m - 7);
    points.push({ t, ...place(Math.min(go, 4) * 350, Math.max(0, go - 4) * 350), acc: 8, spd: m > 3 && m < 7 ? 0 : 6, ...(flag('mock', false) ? { mock: true } : {}) });
  }
  const gap = flag('gap', null);
  const gaps = gap === null ? [] : [{ from: Math.round(from + (end - from) / 2), to: Math.round(from + ((end - from) * 3) / 4), reason: gap }];
  const kept = gaps.length === 0 ? points : points.filter((p) => p.t < gaps[0].from || p.t > gaps[0].to);
  const chunks = [];
  for (let i = 0; i < kept.length; i += 100) chunks.push({ chunk_id: ulid(), trip_id: trip.p.trip_id, staff_id: id, points: kept.slice(i, i + 100), gaps: i === 0 ? gaps : [] });
  // the hub takes a road only from a phone he has signed in on (12r §6.9 step 2); a session is per phone, his own one goes on
  await new Person(s, s.devices[`robot:${r.name}`], r.name).signIn();
  const res = await fetch(`${HUB}/delivery/track`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${s.devices[`robot:${r.name}`].token}` }, body: JSON.stringify({ chunks }) });
  const body = await res.json();
  if (res.status !== 200 || body.data.chunks.some((c) => c.result !== 'stored')) throw new Error(`the hub refused: ${JSON.stringify(body)}`);
  console.log(`${r.name}: ${kept.length} points of ${Math.round((end - from) / 60_000)} minutes sent${gaps.length === 0 ? '' : `, a gap "${gap}"`}`);
}

/** The board and the switches of the front live in serve.mjs. */
async function front(path, fields) {
  const res = await fetch(`http://127.0.0.1:${BOARD}${path}`, { method: 'POST', headers: { accept: 'text/plain', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) });
  const text = (await res.text()).trim();
  if (res.status !== 200) throw new Error(text);
  console.log(text);
}

const COMMANDS = {
  async order() {
    const [by, cook] = [await usman(), await hamza()];
    for (let i = 0; i < Math.min(40, Number(plain[0] ?? 1)); i++) {
      const o = await place(by, cook, { foods: Number(flag('foods', 1)), paid: flag('paid', false) === true, area: flag('area', 'Lake City'), name: flag('name') });
      const charge = o.area === 'Valencia' ? 100 : 0;
      console.log(`${o.token === undefined ? o.order_id : `D${o.token}`} ${o.who}, ${o.foods} × ${DISH.name}, ${o.area}: ${rupees(price(o.foods, 'cash', charge))} in cash, ${rupees(price(o.foods, 'jazzcash', charge))} by wallet or card${flag('paid', false) === true ? ', PAID in cash to Usman' : ''}`);
    }
  },
  evening,
  ledger: async () => showLedger(),
  move,
  wifi: () => { if (!['on', 'off'].includes(plain[0])) throw new Error('wifi off <rider>, or wifi on <rider>'); return front('/ask', { what: 'wifi', value: plain[0], name: riderNamed(plain[1]).name }); },
  lose: () => front('/ask', { what: 'lose', name: plain[0] ?? '' }),
  set: () => front('/set', { id: rest[0] ?? '', state: rest[1] ?? '', text: rest.slice(2).join(' ') }),
  say: () => front('/say', { text: rest.join(' ') }),
  findings: async () => console.log(asText()),
  // The lane file: first the lead's lines into the board, then the board into the kit's part. The lead's part is never written.
  async sync() {
    const file = rest[0] ?? '';
    if (!file.startsWith('/')) throw new Error('give the whole path of 12r-findings.md');
    const [top, more] = (await readFile(file, 'utf8')).split(MARK);
    if (more === undefined) throw new Error(`${file} has no line "${MARK}"`);
    const refused = [];
    const said = new Set(load().lead);
    for (const l of top.replace(/```.*?```/gs, '').split('\n').filter((x) => /^- (R-\d+|ALL)\s/.test(x)).map((x) => x.slice(2).trim()))
      if (!said.has(l)) await front('/lead', { line: l }).catch((e) => refused.push(e.message));
    const text = asText();
    const bad = secretIn(text);
    if (bad !== null) throw new Error(`"${bad}" looks like an address or a key; take it out of the finding first. Nothing was written`);
    await writeFile(file, `${top}${MARK}\n\n${[...refused.map((r) => `- **The kit did not take a line of the lead:** ${r}`), ...(refused.length === 0 ? [] : [''])].join('\n')}${text}`);
    console.log(`written: ${file}`);
    if (refused.length > 0) throw new Error(refused.join('; '));
  },
  count: async () => console.log(`  ${count()}`),
};
await Promise.resolve().then(() => COMMANDS[what]()).catch((e) => { console.error(`STOP: ${e.message}`); process.exit(1); });

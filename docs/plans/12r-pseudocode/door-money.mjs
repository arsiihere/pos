// 12r: RUNNABLE PSEUDOCODE of the door money (spec 12r §3.6 - §3.7a, §5, §6). Not hub code: the hub's version is TypeScript with Zod,
// audiences, audit rows, printing and 05's real bill; the RULES, the EVENTS and the FOLDS are these.
// node docs/plans/12r-pseudocode/door-money.mjs [histories] [first seed]      Node 22 (node:sqlite); tables = the SQL of the spec's §5
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import console from 'node:console';
import process from 'node:process';
const SPEC = new URL('../../specs/12r_Rider_App_Spec_v0.12.md', import.meta.url);

// ============================================================ tables: §5 of the spec, plus the few existing ones it touches
const specSql = readFileSync(SPEC, 'utf8').match(/```sql\n([\s\S]*?)```/)[1];
const wanted = ['delivery_trip_orders', 'delivery_settled_orders', 'delivery_extra_cash', 'rider_receivables', 'delivery_door_payments', 'door_payment_proofs', 'door_return_requests'];
const take = (n) => { const m = specSql.match(new RegExp(`CREATE TABLE ${n} \\([\\s\\S]*?\\n\\);`)); if (!m) throw new Error('spec has no table ' + n); return m[0]; };
const indexes = (specSql.match(/CREATE (UNIQUE )?INDEX [\s\S]*?;/g) ?? []).filter((x) => wanted.some((w) => x.includes(` ON ${w} `)));
const BASE = `
CREATE TABLE delivery_keys (root_order_id TEXT PRIMARY KEY, state TEXT, trip_id TEXT, rider TEXT, came_back_at INT, delivered_at INT, rider_said TEXT, bag TEXT, settlement_id TEXT);
CREATE TABLE rider_settlements (settlement_id TEXT PRIMARY KEY, rider TEXT, shift_id TEXT, should INT, given INT, short_minor INT, extra_minor INT, owed INT DEFAULT 0, short_used_minor INT DEFAULT 0);
CREATE TABLE rider_receivable_moves (move_id TEXT PRIMARY KEY, receivable_id TEXT, kind TEXT CHECK (kind IN ('repaid','written_off','covered','lifted','returned')), amount_minor INT);
CREATE TABLE bill_payments (payment_id TEXT PRIMARY KEY, order_id TEXT, mode TEXT, amount INT, ref TEXT, removed INT DEFAULT 0, shift_id TEXT, at INT);      -- 05's
CREATE TABLE payment_verifications (payment_id TEXT PRIMARY KEY, outcome TEXT, charge TEXT, cashier_from INT, cashier_until INT);                   -- 05's
CREATE TABLE shifts (shift_id TEXT PRIMARY KEY, expected INT DEFAULT 0, closed_at INT);
CREATE TABLE delivery_door_returns (alert_id TEXT PRIMARY KEY, door_payment_id TEXT);`;   // every approved return (hub migration 0059)                                                          // 05's
const SCHEMA = BASE + wanted.map(take).join('\n').replace(/,([^,\n]*\n)\s*UNIQUE \(bill_key, trip_id\)[^\n]*/, '$1') + indexes.join('\n') + 'ALTER TABLE door_return_requests ADD COLUMN open INT DEFAULT 1;';   // the hub joins the alert's state instead
const PROJECTIONS = ['delivery_keys', 'rider_settlements', 'rider_receivable_moves', 'bill_payments', 'payment_verifications', 'shifts', 'delivery_trip_orders', 'delivery_settled_orders', 'delivery_extra_cash', 'rider_receivables', 'delivery_door_payments', 'delivery_door_returns'];
const proto = new DatabaseSync(':memory:'); proto.exec(SCHEMA);
const err = (code) => Object.assign(new Error(code), { code });

// ============================================================ the hub
export class Hub {
  constructor() { this.db = new DatabaseSync(':memory:'); this.db.exec(SCHEMA); this.st = new Map(); this.log = []; this.n = 0; this.t = 0; }
  q(sql) { let s = this.st.get(sql); if (!s) this.st.set(sql, (s = this.db.prepare(sql))); return s; }
  get(sql, ...a) { return this.q(sql).get(...a); }  all(sql, ...a) { return this.q(sql).all(...a); }  run(sql, ...a) { return this.q(sql).run(...a); }
  id(p = 'X') { return p + ++this.n; }
  append(events) { for (const e of events) { const ev = { ...e, id: this.id('E'), at: ++this.t }; this.log.push(JSON.stringify(ev)); this.fold(ev); } }
  tx(fn) { this.db.exec('SAVEPOINT s'); const mark = this.log.length; try { const r = fn(); this.db.exec('RELEASE s'); return r; } catch (e) { this.db.exec('ROLLBACK TO s; RELEASE s'); this.log.length = mark; throw e; } }

  // ---------------------------------------------------------- FOLDS (events only)
  fold(e) {
    const { t: type, at } = e;
    const cash = (shift, x) => this.run('UPDATE shifts SET expected = expected + ? WHERE shift_id = ?', x, shift);
    const useExtra = (list, sign) => { for (const x of list ?? []) this.run('UPDATE delivery_extra_cash SET used_minor = used_minor + ? WHERE settlement_id = ? AND root_order_id = ?', sign * x.amount, x.settlement_id, x.order_id); };
    const move = (rid, kind, amount) => amount > 0 && this.run('INSERT INTO rider_receivable_moves VALUES (?,?,?,?)', e.id + kind + rid, rid, kind, amount);   // the event's id: the same in a rebuild
    const unmatch = (order_id, reason) => this.run("UPDATE delivery_door_payments SET state='unmatched', reason=?, owed_to='customer' WHERE root_order_id=? AND state='live'", reason, order_id);
    const lift = (r) => { this.run('UPDATE rider_receivables SET lifted_at = ? WHERE receivable_id = ?', at, r.receivable_id); useExtra(JSON.parse(r.extra_json), -1); move(r.receivable_id, 'lifted', r.amount_minor - r.repaid_minor - r.written_off_minor - r.covered_minor); };
    switch (type) {
      case 'DeliveryDetailsSet': return this.run("INSERT INTO delivery_keys (root_order_id, state) VALUES (?, 'waiting')", e.order_id);
      case 'ShiftOpened': return this.run('INSERT INTO shifts (shift_id) VALUES (?)', e.shift_id);
      case 'ShiftClosed': return this.run('UPDATE shifts SET closed_at = ? WHERE shift_id = ?', at, e.shift_id);
      case 'TripDispatched':
        for (const o of e.order_ids) { this.run('INSERT INTO delivery_trip_orders VALUES (?,?)', e.trip_id, o); this.run("UPDATE delivery_keys SET state='out', trip_id=?, rider=?, came_back_at=NULL, rider_said=NULL, bag=NULL WHERE root_order_id=? AND state IN ('waiting','came_back')", e.trip_id, e.rider, o); } return;
      case 'DeliveryDelivered': {
        const k = this.get('SELECT * FROM delivery_keys WHERE root_order_id=?', e.order_id);
        if (k.state !== 'out' && !(e.after_came_back && k.state === 'came_back')) return;
        this.run("UPDATE delivery_keys SET state=?, delivered_at=?, rider_said=COALESCE(?, rider_said), bag=NULL, came_back_at=NULL WHERE root_order_id=?", this.isPaid(e.order_id) ? 'settled' : 'delivered', e.delivered_at, e.rider_said ?? null, e.order_id);
        if (e.after_came_back) this.run("UPDATE delivery_door_payments SET state='live', reason=NULL, owed_to=NULL WHERE root_order_id=? AND trip_id=? AND state='unmatched' AND reason='came_back'", e.order_id, e.trip_id);
        return; }
      case 'DeliveryCameBack':
        if (this.run("UPDATE delivery_keys SET state='came_back', came_back_at=?, bag=? WHERE root_order_id=? AND state='out'", e.came_back_at, e.by === 'rider' ? 'waiting' : 'here', e.order_id).changes) unmatch(e.order_id, 'came_back'); return;
      case 'DeliveryBagChecked': return this.run('UPDATE delivery_keys SET bag=? WHERE root_order_id=?', e.here ? 'here' : 'missing', e.order_id);
      case 'OrderCancelled': this.run("UPDATE delivery_keys SET state='cancelled' WHERE root_order_id=?", e.order_id); return unmatch(e.order_id, 'cancelled');   // the hub: once after EVERY place that cancels, healFoodCounts included
      case 'PaymentAdded': this.run('INSERT INTO bill_payments (payment_id, order_id, mode, amount, ref, shift_id, at) VALUES (?,?,?,?,?,?,?)', e.payment_id, e.order_id, e.mode, e.amount, e.ref ?? null, e.shift_id, at); if (e.mode === 'cash') cash(e.shift_id, e.amount); return;
      case 'PaymentRemoved': {
        const p = this.get('SELECT * FROM bill_payments WHERE payment_id=?', e.payment_id); this.run('UPDATE bill_payments SET removed=1 WHERE payment_id=?', e.payment_id); if (p.mode === 'cash') cash(p.shift_id, -p.amount);
        this.run("UPDATE delivery_door_payments SET state='unmatched', reason='removed', owed_to=NULL, owed_minor=0, payment_id=NULL WHERE payment_id=?", e.payment_id);
        const r = this.get('SELECT * FROM rider_receivables WHERE payment_id=? AND lifted_at IS NULL', e.payment_id); if (r) lift(r); return; }                    // GAP P-6: else he is charged AND the bill is paid again
      case 'RiderSettled':
        this.run('INSERT INTO rider_settlements (settlement_id, rider, shift_id, should, given, short_minor, extra_minor) VALUES (?,?,?,?,?,?,?)', e.settlement_id, e.rider, e.shift_id, e.should, e.given, e.short, e.extra);
        cash(e.shift_id, e.drawer_delta);
        for (const o of e.order_ids) this.run("UPDATE delivery_keys SET state='settled', settlement_id=? WHERE root_order_id=?", e.settlement_id, o);
        for (const o of e.orders) this.run('INSERT INTO delivery_settled_orders (settlement_id, root_order_id, trip_id, booked, cash_minor, dues_json, payment_id) VALUES (?,?,?,?,?,?,?)', e.settlement_id, o.order_id, o.trip_id, o.booked, o.cash, JSON.stringify(o.dues), o.payment_id ?? null);
        for (const d of e.door_payments) {
          if (d.source === 'cashier') this.run("INSERT INTO delivery_door_payments (door_payment_id, bill_key, root_order_id, trip_id, rider_staff_id, mode_id, shown_minor, state, source, recorded_at) VALUES (?,?,?,?,?,?,?,'live','cashier',?)", d.id, d.order_id, d.order_id, d.trip_id, e.rider, d.mode, d.seen, at);
          if (d.outcome === 'settled') this.run("UPDATE delivery_door_payments SET state='settled', reason=NULL, mode_id=?, seen_minor=?, owed_minor=?, owed_to=?, payment_id=? WHERE door_payment_id=?", d.mode, d.seen, d.owed, d.owed ? 'customer' : null, d.payment_id, d.id);
          else this.run("UPDATE delivery_door_payments SET state='not_counted' WHERE door_payment_id=? AND state='live'", d.id); }      // DP-11: an unmatched one stays unmatched
        for (const x of e.extra_for) this.run('INSERT INTO delivery_extra_cash (settlement_id, root_order_id, rider_staff_id, amount_minor) VALUES (?,?,?,?)', e.settlement_id, x.order_id, e.rider, x.amount);
        return useExtra(e.extra_used, 1);
      case 'RiderShortBooked': this.run("INSERT INTO rider_receivables (receivable_id, kind, rider_staff_id, settlement_id, amount_minor, business_date) VALUES (?,'short',?,?,?,'d')", e.receivable_id, e.rider, e.settlement_id, e.amount); return this.run('UPDATE rider_settlements SET owed=1 WHERE settlement_id=?', e.settlement_id);
      case 'RiderShortRepaid': this.run('UPDATE rider_receivables SET repaid_minor = repaid_minor + ? WHERE receivable_id=?', e.amount, e.receivable_id); cash(e.shift_id, e.amount); return move(e.receivable_id, 'repaid', e.amount);
      case 'RiderShortWrittenOff': this.run('UPDATE rider_receivables SET written_off_minor = written_off_minor + ? WHERE receivable_id=?', e.amount, e.receivable_id); return move(e.receivable_id, 'written_off', e.amount);
      case 'DoorPaymentRecorded': return this.run('INSERT INTO delivery_door_payments (door_payment_id, bill_key, root_order_id, trip_id, rider_staff_id, mode_id, shown_minor, state, reason, owed_to, source, recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', e.door_payment_id, e.order_id, e.order_id, e.trip_id, e.rider, e.mode, e.shown, e.state, e.reason ?? null, e.owed_to ?? null, e.source, at);
      case 'PaymentVerified': {   // 05 v3; `delivery` folds it too, for owed_minor
        const s = this.get('SELECT s.closed_at FROM bill_payments p JOIN shifts s ON s.shift_id=p.shift_id WHERE p.payment_id=?', e.payment_id), v = this.get('SELECT * FROM payment_verifications WHERE payment_id=?', e.payment_id) ?? {};
        let from = v.cashier_from ?? null, until = v.cashier_until ?? null;
        if (e.outcome === 'not_received' && e.charge === 'cashier') { if (from === null) from = at; until = null; }
        else if (from !== null) { if (s.closed_at === null || from > s.closed_at) { from = until = null; } else if (until === null) until = at; }   // GAP P-7: charged after the close and taken off after it = never on the shift
        this.run('INSERT INTO payment_verifications VALUES (?,?,?,?,?) ON CONFLICT (payment_id) DO UPDATE SET outcome=excluded.outcome, charge=excluded.charge, cashier_from=excluded.cashier_from, cashier_until=excluded.cashier_until', e.payment_id, e.outcome, e.charge ?? null, from, until);
        if (e.door_owed !== undefined) this.run('UPDATE delivery_door_payments SET owed_minor=?, owed_to=?, seen_minor=COALESCE(?, seen_minor) WHERE payment_id=?', e.door_owed, e.door_owed ? 'customer' : null, e.found_seen ?? null, e.payment_id);
        if (e.found_seen !== undefined) { this.run('UPDATE bill_payments SET ref=? WHERE payment_id=?', e.found_ref, e.payment_id);                  // (hub: 05's payment_references, written by the command; a number is never in an event)
          if (e.found_door_payment_id) this.run("UPDATE delivery_door_payments SET state='closed', owed_to=NULL WHERE door_payment_id=?", e.found_door_payment_id); } return; }
      case 'DoorPaymentChargedToRider':
        this.run("INSERT INTO rider_receivables (receivable_id, kind, payment_id, rider_staff_id, settlement_id, amount_minor, covered_minor, extra_json, business_date) VALUES (?,'door_payment',?,?,?,?,?,?,'d')", e.receivable_id, e.payment_id, e.rider, e.settlement_id, e.amount, e.extra_used.reduce((a, x) => a + x.amount, 0), JSON.stringify(e.extra_used)); return useExtra(e.extra_used, 1);
      case 'DoorPaymentChargeLifted': return lift(this.get('SELECT * FROM rider_receivables WHERE receivable_id=?', e.receivable_id));
      case 'DoorPaymentReturned':
        cash(e.shift_id, -e.cash); this.run('INSERT INTO delivery_door_returns VALUES (?,?)', e.alert_id, e.door_payment_id ?? null);
        if (e.receivable_id) { this.run('UPDATE rider_receivables SET returned_minor = returned_minor + ? WHERE receivable_id=?', e.cash, e.receivable_id); return move(e.receivable_id, 'returned', e.cash); }
        if (e.extra_settlement_id) return useExtra([{ settlement_id: e.extra_settlement_id, order_id: e.order_id, amount: e.cash }], 1);
        this.run(`UPDATE delivery_door_payments SET state=?, mode_id=?, seen_minor=?, owed_minor=?, owed_to=?, returned_alert_id=?, ${e.to === 'rider' ? 'to_rider_minor=to_rider_minor' : 'to_customer_minor=to_customer_minor'}+?, returned_at=? WHERE door_payment_id=?`, e.state_after, e.mode, e.seen, e.owed_after, e.owed_after ? 'customer' : null, e.alert_id, e.cash, at, e.door_payment_id);
        if (e.to === 'rider') this.run('UPDATE delivery_settled_orders SET cash_back_at=? WHERE settlement_id=? AND root_order_id=?', at, e.settlement_id, e.order_id);
        if (e.short_used) this.run('UPDATE rider_settlements SET short_used_minor=short_used_minor+? WHERE settlement_id=?', e.short_used, e.settlement_id);
        if (e.covered) { this.run('UPDATE rider_receivables SET covered_minor=covered_minor+? WHERE receivable_id=?', e.covered, e.covered_receivable_id); move(e.covered_receivable_id, 'covered', e.covered); } return;
      case 'DoorPaymentResolved': return this.run("UPDATE delivery_door_payments SET state='closed', owed_minor=0, owed_to=NULL WHERE door_payment_id=?", e.door_payment_id);
    }
    throw new Error('no fold: ' + type);
  }

  // ---------------------------------------------------------- READS
  isPaid(o) { return !!this.get('SELECT 1 FROM bill_payments WHERE order_id=? AND removed=0', o); }
  key(o) { const k = this.get('SELECT * FROM delivery_keys WHERE root_order_id=?', o); if (!k) throw err('ORDER_NOT_DELIVERY'); return k; }
  /** DP-10. Where does this number already count? `except` = this row and its own 05 payment. */
  numberCountsAt(mode, ref, except = {}) {
    const p = this.get("SELECT p.order_id FROM bill_payments p LEFT JOIN payment_verifications v ON v.payment_id=p.payment_id WHERE p.mode=? AND p.ref=? AND p.removed=0 AND COALESCE(v.outcome,'') <> 'not_received' AND p.payment_id IS NOT ?", mode, ref, except.payment_id ?? null);
    if (p) return p.order_id;                                                   // also every TICKED door payment: it has a 05 payment
    const r = this.get("SELECT r.order_id FROM door_return_requests r WHERE r.mode_id=? AND r.reference_key=? AND r.door_payment_id IS NOT ? AND (r.open=1 OR EXISTS (SELECT 1 FROM delivery_door_returns d WHERE d.alert_id=r.alert_id))", mode, ref, except.door_payment_id ?? null);
    return r ? r.order_id : null;                                               // asked and still open, or approved. (hub: r.open = the alert's state)
  }
  freeExtra(order_id, rider) { return this.all('SELECT settlement_id, root_order_id AS order_id, amount_minor-used_minor AS amount FROM delivery_extra_cash WHERE root_order_id=? AND rider_staff_id=? AND used_minor<amount_minor ORDER BY settlement_id', order_id, rider); }

  // ---------------------------------------------------------- #3, #4, #18
  markDelivered({ order_id, trip_id, rider_said, after_came_back, by, rider }) { return this.tx(() => {
    const k = this.key(order_id);
    if (k.trip_id !== trip_id) throw err('DELIVERY_STATE_CHANGED');
    if (by === 'rider' && k.rider !== rider) throw err('PERMISSION_DENIED');
    if (after_came_back) { if (by !== 'desk') throw err('VALIDATION_FAILED'); if (k.state === 'came_back') return this.append([{ t: 'DeliveryDelivered', order_id, trip_id, by, after_came_back, delivered_at: k.came_back_at }]); }   // no open request on the key either
    if (k.delivered_at !== null && k.state !== 'cancelled') return { changed: false };
    if (k.state === 'came_back' || k.state === 'cancelled') throw err('DELIVERY_STATE_CHANGED');
    if (k.state !== 'out') throw err('DELIVERY_NOT_OUT');
    this.append([{ t: 'DeliveryDelivered', order_id, trip_id, by, rider_said, delivered_at: this.t }]); }); }
  markCameBack({ order_id, trip_id, by, rider }) { return this.tx(() => {
    const k = this.key(order_id);
    if (k.trip_id !== trip_id) throw err('DELIVERY_STATE_CHANGED');
    if (by === 'rider' && k.rider !== rider) throw err('PERMISSION_DENIED');
    if (k.state === 'came_back') return { changed: false };
    if (k.state !== 'out') throw err('DELIVERY_STATE_CHANGED');
    this.append([{ t: 'DeliveryCameBack', order_id, trip_id, by, came_back_at: this.t }]); }); }
  confirmBag({ order_id, trip_id, here, manager }) { return this.tx(() => {
    const k = this.key(order_id);
    if (!here && !manager) throw err('PERMISSION_DENIED');
    if (k.state !== 'came_back' || k.trip_id !== trip_id) throw err('DELIVERY_STATE_CHANGED');
    if (k.bag === (here ? 'here' : 'missing')) return { changed: false };
    if (k.bag === 'here') throw err('DELIVERY_STATE_CHANGED');                  // missing -> here is allowed, never back
    this.append([{ t: 'DeliveryBagChecked', order_id, trip_id, here }]); }); }

  // ---------------------------------------------------------- #16 RecordDoorPayment
  recordDoorPayment({ door_payment_id, order_id, trip_id, rider, mode, shown, ref }) { return this.tx(() => {
    const k = this.key(order_id);
    const trip = this.get('SELECT 1 FROM delivery_trip_orders WHERE trip_id=? AND root_order_id=?', trip_id, order_id);
    if (!trip) throw err('PERMISSION_DENIED');                                  // hub: and the trip's rider = the caller
    if (mode === 'cash') throw err('PAYMENT_MODE_INVALID');
    const same = this.get("SELECT * FROM delivery_door_payments WHERE root_order_id=? AND trip_id=? ORDER BY source='rider' DESC, rowid LIMIT 1", order_id, trip_id);   // his own row first: a second payment has one of its own (v0.12, QA R-29)
    if (same) {                                                                 // DP-6, DP-9
      if (same.source === 'cashier' || (same.mode_id === mode && same.shown_minor === shown)) { if (ref) this.run('INSERT INTO door_payment_proofs (door_payment_id, reference, reference_key) VALUES (?,?,?) ON CONFLICT (door_payment_id) DO UPDATE SET reference=COALESCE(reference, excluded.reference), reference_key=COALESCE(reference_key, excluded.reference_key)', same.door_payment_id, ref, ref); return { changed: false, door_payment_id: same.door_payment_id }; }
      throw err('DELIVERY_STATE_CHANGED'); }
    let state = 'live', reason, owed_to;                                        // §3.7a, "when the tap arrives"
    const settled = this.get('SELECT * FROM delivery_settled_orders WHERE root_order_id=? ORDER BY rowid DESC LIMIT 1', order_id);
    if (k.state === 'cancelled') [state, reason, owed_to] = ['unmatched', 'cancelled', 'customer'];
    else if (k.state === 'came_back') [state, reason, owed_to] = ['unmatched', 'came_back', 'customer'];
    else if (k.state === 'settled') [state, reason, owed_to] = settled?.booked === 'cash' ? ['unmatched', 'settled', null] : ['unmatched', 'paid', 'customer'];
    else if (k.trip_id !== trip_id) [state, reason, owed_to] = ['unmatched', 'other_trip', null];
    if (ref) this.run('INSERT INTO door_payment_proofs (door_payment_id, reference, reference_key) VALUES (?,?,?)', door_payment_id, ref, ref);
    this.append([{ t: 'DoorPaymentRecorded', door_payment_id, order_id, trip_id, rider, mode, shown, state, reason, owed_to, source: 'rider' }]);
    return { changed: true, door_payment_id, state }; }); }

  // ---------------------------------------------------------- #8 SettleRider
  settle({ rider, shift_id, order_ids, given, ticks = [], seen_ids = [], extra_for = [], short, dues }) { return this.tx(() => {
    if (given < 0) throw err('VALIDATION_FAILED');                               // a count of cash is never below 0
    const keys = order_ids.map((o) => this.key(o));
    for (const k of keys) if (!['out', 'delivered'].includes(k.state) || k.rider !== rider) throw err('DELIVERY_NOT_SETTLEABLE');
    if (this.get("SELECT 1 FROM delivery_keys WHERE rider=? AND state='came_back' AND bag='waiting'", rider)) throw err('bag_not_checked');   // RC-8
    const tickOf = new Map(ticks.map((t) => [t.order_id, t]));
    const openRows = keys.flatMap((k) => this.all("SELECT * FROM delivery_door_payments WHERE root_order_id=? AND state IN ('live','unmatched')", k.root_order_id));
    for (const r of openRows) if (!seen_ids.includes(r.door_payment_id)) throw err('door_payment_changed');                                 // M-3
    const usedNow = new Set();
    for (const t of ticks) {
      const k = keys.find((x) => x.root_order_id === t.order_id); if (!k) throw err('door_payment_invalid');
      const row = openRows.find((r) => r.door_payment_id === t.door_payment_id);
      const sameTrip = this.get('SELECT 1 FROM delivery_door_payments WHERE root_order_id=? AND trip_id=?', t.order_id, k.trip_id);
      if (row === undefined && (openRows.some((r) => r.root_order_id === t.order_id) || sameTrip)) throw err('door_payment_changed');       // DP-9
      if (row && row.root_order_id !== t.order_id) throw err('door_payment_changed');
      if (row && row.trip_id !== k.trip_id && (k.rider_said === 'cash' || t.rider_took_cash !== false)) throw err('rider_said_cash');   // GAP P-11: she must ask him                                       // DP-5
      if (t.seen < dues[t.order_id][t.mode]) throw err('door_payment_low');
      if (usedNow.has(t.ref) || this.numberCountsAt(t.mode, t.ref, { door_payment_id: row?.door_payment_id })) throw err('duplicate_reference'); // GAP P-8: two ticks of ONE settle too
      usedNow.add(t.ref); }
    // money
    const extra_used = [], orders = [], unpaid = keys.filter((k) => !this.isPaid(k.root_order_id)); let cashDue = 0;
    for (const k of keys) { const o = k.root_order_id, d = dues[o];
      if (this.isPaid(o)) { orders.push({ order_id: o, trip_id: k.trip_id, booked: 'none', cash: 0, dues: d }); continue; }
      if (tickOf.has(o)) { orders.push({ order_id: o, trip_id: k.trip_id, booked: 'door', cash: 0, dues: d }); continue; }
      cashDue += d.cash; orders.push({ order_id: o, trip_id: k.trip_id, booked: 'cash', cash: d.cash, dues: d });
      let need = d.cash; for (const x of this.freeExtra(o, rider)) { const u = Math.min(need, x.amount); if (u) { extra_used.push({ ...x, amount: u }); need -= u; } } }
    const used = extra_used.reduce((a, x) => a + x.amount, 0), should = cashDue - used;                                                      // + the floats
    const shortBy = Math.max(0, should - given), extra = Math.max(0, given - should);
    if (shortBy && !short) throw err('SHORT_NEEDS_MANAGER');
    if (extra_for.reduce((a, x) => a + x.amount, 0) > extra) throw err('VALIDATION_FAILED');
    for (const x of extra_for) { const k = this.key(x.order_id); if (k.rider !== rider || !(k.state === 'came_back' || tickOf.has(x.order_id))) throw err('VALIDATION_FAILED'); }
    const settlement_id = this.id('S'), door_payments = [];
    // staged appends: delivered, then per unpaid key its payment, then RiderSettled
    this.append(keys.filter((k) => k.state === 'out').map((k) => ({ t: 'DeliveryDelivered', order_id: k.root_order_id, trip_id: k.trip_id, delivered_at: this.t })));
    for (const k of unpaid) { const o = k.root_order_id, t = tickOf.get(o), mode = t ? t.mode : 'cash', payment_id = this.id('P');
      orders.find((x) => x.order_id === o).payment_id = payment_id;
      this.append([{ t: 'PaymentAdded', payment_id, order_id: o, mode, amount: dues[o][mode], ref: t?.ref, shift_id, collected_by: rider }]);
      if (t) { const row = openRows.find((r) => r.door_payment_id === t.door_payment_id);
        door_payments.push({ id: t.door_payment_id, order_id: o, trip_id: row?.trip_id ?? k.trip_id, payment_id, source: row ? 'rider' : 'cashier', mode, outcome: 'settled', seen: t.seen, owed: t.seen - dues[o][mode] }); } }
    for (const r of openRows) if (!ticks.some((t) => t.door_payment_id === r.door_payment_id)) door_payments.push({ id: r.door_payment_id, order_id: r.root_order_id, trip_id: r.trip_id, source: 'rider', outcome: 'not_counted' });
    this.append([{ t: 'RiderSettled', settlement_id, rider, shift_id, order_ids, orders, door_payments, extra_for, extra_used, should, given, short: shortBy, extra, drawer_delta: extra - shortBy - used }]);
    if (shortBy && short === 'owed') this.append([{ t: 'RiderShortBooked', receivable_id: this.id('R'), settlement_id, rider, amount: shortBy }]);
    return { settlement_id, short: shortBy, extra }; }); }

  // ---------------------------------------------------------- #17 ask, and its approval
  /** Steps 1-3: who gets how much. The ask, the manager's card and the approval all call THIS. */
  plan(a) {
    if (a.receivable_id) { const r = this.get('SELECT * FROM rider_receivables WHERE receivable_id=? AND lifted_at IS NOT NULL', a.receivable_id); const c = r ? r.repaid_minor - r.returned_minor : 0; return c > 0 ? { to: 'rider', cash_minor: c, rider: r.rider_staff_id } : null; }
    if (a.extra_settlement_id) { const x = this.get('SELECT * FROM delivery_extra_cash WHERE settlement_id=? AND root_order_id=?', a.extra_settlement_id, a.order_id); if (!x || x.used_minor >= x.amount_minor) return null;
      // the order must be paid WITHOUT this cash: cancelled, paid in cash, or by a payment the manager has seen. GAP P-10: it can be the customer's, who paid twice
      const covered = this.key(a.order_id).state === 'cancelled' || this.get("SELECT 1 FROM bill_payments p LEFT JOIN payment_verifications v ON v.payment_id=p.payment_id WHERE p.order_id=? AND p.removed=0 AND (p.mode='cash' OR v.outcome='received')", a.order_id);
      if (!covered) throw err('DELIVERY_STATE_CHANGED');
      return a.cash_whose ? { to: a.cash_whose, cash_minor: x.amount_minor - x.used_minor, rider: x.rider_staff_id } : { ask_whose: true, to: null, cash_minor: x.amount_minor - x.used_minor }; }
    let row = this.get('SELECT * FROM delivery_door_payments WHERE door_payment_id=?', a.door_payment_id);
    if (!row) { if (!a.order_id) throw err('DOOR_PAYMENT_NOT_FOUND');                                                                      // row 10: nobody recorded it
      const other = this.get("SELECT door_payment_id FROM delivery_door_payments WHERE root_order_id=? AND trip_id=? AND state NOT IN ('settled','closed')", a.order_id, a.trip_id); if (other) throw err('DELIVERY_ID_ALREADY_EXISTS');
      if (!this.get('SELECT 1 FROM delivery_trip_orders WHERE trip_id=? AND root_order_id=?', a.trip_id, a.order_id)) throw err('DOOR_PAYMENT_NOT_FOUND');
      row = { door_payment_id: a.door_payment_id, root_order_id: a.order_id, trip_id: a.trip_id, state: 'unmatched', to_customer_minor: 0, payment_id: null, isNew: true }; }
    const o = row.root_order_id, k = this.key(o), mode = a.mode ?? row.mode_id;
    if (k.state === 'out' || k.state === 'delivered' || k.state === 'waiting') throw err('DELIVERY_STATE_CHANGED');
    if (row.state === 'closed') return null;
    const known = row.payment_id !== null || row.state === 'settled', seen = known ? row.seen_minor : a.seen;             // GAP P-19: row 6b's second return needs no number again
    if (!known && this.numberCountsAt(mode, a.ref, { door_payment_id: row.door_payment_id })) throw err('duplicate_reference');
    if (known && !row.owed_minor) return null;
    const so = this.get('SELECT * FROM delivery_settled_orders WHERE root_order_id=? ORDER BY rowid DESC LIMIT 1', o);
    const live = this.all('SELECT p.*, v.outcome, v.charge FROM bill_payments p LEFT JOIN payment_verifications v ON v.payment_id=p.payment_id WHERE p.order_id=? AND p.removed=0', o), liveCash = live.find((p) => p.mode === 'cash');
    // GAP P-12: a false payment covers nothing: correct the ticked one first (verify `found`). GAP P-20: unless it is charged to the rider and this row is of another trip:
    // his debt is then the cash he took at the door. Row 8 asks; "Omar's" = he took it, and Omar paid twice; "the rider's own" = he took none: `found` is the way
    const allFalse = !known && k.state === 'settled' && live.length > 0 && live.every((p) => p.outcome === 'not_received');
    if (allFalse && !(row.trip_id !== k.trip_id && live.every((p) => p.charge === 'rider') && a.cash_whose !== 'rider')) throw err('DELIVERY_STATE_CHANGED');
    if (allFalse) return { ...(a.cash_whose === 'customer' ? { to: 'customer', cash_minor: seen } : { ask_whose: true, to: null, cash_minor: 0 }), short_used_minor: 0, covered_minor: 0, state_after: 'closed', customer_owed_after_minor: 0, row, seen, mode, order_id: o };
    const cover = live.length === 0 ? 'none' : !liveCash ? 'other' : so?.booked === 'cash' && liveCash.payment_id === so.payment_id ? 'rider_cash' : 'desk_cash';
    const s = so && this.get('SELECT * FROM rider_settlements WHERE settlement_id=?', so.settlement_id), rec = so && this.get("SELECT * FROM rider_receivables WHERE settlement_id=? AND kind='short'", so.settlement_id);
    const dues = so ? JSON.parse(so.dues_json) : {};
    const m = doorMoney({ seen_minor: seen, already_to_customer_minor: row.to_customer_minor, key: k.state,
      ticked: known ? { due_minor: seen - row.owed_minor - row.to_customer_minor } : null,   // what it counts for: seen, less what is still owed, less what was given back
      cover, cash_minor: liveCash?.amount ?? 0, due_minor: dues[mode] ?? 0, same_settle_trip: so?.trip_id === row.trip_id, cash_back_done: so?.cash_back_at != null,
      short: { minor: s?.short_minor ?? 0, repaid_minor: rec?.repaid_minor ?? 0, used_minor: s?.short_used_minor ?? 0, open_minor: rec ? rec.amount_minor - rec.repaid_minor - rec.written_off_minor - rec.covered_minor : 0 }, cash_whose: a.cash_whose ?? null });
    if (m.to === null && !m.ask_whose) return null;
    return { ...m, row, seen, mode, order_id: o, settlement_id: so?.settlement_id, rec_id: rec?.receivable_id, rider: s?.rider }; }
  askReturn(a) { return this.tx(() => {
    const p = this.plan(a); if (p === null) return { changed: false };
    const alert_id = this.id('A');
    this.run('INSERT INTO door_return_requests (alert_id, door_payment_id, order_id, mode_id, reference, reference_key, seen_minor, asked_at) VALUES (?,?,?,?,?,?,?,?)', alert_id, a.door_payment_id ?? null, p.order_id ?? a.order_id ?? null, p.mode ?? null, a.ref ?? null, a.ref ?? null, a.seen ?? null, this.t);
    return { pending: { alert_id, a, shown: { to: p.to, cash: p.cash_minor, ask: p.ask_whose } } }; }); }
  closeRequest(alert_id) { this.run('UPDATE door_return_requests SET open=0 WHERE alert_id=?', alert_id); }       // rejected / withdrawn / obsolete. (hub: nothing to write, the alert is closed)
  /** The kind's `apply`: READ-ONLY, returns events that all carry alert_id. */
  approve({ alert_id, a, shown }, shift_id, cash_whose) { return this.tx(() => {
    const p = this.plan({ ...a, cash_whose });
    if (p === null) throw err('DELIVERY_STATE_CHANGED');
    if (p.ask_whose) throw err('VALIDATION_FAILED');
    if (!shown.ask && (shown.to !== p.to || shown.cash !== p.cash_minor)) throw err('DELIVERY_STATE_CHANGED');
    const ev = [], base = { t: 'DoorPaymentReturned', alert_id, shift_id, to: p.to, cash: p.cash_minor };
    if (a.receivable_id) ev.push({ ...base, receivable_id: a.receivable_id });
    else if (a.extra_settlement_id) ev.push({ ...base, extra_settlement_id: a.extra_settlement_id, order_id: a.order_id });
    else { if (p.row.isNew) ev.push({ t: 'DoorPaymentRecorded', alert_id, door_payment_id: p.row.door_payment_id, order_id: p.order_id, trip_id: p.row.trip_id, rider: 'trip', mode: p.mode, shown: p.seen, state: 'unmatched', reason: 'settled', source: 'cashier' });
      ev.push({ ...base, door_payment_id: p.row.door_payment_id, order_id: p.order_id, mode: p.mode, seen: p.seen, settlement_id: p.settlement_id, short_used: p.short_used_minor, covered: p.covered_minor, covered_receivable_id: p.rec_id, state_after: p.row.payment_id ? 'settled' : p.state_after, owed_after: p.customer_owed_after_minor }); }
    this.append(ev); this.closeRequest(alert_id); return p; }); }
  resolve({ door_payment_id }) { return this.tx(() => this.append([{ t: 'DoorPaymentResolved', door_payment_id }])); }

  // ---------------------------------------------------------- 05 VerifyPayment on a door payment (DP-12, DP-12b)
  verify({ payment_id, outcome, charge, found }) { return this.tx(() => {      // found = { ref, seen, door_payment_id?, rider_took_cash? }: the money came under ANOTHER number (typed wrong, or another payment of this order)
    const p = this.get('SELECT * FROM bill_payments WHERE payment_id=?', payment_id), v = this.get('SELECT * FROM payment_verifications WHERE payment_id=?', payment_id), d = this.get('SELECT * FROM delivery_door_payments WHERE payment_id=?', payment_id);
    if (!p) throw err('PAYMENT_NOT_FOUND'); if (p.removed) throw err('PAYMENT_NOT_VERIFIABLE');
    if (outcome === 'not_received' && !charge) throw err('VALIDATION_FAILED');
    if (!found && v?.outcome === outcome && (v.charge ?? null) === (charge ?? null)) return { changed: false };
    if (found) { if (outcome !== 'received') throw err('VALIDATION_FAILED'); if (found.seen < p.amount) throw err('door_payment_low'); const fr = found.door_payment_id && this.get('SELECT * FROM delivery_door_payments WHERE door_payment_id=?', found.door_payment_id); if (found.door_payment_id && (fr?.root_order_id !== p.order_id || !['unmatched', 'not_counted'].includes(fr.state))) throw err('DELIVERY_STATE_CHANGED');
      // GAP P-20: the money found is of ANOTHER trip than the settled one (its row, or a number nobody recorded on an order that went out twice): the settled trip's rider may have taken cash. Asked as at the settle (P-11)
      const k = this.key(p.order_id), other = fr ? fr.trip_id !== k.trip_id : this.get('SELECT COUNT(*) AS n FROM delivery_trip_orders WHERE root_order_id=?', p.order_id).n > 1;
      if (other && (k.rider_said === 'cash' || found.rider_took_cash !== false)) throw err('rider_said_cash'); }
    if ((found || (outcome === 'received' && v?.outcome === 'not_received')) && this.numberCountsAt(p.mode, found?.ref ?? p.ref, { payment_id, door_payment_id: d.door_payment_id })) throw err('number_used');
    const ev = [], due = p.amount, open = this.get('SELECT * FROM rider_receivables WHERE payment_id=? AND lifted_at IS NULL', payment_id);
    ev.push({ t: 'PaymentVerified', payment_id, outcome, charge, door_owed: outcome === 'not_received' ? 0 : Math.max(0, (found?.seen ?? d.seen_minor) - due - d.to_customer_minor), ...(found ? { found_seen: found.seen, found_ref: found.ref, found_door_payment_id: found.door_payment_id } : {}) });
    if (open && charge !== 'rider') ev.push({ t: 'DoorPaymentChargeLifted', receivable_id: open.receivable_id });
    if (!open && charge === 'rider') { const so = this.get('SELECT * FROM delivery_settled_orders WHERE root_order_id=? ORDER BY rowid DESC LIMIT 1', p.order_id), rider = this.get('SELECT rider FROM rider_settlements WHERE settlement_id=?', so.settlement_id).rider;
      const amount = JSON.parse(so.dues_json).cash + d.to_customer_minor; let need = amount; const extra_used = [];
      for (const x of this.freeExtra(p.order_id, rider)) { const u = Math.min(need, x.amount); if (u) { extra_used.push({ ...x, amount: u }); need -= u; } }
      ev.push({ t: 'DoorPaymentChargedToRider', receivable_id: this.id('R'), payment_id, rider, settlement_id: so.settlement_id, amount, extra_used }); }
    this.append(ev); return { changed: true }; }); }

  /** 05 §6.10 (H1-9, owner R4): a payment of a shift closed since is never taken off its bill */
  mayTakeOff(payment_id) { const x = this.get('SELECT p.at, s.closed_at FROM bill_payments p JOIN shifts s ON s.shift_id=p.shift_id WHERE p.payment_id=?', payment_id); if (x.closed_at !== null && x.at <= x.closed_at) throw err('SHIFT_NOT_OPEN');
    // §3.7a: cash that already went back to its rider stays on the bill, or it leaves the drawer twice
    if (this.get("SELECT 1 FROM bill_payments p JOIN delivery_settled_orders so ON so.root_order_id=p.order_id WHERE p.payment_id=? AND p.mode='cash' AND so.cash_back_at IS NOT NULL", payment_id)) throw err('DELIVERY_STATE_CHANGED'); }

  rebuild() { const h = new Hub(); for (const l of this.log) h.fold(JSON.parse(l)); return h; }
  dump() { return JSON.stringify(PROJECTIONS.map((t) => [t, this.db.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()])); }
}

/** §6.4 step 3, the one pure money function (→ packages/domain/src/delivery/door-money.ts). */
export function doorMoney(i) {
  const seen = Math.max(0, i.seen_minor - i.already_to_customer_minor);   // what is left of it: money he already has back is never paid again (spec v0.10)
  const none = { ask_whose: false, to: null, cash_minor: 0, short_used_minor: 0, covered_minor: 0, state_after: 'closed', customer_owed_after_minor: 0 };
  const customer = (c) => ({ ...none, to: c > 0 ? 'customer' : null, cash_minor: c });
  if (i.ticked) { const over = Math.max(0, seen - i.ticked.due_minor); return over ? { ...customer(over), state_after: 'settled' } : none; }   // rows 1, 2, 6b
  if (i.key !== 'settled') return customer(seen);                                                                                                               // row 4
  if (i.cover === 'none') return none;                                                                                                                                  // row 9, bill still open: book it there
  if (i.cover === 'other' || i.cash_back_done) return customer(seen);                                                                                          // row 7
  if (i.cover === 'desk_cash' || !i.same_settle_trip) { if (i.cash_whose === null) return { ...none, ask_whose: true }; if (i.cash_whose === 'customer') return customer(seen); }   // rows 8, 9
  const missing = Math.max(0, i.due_minor - seen), over = Math.max(0, seen - i.due_minor), base = Math.max(0, i.cash_minor - missing);                   // row 6
  const unpaid = i.cover === 'rider_cash' ? Math.max(0, i.short.minor - i.short.repaid_minor - i.short.used_minor) : 0, u = Math.min(base, unpaid);
  return { ask_whose: false, to: 'rider', cash_minor: base - u, short_used_minor: u, covered_minor: Math.min(u, i.short.open_minor), state_after: over ? 'settled' : 'closed', customer_owed_after_minor: over };
}

// ============================================================ RANDOM EVENINGS
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** One evening. TRUTH (who paid, ate, holds cash) is kept beside the hub. Returns what is wrong at the end. */
export function evening(seed, trace) {
  const r = rng(seed), hard = seed % 2 === 0 ? 2.5 : 1, p = (x) => r() < x, rare = (x) => r() < x * hard, pick = (a) => a[Math.floor(r() * a.length)], h = new Hub(), say = (...x) => trace && console.log(...x);
  const bad = [], seenCodes = {}, ok = (code) => { seenCodes[code] = (seenCodes[code] ?? 0) + 1; };
  const attempt = (what, f, allowed) => { try { const x = f(); say('  ', what, x === undefined ? '' : JSON.stringify(x).slice(0, 170)); return x ?? true; } catch (e) { if (!e.code || (allowed && !allowed.includes(e.code))) throw Object.assign(e, { message: what + ': ' + e.message }); ok(e.code); say('  ', what, 'REFUSED', e.code); return null; } };
  h.append([{ t: 'ShiftOpened', shift_id: 'Sana' }, { t: 'ShiftOpened', shift_id: 'Ali' }]);
  const truth = { drawer: { Sana: 0, Ali: 0 }, pocket: { Owais: 0, Bilal: 0 }, wallet: new Map() };      // wallet: number -> { amt, order, mode, visible }
  const orders = Array.from({ length: 1 + Math.floor(r() * 3) }, (_, i) => { const net = 100 * (5 + Math.floor(r() * 15)); const id = 'D' + (i + 1); h.append([{ t: 'DeliveryDetailsSet', order_id: id }]);
    return { id, due: { cash: Math.round(net * 1.16), jc: Math.round(net * 1.05), card: Math.round(net * 1.05) }, ate: false, paid: 0, cashTo: [], real: [], back: 0, trips: [] }; });
  const O = (id) => orders.find((o) => o.id === id), dues = Object.fromEntries(orders.map((o) => [o.id, o.due]));
  const queue = []; let trip = 0, num = 0;
  const flushTap = (t) => { const f = { d: 'markDelivered', b: 'markCameBack', p: 'recordDoorPayment' }[t.k]; attempt('tap ' + t.k + ' ' + t.a.order_id, () => h[f](t.a)); };

  // ---- a visit at the door: the truth, and what he taps
  const visit = (o, rider) => { const trip_id = h.key(o.id).trip_id, first = o.paid === 0; let kind, real = null;
    if (o.ate) kind = 'none'; else if (p(0.85)) { o.ate = true; kind = first ? pick(['cash', 'cash', 'jc', 'jc', 'card']) : rare(0.12) ? 'cash' : 'none'; } else kind = first && rare(0.12) ? 'jc' : 'none';
    if (kind === 'cash') { o.paid += o.due.cash; o.cashTo.push({ rider, trip_id }); truth.pocket[rider] += o.due.cash; }
    else if (kind !== 'none') { const amt = o.due[kind] + (p(0.1) ? pick([100, 200]) : p(0.08) ? -pick([10, 300]) : 0), n = 'N' + ++num; real = { n, amt, mode: kind, trip_id, order: o.id, back: 0 }; truth.wallet.set(n, real); o.real.push(real); o.paid += amt; }
    const taps = [], phone = p(0.85), wrongBack = rare(0.08), base = { order_id: o.id, trip_id, rider, by: 'rider' };
    if (phone) {
      if (!o.ate || wrongBack) taps.push({ k: 'b', a: base });
      else { let mode = kind; if (rare(0.06)) mode = pick(['cash', 'jc']); const again = !first;
        if (mode === 'none') taps.push({ k: 'd', a: { ...base, rider_said: again ? (rare(0.2) ? 'cash' : 'already_paid') : undefined } });
        else if (mode === 'cash') taps.push({ k: 'd', a: { ...base, rider_said: 'cash' } });
        else { taps.push({ k: 'p', a: { ...base, door_payment_id: h.id('DP'), mode, shown: o.due[mode], ref: p(0.6) ? (real?.mode === mode ? real.n : 'F' + ++num) : undefined } }); taps.push({ k: 'd', a: base }); } }
      if (kind !== 'none' && kind !== 'cash' && !o.ate) taps.unshift({ k: 'p', a: { ...base, door_payment_id: h.id('DP'), mode: kind, shown: o.due[kind], ref: real.n } }); }
    o.visited = trip_id; for (const t of taps) if (p(0.75)) flushTap(t); else queue.push(t); };

  // ---- the counter
  const bagAnswers = (rider) => { for (const o of orders) { const k = h.key(o.id); if (k.rider === rider && k.state === 'came_back') { if (k.bag === 'waiting') attempt('bag ' + o.id, () => h.confirmBag({ order_id: o.id, trip_id: k.trip_id, here: !o.ate, manager: true }));
      if (o.ate && !rare(0.2)) attempt('correct ' + o.id, () => h.markDelivered({ order_id: o.id, trip_id: k.trip_id, after_came_back: true, by: 'desk' })); } } };
  const settle = (rider, careful) => {
    const shift = pick(['Sana', 'Ali']);
    for (const o of orders) { const k = h.key(o.id); if (k.rider === rider && k.state === 'out' && o.visited === k.trip_id) attempt('desk marks ' + o.id, () => (o.ate ? h.markDelivered({ order_id: o.id, trip_id: k.trip_id, by: 'desk' }) : h.markCameBack({ order_id: o.id, trip_id: k.trip_id, by: 'desk' }))); }
    if (careful || p(0.8)) bagAnswers(rider);
    const mine = orders.filter((o) => { const k = h.key(o.id); return k.rider === rider && k.state === 'delivered'; }); if (!mine.length) return;
    const ticks = [], seen_ids = [], ids = []; let should = 0;
    for (const o of mine) { const k = h.key(o.id), rows = h.all("SELECT * FROM delivery_door_payments WHERE root_order_id=? AND state IN ('live','unmatched')", o.id); let tick = null, wait = false;
      if (!h.isPaid(o.id)) {
        for (const row of rows) { const real = o.real.find((x) => x.trip_id === row.trip_id);
          if (tick) continue;
          if (real && (careful || p(0.8))) { if (real.amt >= o.due[real.mode] && !(row.trip_id !== k.trip_id && (k.rider_said === 'cash' || o.cashTo.some((c) => c.trip_id === k.trip_id)))) tick = { order_id: o.id, door_payment_id: row.door_payment_id, mode: real.mode, ref: real.n, seen: real.amt, rider_took_cash: false }; }
          else if (real && p(0.5)) wait = true;                                 // DP-14 check later
          else if (!real && !careful && row.trip_id === k.trip_id && p(0.5)) tick = { order_id: o.id, door_payment_id: row.door_payment_id, mode: row.mode_id, ref: 'F' + ++num, seen: o.due[row.mode_id] + (p(0.1) ? 200 : 0) }; }   // a tick on nothing
        const hand = o.real.find((x) => x.trip_id === k.trip_id); if (!rows.length && !tick && hand && hand.amt >= o.due[hand.mode] && (careful || p(0.4)) && !h.get('SELECT 1 FROM delivery_door_payments WHERE root_order_id=? AND trip_id=?', o.id, k.trip_id)) tick = { order_id: o.id, door_payment_id: h.id('DP'), mode: hand.mode, ref: hand.n, seen: hand.amt }; }
      if (wait) continue;
      ids.push(o.id); seen_ids.push(...rows.map((x) => x.door_payment_id)); if (tick) ticks.push(tick); else if (!h.isPaid(o.id)) should += o.due.cash - h.freeExtra(o.id, rider).reduce((a, x) => a + x.amount, 0); }
    if (!ids.length) return;
    should = Math.max(0, should); let given = Math.min(truth.pocket[rider], should); if (given < should && p(0.6)) given = should; given = Math.max(0, given);     // he may add from his own money; out of pocket already, he hands in nothing, never less
    const extra_for = []; if (truth.pocket[rider] > should && p(0.85)) { let ex = truth.pocket[rider] - should; given = truth.pocket[rider];   // hands in all he has, and says for which order
      for (const o of orders) { const k = h.key(o.id), cameBack = k.state === 'came_back' && k.rider === rider, ticked = ticks.some((t) => t.order_id === o.id), had = o.cashTo.filter((c) => c.rider === rider).length * o.due.cash - (o.extraNamed ?? 0); const amount = Math.min(ex, had); if ((cameBack || ticked) && amount > 0) { extra_for.push({ order_id: o.id, amount }); ex -= amount; } }
      if (ex > 0) given -= ex; }                                                // what he cannot explain he keeps (the drawer never takes money nobody can name; "I don't know" is tested by hand)
    const x = attempt(`settle ${rider} ${ids} given ${given} ticks ${JSON.stringify(ticks.map((t) => [t.order_id, t.ref, t.seen]))} extra ${JSON.stringify(extra_for)}`, () => h.settle({ rider, shift_id: shift, order_ids: ids, given, ticks, seen_ids, extra_for, short: pick(['owed', 'loss']), dues }), ['bag_not_checked', 'duplicate_reference', 'rider_said_cash']);
    if (x) { truth.pocket[rider] -= given; truth.drawer[shift] += given; for (const e of extra_for) O(e.order_id).extraNamed = (O(e.order_id).extraNamed ?? 0) + e.amount; } };
  const pay = (shift, out) => { truth.drawer[shift] -= out.cash_minor; };
  // rows 8 and 9: cash that the customer paid on the settled trip is his, also when the rider brings it to a reopened bill (evening 60007538)
  const whose = (o) => { const k = h.get('SELECT * FROM rider_settlements s JOIN delivery_settled_orders d ON d.settlement_id=s.settlement_id WHERE d.root_order_id=? ORDER BY d.rowid DESC LIMIT 1', o.id); return o.cashTo.some((c) => c.rider === k.rider && c.trip_id === k.trip_id) ? 'customer' : 'rider'; };
  const doReturn = (a, o, ok2) => { const shift = pick(['Sana', 'Ali']); const x = attempt('ask return ' + JSON.stringify(a), () => h.askReturn(a), ['duplicate_reference', 'DELIVERY_STATE_CHANGED', 'DELIVERY_ID_ALREADY_EXISTS', 'DOOR_PAYMENT_NOT_FOUND']); if (!x?.pending) return;
    if (!ok2 && p(0.2)) { h.closeRequest(x.pending.alert_id); say('   rejected'); return; }
    const y = attempt('approve', () => h.approve(x.pending, shift, x.pending.shown.ask ? (a.extra_settlement_id ? (o.paid - o.back > Math.max(o.due.cash, ...o.real.map((w) => w.amt)) || !o.ate ? 'customer' : 'rider') : whose(o)) : undefined), ['DELIVERY_STATE_CHANGED', 'duplicate_reference']); if (!y) return h.closeRequest(x.pending.alert_id);
    pay(shift, y); if (y.to === 'rider') truth.pocket[y.rider] += y.cash_minor; else { o.back += y.cash_minor; } };
  const returns = (sure) => {
    for (const o of orders) { const k = h.key(o.id); if (!['settled', 'came_back', 'cancelled'].includes(k.state) || (k.state === 'came_back')) continue;
      for (const w of o.real) { if (!sure && p(0.5)) continue; const row = h.get('SELECT * FROM delivery_door_payments WHERE root_order_id=? AND trip_id=?', o.id, w.trip_id);
        if (row && (row.payment_id ? row.owed_minor > 0 : row.state !== 'closed')) doReturn({ door_payment_id: row.door_payment_id, order_id: o.id, mode: w.mode, ref: w.n, seen: w.amt }, o, sure);
        if (!row && !h.get("SELECT 1 FROM bill_payments WHERE ref=? AND removed=0", w.n)) doReturn({ door_payment_id: h.id('DP'), order_id: o.id, trip_id: w.trip_id, mode: w.mode, ref: w.n, seen: w.amt }, o, sure);
        const after = h.get("SELECT * FROM delivery_door_payments WHERE root_order_id=? AND trip_id=? AND state='settled' AND payment_id IS NULL AND owed_minor>0", o.id, w.trip_id); if (after) doReturn({ door_payment_id: after.door_payment_id, order_id: o.id, seen: after.seen_minor, ref: w.n, mode: w.mode }, o, sure); } }
    for (const d of h.all('SELECT * FROM delivery_door_payments WHERE payment_id IS NOT NULL AND owed_minor > 0')) if (sure) doReturn({ door_payment_id: d.door_payment_id }, O(d.root_order_id), sure);      // "too much" on whatever row is listed
    for (const x of h.all('SELECT * FROM rider_receivables WHERE lifted_at IS NOT NULL AND returned_minor < repaid_minor')) doReturn({ receivable_id: x.receivable_id }, null, sure);
    if (sure) for (const x of h.all('SELECT * FROM delivery_extra_cash WHERE used_minor < amount_minor')) doReturn({ extra_settlement_id: x.settlement_id, order_id: x.root_order_id }, O(x.root_order_id), sure); };
  const verify = (sure) => { for (const d of h.all('SELECT d.* FROM delivery_door_payments d WHERE d.payment_id IS NOT NULL')) { if (!sure && p(0.6)) continue; const pay05 = h.get('SELECT * FROM bill_payments WHERE payment_id=?', d.payment_id), real = truth.wallet.get(pay05.ref);
      const o = O(d.root_order_id), other = !real && o.real.find((w) => !h.numberCountsAt(w.mode, w.n)), otherRow = other && h.get('SELECT * FROM delivery_door_payments WHERE root_order_id=? AND trip_id=? AND door_payment_id<>?', o.id, other.trip_id, d.door_payment_id);
      // P-20: the settled trip's rider took cash, and the money found is of another trip: his debt, and #17 gives the customer his payment back
      const settledTrip = h.key(o.id).trip_id, tookCash = o.cashTo.some((c) => c.trip_id === settledTrip);
      if (sure && other && other.trip_id !== settledTrip && tookCash) { attempt('verify, he took cash ' + o.id, () => h.verify({ payment_id: d.payment_id, outcome: 'not_received', charge: 'rider' })); continue; }
      if (sure && other && other.mode === pay05.mode && other.amt >= pay05.amount) { attempt('verify found ' + o.id, () => h.verify({ payment_id: d.payment_id, outcome: 'received', found: { ref: other.n, seen: other.amt, door_payment_id: otherRow?.door_payment_id, rider_took_cash: false } })); continue; }
      if (sure && other) { o.known = true; attempt('verify known ' + o.id, () => h.verify({ payment_id: d.payment_id, outcome: 'not_received', charge: 'restaurant' })); if (otherRow && otherRow.state !== 'closed') h.resolve({ door_payment_id: otherRow.door_payment_id }); continue; }   // too low or another mode: the manager carries it with a note
      if (sure) attempt('verify ' + d.root_order_id, () => h.verify(real ? { payment_id: d.payment_id, outcome: 'received' } : { payment_id: d.payment_id, outcome: 'not_received', charge: 'rider' }));
      else attempt('verify? ' + d.root_order_id, () => h.verify(p(real ? 0.7 : 0) ? { payment_id: d.payment_id, outcome: 'received' } : { payment_id: d.payment_id, outcome: 'not_received', charge: pick(['cashier', 'rider', 'restaurant']) })); } };
  const repay = () => { for (const x of h.all('SELECT * FROM rider_receivables WHERE lifted_at IS NULL AND repaid_minor+written_off_minor+covered_minor < amount_minor')) if (p(0.4)) { const open = x.amount_minor - x.repaid_minor - x.written_off_minor - x.covered_minor, amount = pick([open, Math.ceil(open / 2)]), shift = pick(['Sana', 'Ali']);
      if (p(0.15) && x.kind === 'short') { h.append([{ t: 'RiderShortWrittenOff', receivable_id: x.receivable_id, amount }]); continue; } h.append([{ t: 'RiderShortRepaid', receivable_id: x.receivable_id, amount, shift_id: shift }]); truth.pocket[x.rider_staff_id] -= amount; truth.drawer[shift] += amount; say('   repaid', x.receivable_id, amount); } };
  /** a settled bill is reopened: the wallet line comes off, and somebody pays cash (or the bill waits) */
  const reopen = () => { const d = pick([...h.all('SELECT * FROM delivery_door_payments WHERE payment_id IS NOT NULL'), null]); if (!d || !rare(0.3)) return; const o = O(d.root_order_id), shift = pick(['Sana', 'Ali']); 
    if (!attempt('reopen ' + o.id, () => h.mayTakeOff(d.payment_id), ['SHIFT_NOT_OPEN'])) return;
    const rider = h.get('SELECT rider FROM rider_settlements WHERE settlement_id=?', h.key(o.id).settlement_id).rider; h.append([{ t: 'PaymentRemoved', payment_id: d.payment_id }, { t: 'PaymentAdded', payment_id: h.id('P'), order_id: o.id, mode: 'cash', amount: o.due.cash, shift_id: shift }]);
    truth.pocket[rider] -= o.due.cash; truth.drawer[shift] += o.due.cash; say('   reopened', o.id, 'cash by', rider); };
  const cancel = () => { for (const o of orders) { const k = h.key(o.id); if (k.state === 'came_back' && !o.ate && k.bag !== 'waiting' && p(0.4)) { h.append([{ t: 'OrderCancelled', order_id: o.id }]); say('   cancelled', o.id); } } };
  const dispatch = () => { const rider = pick(['Owais', 'Bilal']), ids = orders.filter((o) => { const k = h.key(o.id); return k.state === 'waiting' || (k.state === 'came_back' && !o.ate); }).filter(() => p(0.8)); if (!ids.length) return; const trip_id = 'T' + ++trip; h.append([{ t: 'TripDispatched', trip_id, rider, order_ids: ids.map((o) => o.id) }]); say('dispatch', trip_id, rider, ids.map((o) => o.id)); for (const o of ids) visit(o, rider); };

  const steps = 6 + Math.floor(r() * 14);
  dispatch();
  for (let i = 0; i < steps; i++) pick([dispatch, () => settle(pick(['Owais', 'Bilal'])), () => settle(pick(['Owais', 'Bilal'])), () => queue.length && flushTap(queue.shift()), () => returns(false), () => verify(false), repay, reopen, cancel, () => p(0.3) && h.append([{ t: 'ShiftClosed', shift_id: 'Ali' }])])();
  // ---- everything is cleared up: every way out the spec has, with the truth known
  say('--- clear up'); while (queue.length) flushTap(queue.shift());
  for (const o of orders) if (h.key(o.id).state === 'waiting') h.append([{ t: 'OrderCancelled', order_id: o.id }]);
  for (let i = 0; i < 6; i++) { for (const o of orders) { const k = h.key(o.id); if (k.state === 'came_back') { if (k.bag === 'waiting') h.confirmBag({ order_id: o.id, trip_id: k.trip_id, here: !o.ate, manager: true }); if (o.ate) attempt('correct', () => h.markDelivered({ order_id: o.id, trip_id: k.trip_id, after_came_back: true, by: 'desk' })); else { h.append([{ t: 'OrderCancelled', order_id: o.id }]); say('   cancelled', o.id); } } }
    settle('Owais', true); settle('Bilal', true); verify(true); returns(true); }
  // v0.12, QA R-29: the customer paid once more on a trip whose payment counts or is closed. A random stream of its own, after everything else: the evening before it stays what it was
  const r2 = rng(seed ^ 0x52323900); for (const o of orders) for (const w of [...o.real]) { if (o.known || r2() >= 0.2) continue;
    const first = h.all('SELECT state FROM delivery_door_payments WHERE root_order_id=? AND trip_id=?', o.id, w.trip_id); if (!first.length || first.some((x) => !['settled', 'closed'].includes(x.state))) continue;
    for (let n = r2() < 0.2 ? 2 : 1; n > 0; n--) { const mode = r2() < 0.5 ? w.mode : w.mode === 'jc' ? 'card' : 'jc', real = { n: 'N' + ++num, amt: o.due[mode] + (r2() < 0.2 ? 100 : 0), mode, trip_id: w.trip_id, order: o.id, back: 0, again: true };
      truth.wallet.set(real.n, real); o.real.push(real); o.paid += real.amt; doReturn({ door_payment_id: h.id('DP'), order_id: o.id, trip_id: w.trip_id, mode, ref: real.n, seen: real.amt }, o, true); } }

  // 12-Q70, QA R-36: "too much" went back in cash, then the manager does not find the payment, changes his mind about who carries it, and finds it after all. Its own random stream, after everything else
  const r3 = rng(seed ^ 0x52333600); for (const d of h.all('SELECT * FROM delivery_door_payments WHERE payment_id IS NOT NULL AND to_customer_minor > 0')) { if (r3() < 0.2) continue;
    if (h.get("SELECT outcome FROM payment_verifications WHERE payment_id=?", d.payment_id)?.outcome === 'not_received') continue;
    for (const charge of r3() < 0.5 ? ['cashier', 'restaurant', 'rider', 'cashier'] : ['rider', 'cashier', 'restaurant']) attempt('verify back ' + d.root_order_id, () => h.verify({ payment_id: d.payment_id, outcome: 'not_received', charge }));
    attempt('verify back ' + d.root_order_id, () => h.verify({ payment_id: d.payment_id, outcome: 'received' })); }

  // ---- what must be true
  for (const o of orders) { const k = h.key(o.id), net = o.paid - o.back; if (!['settled', 'cancelled'].includes(k.state)) bad.push(`${o.id} is still ${k.state}`);
    if (o.known) continue;
    if (!o.ate) { if (net !== 0) bad.push(`customer ${o.id} ate nothing and is out ${net}`); continue; }
    const wal = o.real[0], fair = !wal ? [o.due.cash] : [Math.min(wal.amt, o.due[wal.mode]), o.due.cash]; if (!fair.includes(net)) bad.push(`customer ${o.id} paid net ${net}, fair ${fair}`); }
  for (const x of ['Owais', 'Bilal']) { const unpaid = h.all('SELECT s.*, COALESCE(v.repaid_minor,0) AS rep FROM rider_settlements s LEFT JOIN rider_receivables v ON v.settlement_id=s.settlement_id AND v.kind=\'short\' WHERE s.rider=?', x).reduce((a, s) => a + s.short_minor - s.rep - s.short_used_minor, 0);
    const charges = h.all("SELECT * FROM rider_receivables WHERE kind='door_payment' AND lifted_at IS NULL AND rider_staff_id=?", x).reduce((a, c) => a + c.amount_minor - c.repaid_minor - c.covered_minor, 0);
    let low = 0; for (const o of orders) for (const w of o.real.filter((x) => !x.again)) { const row = h.get('SELECT * FROM delivery_door_payments WHERE root_order_id=? AND trip_id=? ORDER BY rowid LIMIT 1', o.id, w.trip_id); if (row?.to_rider_minor !== undefined && row.returned_at && w.amt < o.due[w.mode] && o.ate && o.lowRider !== undefined) low += 0; if (w.amt < o.due[w.mode] && o.ate && row?.returned_alert_id && h.log.some((l) => l.includes(`"alert_id":"${row.returned_alert_id}"`) && l.includes('"to":"rider"')) && riderOfReturn(h, row) === x) low += o.due[w.mode] - w.amt; }
    const holds = truth.pocket[x] + low; if (holds !== unpaid + charges) bad.push(`${x} holds ${truth.pocket[x]} (low ${low}), the books say short ${unpaid} + charge ${charges}`); }
  for (const s of h.all("SELECT s.short_minor - s.short_used_minor - v.repaid_minor AS unpaid, v.amount_minor - v.repaid_minor - v.written_off_minor - v.covered_minor AS open, v.written_off_minor AS wo FROM rider_settlements s JOIN rider_receivables v ON v.settlement_id=s.settlement_id AND v.kind='short'")) if (s.wo === 0 && s.open !== s.unpaid) bad.push(`a debt shows ${s.open} open, ${s.unpaid} is owed`);
  for (const s of ['Sana', 'Ali']) { const e = h.get('SELECT expected FROM shifts WHERE shift_id=?', s).expected; if (e !== truth.drawer[s]) bad.push(`drawer ${s} has ${truth.drawer[s]}, expected ${e}`); }
  if (h.rebuild().dump() !== h.dump()) bad.push('a rebuild from the events differs');
  for (const o of orders) for (const w of o.real) if (!o.known && !h.numberCountsAt(w.mode, w.n)) bad.push(`the real number ${w.n} counts nowhere`);
  const open = h.all("SELECT door_payment_id FROM delivery_door_payments WHERE state='live'"); if (open.length) bad.push('a live door payment is left');
  if (trace) { console.log(orders.map((o) => ({ id: o.id, due: o.due, ate: o.ate, paid: o.paid, back: o.back, real: o.real, cashTo: o.cashTo }))); console.log(truth.pocket, truth.drawer); }
  return { bad, codes: seenCodes, events: h.log.map((l) => JSON.parse(l).t), orders };   // orders = the truth at the doors, for the hub's own evenings (apps/hub/test/delivery/door-evenings.ts)
}
function riderOfReturn(h, row) { const l = JSON.parse(h.log.find((x) => x.includes('"DoorPaymentReturned"') && x.includes(`"alert_id":"${row.returned_alert_id}"`))); return h.get('SELECT rider FROM rider_settlements WHERE settlement_id=?', l.settlement_id)?.rider; }

// ============================================================ FIXED CASES (Rs 1,740 cash, Rs 1,580 JazzCash): what random evenings reach too rarely
export function cases() {
  const out = [], DUES = { D1: { cash: 1740, jc: 1580 }, D2: { cash: 1740, jc: 1580 } };
  const eq = (what, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) out.push(`${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); };
  const no = (what, code, f) => { try { f(); out.push(`${what}: accepted, want ${code}`); } catch (e) { if (e.code !== code) out.push(`${what}: ${e.message}, want ${code}`); } };
  const c = (f) => { const h = new Hub(); h.append([{ t: 'ShiftOpened', shift_id: 'Sana' }, { t: 'DeliveryDetailsSet', order_id: 'D1' }, { t: 'DeliveryDetailsSet', order_id: 'D2' }]);
    h.go = (trip_id, rider, ...order_ids) => h.append([{ t: 'TripDispatched', trip_id, rider, order_ids }]);
    h.done = (order_id, trip_id, x = {}) => h.markDelivered({ order_id, trip_id, by: 'desk', ...x }); h.back = (order_id, trip_id, by = 'rider') => h.markCameBack({ order_id, trip_id, by, rider: 'Owais' });
    h.jc = (id, order_id, trip_id, rider = 'Owais', ref) => h.recordDoorPayment({ door_payment_id: id, order_id, trip_id, rider, mode: 'jc', shown: 1580, ref });
    h.pay = (rider, order_ids, given, x = {}) => h.settle({ rider, shift_id: 'Sana', order_ids, given, dues: DUES, short: 'owed', ...x });
    h.ret = (a, whose) => { const q = h.askReturn(a); return q.pending ? (({ to, cash_minor }) => [to, cash_minor])(h.approve(q.pending, 'Sana', whose)) : 'nothing'; };
    f(h); if (h.rebuild().dump() !== h.dump()) out.push('a rebuild differs in: ' + f.toString().slice(0, 90)); };
  const tick = (o, id, ref, x = {}) => ({ order_id: o, door_payment_id: id, mode: 'jc', ref, seen: 1580, ...x });
  const openDebt = (h) => h.get('SELECT COALESCE(SUM(amount_minor-repaid_minor-written_off_minor-covered_minor),0) AS x FROM rider_receivables WHERE lifted_at IS NULL').x;

  c((h) => { h.go('T1', 'Owais', 'D1'); h.jc('P1', 'D1', 'T1'); h.back('D1', 'T1'); h.go('T2', 'Owais', 'D1'); h.jc('P2', 'D1', 'T2'); h.done('D1', 'T2'); h.pay('Owais', ['D1'], 1740, { seen_ids: ['P1', 'P2'] });      // paid twice by JazzCash, neither found
    eq('cash goes back once: the first', h.ret({ door_payment_id: 'P2', ref: 'N2', seen: 1580 }), ['rider', 1740]); eq('the second is the customer\'s', h.ret({ door_payment_id: 'P1', ref: 'N1', seen: 1580 }), ['customer', 1580]); });
  c((h) => { h.go('T1', 'Owais', 'D1', 'D2'); h.back('D1', 'T1'); h.done('D2', 'T1'); no('bag not checked', 'bag_not_checked', () => h.pay('Owais', ['D2'], 3480)); no('Not here by a cashier', 'PERMISSION_DENIED', () => h.confirmBag({ order_id: 'D1', trip_id: 'T1', here: false }));
    h.confirmBag({ order_id: 'D1', trip_id: 'T1', here: false, manager: true }); eq('extra', h.pay('Owais', ['D2'], 3480, { extra_for: [{ order_id: 'D1', amount: 1740 }] }).extra, 1740);                                     // a wrong Came back after cash
    h.done('D1', 'T1', { after_came_back: true }); eq('nothing more to bring', h.pay('Owais', ['D1'], 0).short, 0); eq('the drawer', h.get("SELECT expected FROM shifts WHERE shift_id='Sana'").expected, 3480); });
  c((h) => { h.go('T1', 'Owais', 'D1'); h.jc('P1', 'D1', 'T1'); h.back('D1', 'T1'); h.go('T2', 'Bilal', 'D1'); h.done('D1', 'T2');
    no('earlier trip, not asked', 'rider_said_cash', () => h.pay('Bilal', ['D1'], 0, { seen_ids: ['P1'], ticks: [tick('D1', 'P1', 'N1')] })); h.pay('Bilal', ['D1'], 0, { seen_ids: ['P1'], ticks: [tick('D1', 'P1', 'N1', { rider_took_cash: false })] }); });
  for (const [whose, want] of [['customer', ['customer', 1580]], ['rider', ['rider', 1740]]]) c((h) => { h.go('T1', 'Owais', 'D1'); h.jc('P1', 'D1', 'T1'); h.back('D1', 'T1'); h.go('T2', 'Bilal', 'D1'); h.done('D1', 'T2'); h.pay('Bilal', ['D1'], 1740, { seen_ids: ['P1'] });
    const q = h.askReturn({ door_payment_id: 'P1', ref: 'N1', seen: 1580 }); eq('row 8 asks', q.pending.shown.ask, true); no('row 8 without an answer', 'VALIDATION_FAILED', () => h.approve(q.pending, 'Sana')); eq('row 8 ' + whose, h.ret({ door_payment_id: 'P1', ref: 'N1', seen: 1580 }, whose).slice(), want); h.closeRequest(q.pending.alert_id); });
  c((h) => { h.go('T1', 'Owais', 'D1'); h.jc('P1', 'D1', 'T1'); h.back('D1', 'T1'); h.go('T2', 'Owais', 'D1'); h.jc('P2', 'D1', 'T2'); h.done('D1', 'T2'); h.pay('Owais', ['D1'], 0, { seen_ids: ['P1', 'P2'], ticks: [tick('D1', 'P2', 'F1')] }); const pid = h.get("SELECT payment_id FROM delivery_door_payments WHERE door_payment_id='P2'").payment_id;
    h.verify({ payment_id: pid, outcome: 'not_received', charge: 'rider' }); eq('charged the cash price', openDebt(h), 1740); const q = h.askReturn({ door_payment_id: 'P1', ref: 'N1', seen: 1580 }); eq('charged to the rider: whose cash? (P-20)', q.pending.shown.ask, true); no('he took none: a false payment covers nothing', 'DELIVERY_STATE_CHANGED', () => h.approve(q.pending, 'Sana', 'rider')); h.closeRequest(q.pending.alert_id);
    h.verify({ payment_id: pid, outcome: 'received', found: { ref: 'N1', seen: 1580, door_payment_id: 'P1', rider_took_cash: false } }); eq('found under another number', [openDebt(h), h.numberCountsAt('jc', 'N1'), h.numberCountsAt('jc', 'F1')], [0, 'D1', null]); });
  // P-20: Omar paid Owais by JazzCash (trip 1), then Bilal cash (trip 2); Bilal's false JazzCash was ticked. The manager finds N1
  c((h) => { h.go('T1', 'Owais', 'D1'); h.jc('P1', 'D1', 'T1'); h.back('D1', 'T1'); h.go('T2', 'Bilal', 'D1'); h.jc('P2', 'D1', 'T2', 'Bilal'); h.done('D1', 'T2'); h.pay('Bilal', ['D1'], 0, { seen_ids: ['P1', 'P2'], ticks: [tick('D1', 'P2', 'F1')] });
    const pid = h.get("SELECT payment_id FROM delivery_door_payments WHERE door_payment_id='P2'").payment_id, found = { ref: 'N1', seen: 1580, door_payment_id: 'P1' };
    no('P-20 not asked', 'rider_said_cash', () => h.verify({ payment_id: pid, outcome: 'received', found })); no('P-20 a typed number, not asked', 'rider_said_cash', () => h.verify({ payment_id: pid, outcome: 'received', found: { ref: 'N1', seen: 1580 } }));
    h.verify({ payment_id: pid, outcome: 'not_received', charge: 'rider' }); eq('P-20 Bilal owes the cash he took', openDebt(h), 1740);
    const q = h.askReturn({ door_payment_id: 'P1', ref: 'N1', seen: 1580 }); eq('P-20 #17 asks whose', q.pending.shown.ask, true); no('P-20 he took none: found is the way', 'DELIVERY_STATE_CHANGED', () => h.approve(q.pending, 'Sana', 'rider')); eq('P-20 Omar gets his payment back', (({ to, cash_minor }) => [to, cash_minor])(h.approve(q.pending, 'Sana', 'customer')), ['customer', 1580]); eq('P-20 the debt stands', openDebt(h), 1740); });
  c((h) => { h.go('T1', 'Owais', 'D1'); h.jc('P1', 'D1', 'T1'); h.done('D1', 'T1'); h.pay('Owais', ['D1'], 1740, { seen_ids: ['P1'], ticks: [tick('D1', 'P1', 'F1')], extra_for: [{ order_id: 'D1', amount: 1740 }] }); const pid = h.get('SELECT payment_id FROM delivery_door_payments').payment_id, free = () => h.freeExtra('D1', 'Owais').reduce((a, x) => a + x.amount, 0);
    h.verify({ payment_id: pid, outcome: 'not_received', charge: 'rider' }); eq('his cash is already in the drawer', [openDebt(h), free()], [0, 0]); h.verify({ payment_id: pid, outcome: 'not_received', charge: 'restaurant' }); eq('lifted: free again', free(), 1740);
    no('extra while nothing else pays', 'DELIVERY_STATE_CHANGED', () => h.askReturn({ extra_settlement_id: h.get('SELECT settlement_id FROM delivery_extra_cash').settlement_id, order_id: 'D1' })); h.verify({ payment_id: pid, outcome: 'received' });
    eq('paid twice: the extra is the customer\'s', h.ret({ extra_settlement_id: h.get('SELECT settlement_id FROM delivery_extra_cash').settlement_id, order_id: 'D1' }, 'customer'), ['customer', 1740]); });
  c((h) => { h.go('T1', 'Owais', 'D1'); h.jc('P1', 'D1', 'T1'); h.done('D1', 'T1'); h.pay('Owais', ['D1'], 0, { seen_ids: ['P1'], ticks: [tick('D1', 'P1', 'F1', { seen: 1780 })] }); const row = () => h.get('SELECT * FROM delivery_door_payments'); eq('too much', row().owed_minor, 200);
    h.verify({ payment_id: row().payment_id, outcome: 'not_received', charge: 'cashier' }); eq('nothing owed on a false payment', row().owed_minor, 0); h.verify({ payment_id: row().payment_id, outcome: 'received' }); eq('owed again', row().owed_minor, 200); eq('given', h.ret({ door_payment_id: 'P1' }), ['customer', 200]);
    h.verify({ payment_id: row().payment_id, outcome: 'not_received', charge: 'rider' }); eq('charged with what was handed out', openDebt(h), 1940); });
  c((h) => { h.go('T1', 'Owais', 'D1'); h.jc('P1', 'D1', 'T1'); h.done('D1', 'T1'); h.pay('Owais', ['D1'], 0, { seen_ids: ['P1'] }); eq('owes', openDebt(h), 1740); eq('proved: no cash', h.ret({ door_payment_id: 'P1', ref: 'N1', seen: 1580 }), ['rider', 0]); eq('and no debt', openDebt(h), 0); no('the number counts', 'duplicate_reference', () => { h.go('T2', 'Owais', 'D2'); h.jc('P2', 'D2', 'T2'); h.done('D2', 'T2'); h.pay('Owais', ['D2'], 0, { seen_ids: ['P2'], ticks: [tick('D2', 'P2', 'N1')] }); }); });
  for (const [seen, given, want] of [[1570, 1740, 1730], [1280, 1440, 1140], [1780, 1740, 1740]]) c((h) => { h.go('T1', 'Owais', 'D1'); h.jc('P1', 'D1', 'T1'); h.done('D1', 'T1'); h.pay('Owais', ['D1'], given, { seen_ids: ['P1'] }); eq(`row 6, seen ${seen}`, h.ret({ door_payment_id: 'P1', ref: 'N1', seen }), ['rider', want]); if (seen > 1580) { eq('row 6b', h.ret({ door_payment_id: 'P1' }), ['customer', 200]); eq('6b: its number still counts', h.numberCountsAt('jc', 'N1'), 'D1'); } });
  c((h) => { h.go('T1', 'Owais', 'D1', 'D2'); h.jc('P1', 'D1', 'T1'); h.jc('P2', 'D2', 'T1'); h.done('D1', 'T1'); h.done('D2', 'T1'); no('one number, two ticks', 'duplicate_reference', () => h.pay('Owais', ['D1', 'D2'], 0, { seen_ids: ['P1', 'P2'], ticks: [tick('D1', 'P1', 'N1'), tick('D2', 'P2', 'N1')] })); no('unseen row', 'door_payment_changed', () => h.pay('Owais', ['D1'], 1740)); no('too low', 'door_payment_low', () => h.pay('Owais', ['D1'], 0, { seen_ids: ['P1'], ticks: [tick('D1', 'P1', 'N1', { seen: 1570 })] })); });
  c((h) => { h.go('T1', 'Owais', 'D1'); h.done('D1', 'T1'); h.pay('Owais', ['D1'], 0, { ticks: [tick('D1', 'HAND', 'N1')] }); eq('late tap on a typed row', h.jc('P1', 'D1', 'T1'), { changed: false, door_payment_id: 'HAND' });
    const pid = h.get('SELECT payment_id FROM delivery_door_payments').payment_id; h.verify({ payment_id: pid, outcome: 'not_received', charge: 'rider' }); h.append([{ t: 'PaymentRemoved', payment_id: pid }]); eq('taken off its bill: no charge left', openDebt(h), 0); });
  c((h) => { h.go('T1', 'Owais', 'D1'); h.done('D1', 'T1'); h.pay('Owais', ['D1'], 0, { ticks: [tick('D1', 'HAND', 'N1')] }); const pid = h.get('SELECT payment_id FROM delivery_door_payments').payment_id, v = () => { const x = h.get('SELECT cashier_from IS NOT NULL AS f, cashier_until IS NOT NULL AS u FROM payment_verifications'); return [x.f, x.u]; };
    h.verify({ payment_id: pid, outcome: 'not_received', charge: 'cashier' }); eq('on her shift', v(), [1, 0]); h.verify({ payment_id: pid, outcome: 'received' }); eq('open shift: gone', v(), [0, 0]); h.verify({ payment_id: pid, outcome: 'not_received', charge: 'cashier' }); h.append([{ t: 'ShiftClosed', shift_id: 'Sana' }]); h.verify({ payment_id: pid, outcome: 'not_received', charge: 'restaurant' }); eq('closed shift: stays, with an end', v(), [1, 1]); });
  c((h) => { h.go('T1', 'Owais', 'D1', 'D2'); h.done('D1', 'T1'); h.done('D2', 'T1'); h.pay('Owais', ['D1', 'D2'], 3480); const ask = (id, o) => h.askReturn({ door_payment_id: id, order_id: o, trip_id: 'T1', mode: 'jc', ref: 'N1', seen: 1580 }), q = ask('A', 'D1');      // one JazzCash message shown for two orders
    no('the number is in an open request', 'duplicate_reference', () => ask('B', 'D2')); h.closeRequest(q.pending.alert_id); const q2 = ask('B', 'D2'); eq('rejected: free again', q2.pending.shown.cash, 1740); h.approve(q2.pending, 'Sana'); no('approved: used', 'duplicate_reference', () => ask('A', 'D1')); });
  for (const [whose, want] of [['customer', ['customer', 1580]], ['rider', ['rider', 1740]]]) c((h) => { h.go('T1', 'Owais', 'D1'); h.jc('P1', 'D1', 'T1'); h.done('D1', 'T1'); h.pay('Owais', ['D1'], 0, { seen_ids: ['P1'], ticks: [tick('D1', 'P1', 'F1', { seen: 1780 })] }); eq('too much', h.ret({ door_payment_id: 'P1' }), ['customer', 200]);   // v0.10: Rs 200 already given back, then taken off the bill and paid in cash
    const pid = h.get('SELECT payment_id FROM delivery_door_payments').payment_id; h.append([{ t: 'PaymentRemoved', payment_id: pid }, { t: 'PaymentAdded', payment_id: 'C1', order_id: 'D1', mode: 'cash', amount: 1740, shift_id: 'Sana' }]);
    eq('the Rs 200 is not paid again: ' + whose, h.ret({ door_payment_id: 'P1', seen: 1780, ref: 'N1' }, whose), want); eq('nothing left: ' + whose, h.get("SELECT owed_minor FROM delivery_door_payments").owed_minor, 0); });
  c((h) => { h.go('T1', 'Owais', 'D1'); h.jc('P1', 'D1', 'T1'); h.done('D1', 'T1'); h.pay('Owais', ['D1'], 0, { seen_ids: ['P1'], ticks: [tick('D1', 'P1', 'F1', { seen: 1780 })] }); eq('Rs 200 too much', h.ret({ door_payment_id: 'P1' }), ['customer', 200]);      // more is found after a part was given back
    const pid = h.get('SELECT payment_id FROM delivery_door_payments').payment_id; h.append([{ t: 'PaymentRemoved', payment_id: pid }, { t: 'PaymentAdded', payment_id: 'C1', order_id: 'D1', mode: 'cash', amount: 1740, shift_id: 'Sana' }]);
    eq('found Rs 300 too much: his cash', h.ret({ door_payment_id: 'P1', seen: 1880, ref: 'N1' }, 'rider'), ['rider', 1740]); eq('and the Rs 100 left is the customer\'s', h.ret({ door_payment_id: 'P1' }), ['customer', 100]); });
  c((h) => { h.go('T1', 'Owais', 'D1', 'D2'); h.done('D1', 'T1'); h.done('D2', 'T1'); h.pay('Owais', ['D1'], 0, { ticks: [tick('D1', 'HAND', 'N1')] }); const pay = (o) => h.get('SELECT payment_id FROM bill_payments WHERE order_id=?', o).payment_id;
    h.mayTakeOff(pay('D1')); h.append([{ t: 'ShiftClosed', shift_id: 'Sana' }]); no('its shift is closed: it stays on the bill', 'SHIFT_NOT_OPEN', () => h.mayTakeOff(pay('D1'))); });
  c((h) => { h.go('T1', 'Owais', 'D1'); h.jc('P1', 'D1', 'T1'); h.done('D1', 'T1'); h.pay('Owais', ['D1'], 1740, { seen_ids: ['P1'] }); const pid = h.get('SELECT payment_id FROM bill_payments').payment_id; h.mayTakeOff(pid);
    eq('his cash back', h.ret({ door_payment_id: 'P1', ref: 'N1', seen: 1580 }), ['rider', 1740]); no('that cash stays on the bill', 'DELIVERY_STATE_CHANGED', () => h.mayTakeOff(pid)); });
  c((h) => { h.go('T1', 'Owais', 'D1'); h.done('D1', 'T1'); h.pay('Owais', ['D1'], 1740); eq('nobody recorded it', h.ret({ door_payment_id: 'NEW', order_id: 'D1', trip_id: 'T1', mode: 'jc', ref: 'N1', seen: 1580 }), ['rider', 1740]); 
    const more = (id, ref) => ({ door_payment_id: id, order_id: 'D1', trip_id: 'T1', mode: 'jc', ref, seen: 1580 });                                                                                         // v0.12, QA R-29: the first is closed, he paid again, and again
    no('the first one\'s number', 'duplicate_reference', () => h.askReturn(more('NEW2', 'N1'))); eq('a second one', h.ret(more('NEW2', 'N2')), ['customer', 1580]); eq('a third one', h.ret(more('NEW3', 'N3')), ['customer', 1580]); });
  c((h) => { h.go('T1', 'Owais', 'D1'); h.jc('P1', 'D1', 'T1'); h.done('D1', 'T1'); const more = { door_payment_id: 'NEW2', order_id: 'D1', trip_id: 'T1', mode: 'jc', ref: 'N2', seen: 1580 };
    h.pay('Owais', ['D1'], 1740, { seen_ids: ['P1'] }); no('the first is not answered yet: that row', 'DELIVERY_ID_ALREADY_EXISTS', () => h.askReturn(more)); });
  c((h) => { h.go('T1', 'Owais', 'D1'); h.jc('P1', 'D1', 'T1'); h.done('D1', 'T1'); h.pay('Owais', ['D1'], 0, { seen_ids: ['P1'], ticks: [tick('D1', 'P1', 'N1')] });                                           // D123: the first counts
    eq('paid twice on one trip', h.ret({ door_payment_id: 'NEW2', order_id: 'D1', trip_id: 'T1', mode: 'jc', ref: 'N2', seen: 1580 }), ['customer', 1580]); });
  return out;
}

if (process.argv[1]?.endsWith('door-money.mjs')) {
  const wrongCases = cases(); console.log(wrongCases.length ? 'FIXED CASES WRONG:\n  ' + wrongCases.join('\n  ') : 'fixed cases: all right');
  const N = +(process.argv[2] ?? 2000), from = +(process.argv[3] ?? 1); if (N === 0) { console.log(evening(from, true).bad); process.exit(); }
  const why = {}, codes = {}, ev = {}; let wrong = 0;
  for (let i = from; i < from + N; i++) { let x; try { x = evening(i); } catch (e) { x = { bad: ['CRASH ' + e.message], codes: {}, events: [] }; } for (const c in x.codes) codes[c] = (codes[c] ?? 0) + x.codes[c]; for (const e of x.events) ev[e] = (ev[e] ?? 0) + 1;
    if (x.bad.length) { wrong++; for (const b of x.bad) { const k = b.replace(/[0-9]+/g, '#').slice(0, 110); (why[k] ??= []).push(i); } } }
  console.log(`${N} evenings, ${wrong} wrong`); for (const [k, v] of Object.entries(why).sort((a, b) => b[1].length - a[1].length).slice(0, 14)) console.log(String(v.length).padStart(6), k, 'seeds', v.slice(0, 4).join()); console.log('refusals', codes); console.log('events', ev);
}

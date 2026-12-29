import type { EventDraft } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BillView } from '../../src/billing/queries/bill';
import { foldVisits, reconcileVisits, registerVisitFolds } from '../../src/guest/visit-folds';
import { billIdsOfParty, memberOfToken, membersOf, scan, seatVisit, shownOf, visitById, type Shown, type VisitRow } from '../../src/guest/visits';
import { cryptoSecrets } from '../../src/lib/secrets';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { openSeatingForGuest } from '../../src/tables/claim';
import { currentDirectory } from '../../src/auth/guards';
import { appendOrder, FX, post, signIn, signInOn, STAFF, startBilling, drawerDevice, type Reply, type Who } from '../billing/fixtures';
import type { TestHub } from '../helpers/test-hub';

// 02q §3.2 V-4 – V-9a (T-2, T-3, T-3a, T-3b): the staff's commands and what they do to visits. Real commands, real folds.

const TABLES = ['T4', 'T5'] as const;
type T = (typeof TABLES)[number];
const CODE: Record<string, string> = { T4: 'AAAAAAAAAAA4', T5: 'AAAAAAAAAAA5' };

let hub: TestHub;
let manager: Who;
const db = () => hub.deps.db;

async function start(): Promise<void> {
  hub = await startBilling();
  manager = signInOn(hub, STAFF.manager, drawerDevice(hub));
  ok(await post(hub, manager, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  signIn(hub, STAFF.orderTaker);
  append(...TABLES.map((t) => draft('table', t, 'TableQrCodeSet', { table_id: t, code: CODE[t], by_staff_id: STAFF.manager })));
}
beforeEach(start);
afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
const draft = (stream_type: string, stream_id: string, event_type: string, payload: unknown, actor_id: string = STAFF.manager): EventDraft =>
  ({ stream_type, stream_id, event_type, schema_version: 1, payload, occurred_at: hub.clock.branchNow(), actor_id, device_id: 'D1' }) as EventDraft;
const append = (...drafts: EventDraft[]) => hub.deps.writer.run((tx) => void tx.append(drafts));
const seatingAt = (t: string) => db().prepare('SELECT seating_id FROM seating_tables WHERE table_id = ?').pluck().get(t) as string | undefined;
const visit = (id: string): VisitRow => visitById(db(), id)!;
const shown = (id: string): Shown => shownOf(db(), visit(id));
const billsOf = (id: string): string[] => {
  const v = visit(id);
  return v.seating_id === null ? [] : billIdsOfParty(db(), v.seating_id, v.party_no!);
};

let seatNo = 0;
/** Staff open the table; `same` = "yes, these guests" (V-4), in the same transaction as OpenTable will do it. */
function open(t: string, same?: string): string {
  seatNo += 1;
  const seating_id = `SEAT_${seatNo}`;
  hub.deps.writer.run((tx) => {
    tx.append([draft('table', t, 'TableOpened', { table_id: t, seating_id, holder_staff_id: STAFF.manager, party_size: null })]);
    if (same !== undefined) seatVisit(tx.db, same, { seating_id, primary_table_id: t });
  });
  return seating_id;
}
const order = (seating_id: string) => appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.manager, lines: [{ order_item_id: hub.deps.ids.next(), item_id: FX.naan, quantity: 1 }] }).order_id;
/** A guest's Send, as §6.3 will do it: a FREE table is opened first and the visit becomes its party. */
function guestOrder(visit_id: string): string {
  const v = visit(visit_id);
  if (v.state === 'SEATED') return order(v.seating_id!);
  const seating_id = hub.deps.writer.run((tx) => {
    const seat = openSeatingForGuest({ tx, clock: tx.clock, ids: tx.ids, directory: currentDirectory(hub.app) }, { table_id: v.table_id, party_size: null });
    tx.append(seat.drafts);
    seatVisit(tx.db, visit_id, seat);
    return seat.seating_id;
  }).result;
  return order(seating_id);
}
/** the orders of the seating that a new order would be billed with: not those of a bill reopened for corrections */
const unbilled = (s: string) =>
  db()
    .prepare(
      `SELECT o.order_id FROM orders o JOIN seating_orders so ON so.order_id = o.order_id WHERE so.seating_id = ? AND o.billed_at IS NULL AND o.cancelled_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM bill_orders x JOIN bills b ON b.bill_id = x.bill_id WHERE x.order_id = o.order_id AND b.state <> 'closed' AND b.reopen_mode = 'corrections')`,
    )
    .pluck()
    .all(s) as string[];
const corrections = (s: string) => db().prepare(`SELECT bill_id FROM bills WHERE seating_id = ? AND state <> 'closed' AND absorbed_into IS NULL AND reopen_mode = 'corrections'`).pluck().get(s) as string | undefined;
/** Cash, in full: the seating's bill, else one that is open for corrections. */
async function pay(seating_id: string): Promise<string> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/bill?${unbilled(seating_id).length > 0 ? `seating_id=${seating_id}` : `bill_id=${corrections(seating_id)}`}`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
  const view = (res.json() as { data: BillView }).data;
  const split = view.splits.find((x) => x.state === 'open')!;
  const bill_ref = view.bill_id === null ? { seating_id } : { bill_id: view.bill_id };
  let total = split.totals.as_paid.total_minor;
  if (split.dues.cash_due_minor > 0) {
    const r = ok(await post(hub, manager, 'add-payment', 'AddPayment', { bill_ref, split_no: split.split_no, mode_id: 'cash', direction: 'in', amount_minor: split.dues.cash_due_minor }));
    total = (r.result as { totals: { as_paid: { total_minor: number } } }).totals.as_paid.total_minor;
  }
  ok(await post(hub, manager, 'close-split', 'CloseSplit', { bill_ref, split_no: split.split_no, expected_total_minor: total }));
  return db().prepare('SELECT bill_id FROM bills WHERE seating_id = ? ORDER BY closed_at DESC, opened_at DESC, bill_id DESC LIMIT 1').pluck().get(seating_id) as string;
}
const reopen = (bill_id: string) => post(hub, manager, 'reopen-bill', 'ReopenBill', { bill_id, reason_code: 'price_error' });
const clean = async (t: string, seating_id: string) => ok(await post(hub, manager, 'clean-table', 'CleanTable', { table_id: t, seating_id, unserved_ok: true }));
const move = (from: string, seating_id: string, to: string) => post(hub, manager, 'move-table', 'MoveTable', { from_table_id: from, seating_id, to_table_id: to, reason: 'test' });
const merge = (into: string, into_seating_id: string, table_id: string, table_seating_id: string | null) =>
  post(hub, manager, 'merge-tables', 'MergeTables', { into_table_id: into, into_seating_id, table_id, table_seating_id });
function scanAt(t: string, o: { token?: string; together?: boolean; asked?: string; name?: string } = {}): { visit_id: string; member_id: string; token: string } {
  const r = hub.deps.writer.run((tx) => scan({ ...tx, secrets: cryptoSecrets }, { code: CODE[t]!, ...o }, { unitsOf: () => 1, locked: () => false })).result;
  if (r.ask !== undefined && o.together !== undefined && o.asked === undefined) return scanAt(t, { ...o, asked: r.ask.visit_id });
  if (r.ask !== undefined) throw new Error('asked');
  return { visit_id: r.visit_id, member_id: r.member_id, token: r.token ?? o.token! };
}

describe('02q V-4, V-5, V-7, V-9: tables', () => {
  it('staff open the table for others, or give no answer → the choosing visit ends; "same guests" → it is the party’s', () => {
    const a = scanAt('T4');
    open('T4');
    expect(visit(a.visit_id)).toMatchObject({ state: 'ENDED', end_reason: 'others_seated' });
    const b = scanAt('T5');
    const seating_id = open('T5', b.visit_id);
    expect(visit(b.visit_id)).toMatchObject({ state: 'SEATED', seating_id, party_no: 1 });
    expect(shown(b.visit_id)).toBe('open');
  });

  it('move: the visit and the pause go with the party; a visit choosing on the new table ends', async () => {
    const seating_id = open('T4');
    const a = scanAt('T4');
    const other = scanAt('T5');
    db().prepare(`INSERT INTO qr_pauses VALUES ('T4', 'S_MGR', 1)`).run();
    ok(await move('T4', seating_id, 'T5'));
    expect(visit(a.visit_id)).toMatchObject({ state: 'SEATED', table_id: 'T5' });
    expect(visit(other.visit_id)).toMatchObject({ state: 'ENDED', end_reason: 'table_taken' });
    expect(shown(a.visit_id)).toBe('paused');
    expect(db().prepare('SELECT table_id FROM qr_pauses').pluck().all()).toEqual(['T5']);
  });

  it('a FREE table that joins: its choosing visit ends, the party’s stays', async () => {
    const seating_id = open('T4');
    const a = scanAt('T4');
    const other = scanAt('T5');
    ok(await merge('T4', seating_id, 'T5', null));
    expect(visit(other.visit_id).state).toBe('ENDED');
    expect(visit(a.visit_id).state).toBe('SEATED');
    expect(scanAt('T5').visit_id).toBe(a.visit_id);
  });

  it('clean: the visit ends, the bill stays readable, the table chooses anew', async () => {
    const seating_id = open('T4');
    const a = scanAt('T4');
    order(seating_id);
    const bill_id = await pay(seating_id);
    expect(shown(a.visit_id)).toBe('paid');
    const waiting = scanAt('T4');
    expect(shown(waiting.visit_id)).toBe('being_cleaned');
    await clean('T4', seating_id);
    expect(visit(a.visit_id)).toMatchObject({ state: 'ENDED', end_reason: 'cleaned' });
    expect(billsOf(a.visit_id)).toEqual([bill_id]);
    expect(shown(waiting.visit_id)).toBe('open'); // V-9: no change needed, the table is FREE
  });
});

describe('02q V-8a, V-8b, V-1: bills and parties', () => {
  it('a new order on a paid table is a new party: old phones out, their bill stays theirs, a new phone sees only the new one', async () => {
    const seating_id = open('T4');
    const old = scanAt('T4');
    order(seating_id);
    const first = await pay(seating_id);
    order(seating_id);
    expect(visit(old.visit_id)).toMatchObject({ state: 'ENDED', end_reason: 'new_party' });
    const next = scanAt('T4');
    expect(visit(next.visit_id)).toMatchObject({ state: 'SEATED', party_no: 2 });
    const second = await pay(seating_id);
    expect(billsOf(old.visit_id)).toEqual([first]);
    expect(billsOf(next.visit_id)).toEqual([second]);
  });

  it('reopened for full edit: the party’s own phone may order again, a new one asks the order taker (K-7); paid again is paid', async () => {
    const seating_id = open('T4');
    const a = scanAt('T4');
    order(seating_id);
    const bill_id = await pay(seating_id);
    ok(await reopen(bill_id));
    expect(shown(a.visit_id)).toBe('open');
    expect(shown(scanAt('T4').visit_id)).toBe('ask_staff');
    order(seating_id);
    expect(visit(a.visit_id).state).toBe('SEATED'); // no new party: the seating was not waiting
  });

  it('every item removed and closed without money: "removed", never "paid" (K-8)', () => {
    const seating_id = open('T4');
    const a = scanAt('T4');
    append(draft('bill', 'B1', 'BillOpened', { bill_id: 'B1', scope: 'seating', seating_id, bill_key: null, order_type: 'dine_in', prices_include_tax: false, rounding: { step_minor: null, mode: 'nearest', applies_to: 'cash' } }));
    append(draft('bill', 'B1', 'BillClosedEmpty', { bill_id: 'B1', seating_id, credit_invoice_ids: [] }));
    expect(shown(a.visit_id)).toBe('removed');
  });
});

describe('02q V-6: two parties joined', () => {
  it('both visits end; a new scan is one visit; both old ones read the joined bill, also when it is first stored after the join', async () => {
    const [s4, s5] = [open('T4'), open('T5')];
    const [a, b] = [scanAt('T4'), scanAt('T5')];
    order(s4);
    order(s5);
    ok(await merge('T4', s4, 'T5', s5));
    expect([visit(a.visit_id), visit(b.visit_id)].map((v) => v.end_reason)).toEqual(['merged', 'merged']);
    const c = scanAt('T5', { token: b.token });
    expect(visit(c.visit_id)).toMatchObject({ state: 'SEATED', seating_id: s4, party_no: 2 });
    expect(scanAt('T4').visit_id).toBe(c.visit_id);
    const bill_id = await pay(s4);
    for (const v of [a, b, c]) expect(billsOf(v.visit_id)).toEqual([bill_id]);
  });

  it('nobody reads a bill that was closed before the join on the other side (K-1)', async () => {
    const [s4, s5] = [open('T4'), open('T5')];
    order(s4);
    const early = await pay(s4);
    order(s4); // party 2 of T4
    const [a, b] = [scanAt('T4'), scanAt('T5')];
    order(s5);
    ok(await merge('T5', s5, 'T4', s4));
    const c = scanAt('T4');
    const joined = await pay(s5);
    for (const v of [a, b, c]) expect(billsOf(v.visit_id)).toEqual([joined]);
    expect(billsOf(a.visit_id)).not.toContain(early);
  });
});

describe('02q V-9a: a fold that fails never fails the staff', () => {
  it('the command is saved and published, the failure is logged, and the repair closes what is no longer true (T-3a)', () => {
    const lines: unknown[] = [];
    let fail = false;
    const folds = registerVisitFolds(hub.deps.writer, db(), (l) => void lines.push(l), {
      beforeFold: () => {
        if (fail) throw new Error('disk');
      },
    });
    expect(folds.needsRepair()).toBe(true); // at boot
    folds.repaired();
    const before = hub.published.length;
    fail = true;
    open('T5');
    expect(lines).toHaveLength(1);
    expect(folds.needsRepair()).toBe(true);
    expect(hub.published.length).toBeGreaterThan(before);
    expect(seatingAt('T5')).toBeDefined();
    folds.repaired();
    expect(folds.needsRepair()).toBe(false);
  });

  it('a throw after the first write takes back the fold only', () => {
    const a = scanAt('T4');
    expect(() =>
      hub.deps.writer.run((tx) => {
        tx.db.transaction(() => {
          foldVisits(tx.db, [{ event_type: 'TableOpened', recorded_at: 1, payload: { table_id: 'T4', seating_id: 'X' } } as never]);
          throw new Error('late');
        })();
      }),
    ).toThrow('late');
    expect(visit(a.visit_id).state).toBe('CHOOSING');
  });

  it('listeners hear of ended visits after the commit, never of a transaction that was rolled back', async () => {
    const heard: string[] = [];
    registerVisitFolds(hub.deps.writer, db(), () => undefined).onChanges((c) => void heard.push(...c.map((x) => x.visit_id)));
    const a = scanAt('T4');
    expect(() =>
      hub.deps.writer.run((tx) => {
        tx.append([draft('table', 'T4', 'TableOpened', { table_id: 'T4', seating_id: 'X', holder_staff_id: 'S_MGR', party_size: null })]);
        throw new Error('no');
      }),
    ).toThrow('no');
    await new Promise((r) => setImmediate(r));
    expect(heard).toEqual([]);
    expect(visit(a.visit_id).state).toBe('CHOOSING');
  });

  it('the repair: a seating that is gone, a new party that was missed, a bill without its row', async () => {
    const s4 = open('T4');
    const a = scanAt('T4');
    order(s4);
    const bill_id = await pay(s4);
    db().prepare('DELETE FROM qr_bills').run();
    // the fold of the next party's order is lost too
    order(s4);
    expect(reconcileVisits(db(), 9).map((c) => c.visit_id)).toEqual([a.visit_id]);
    expect(db().prepare('SELECT bill_id FROM qr_bills').pluck().all()).toEqual([bill_id]);
    const s5 = open('T5');
    const b = scanAt('T5');
    db().prepare(`UPDATE seatings SET state = 'CLOSED' WHERE seating_id = ?`).run(s5);
    expect(reconcileVisits(db(), 9)).toEqual([{ visit_id: b.visit_id, reason: 'closed' }]);
    expect(reconcileVisits(db(), 9)).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------ T-3b

/** The parties of the model: Ali's (phones 0, 1), Zara's (phone 2), one without a phone. */
const PARTY_OF = [0, 0, 1];
function randomOf(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('02q T-3b: no phone ever reads or orders onto another party’s bill, and none loses its own', () => {
  // 7: a new party, 13: a table opened over a choosing visit, 24: a reopened bill: seeds that fail when that rule is taken out
  it.each([1, 2, 3, 4, 5, 6, 7, 13, 24, 209, 281, 412, 602])('random staff and guests, seed %i', async (seed) => {
    const rnd = randomOf(seed);
    const pick = <X>(xs: readonly X[]): X => xs[Math.floor(rnd() * xs.length)]!;
    const sit: Record<T, Set<number>> = { T4: new Set(), T5: new Set() };
    const tokens: string[][] = [[], [], []]; // every visit a phone was in, newest last
    const visitsOf: string[][] = [[], [], []];
    const orderedBy = new Map<string, Set<number>>(); // order → who sat there
    const seen: Array<Set<string>> = [new Set(), new Set(), new Set()];
    const path: string[] = [];
    const tablesOf = (s: string) => TABLES.filter((t) => seatingAt(t) === s);
    const people = (s: string) => new Set(tablesOf(s).flatMap((t) => [...sit[t]]));
    const busy = (s: string) => (db().prepare('SELECT state FROM seatings WHERE seating_id = ?').pluck().get(s) as string) !== 'NEEDS_CLEANING';
    // an order belongs to who sits there, and to who shares the bill it joins (one of a joined pair may have left)
    const note = (order_id: string, s: string) => orderedBy.set(order_id, new Set([...people(s), ...unbilled(s).flatMap((o) => [...(orderedBy.get(o) ?? [])])]));
    /** may this group order here without paying for others? (staff do not add a stranger's food to an open bill) */
    const sameGroup = (s: string) => unbilled(s).every((o) => [...people(s)].every((p) => orderedBy.get(o)!.has(p)));

    for (let step = 0; step < 600 && path.length < 50; step++) {
      const t = pick(TABLES);
      const s = seatingAt(t);
      const phone = pick([0, 1, 2]);
      const party = PARTY_OF[phone]!;
      const last = visitsOf[phone]!.at(-1);
      const action = pick(['sit', 'sit', 'leave', 'scan', 'scan', 'scan', 'send', 'send', 'open', 'order', 'order', 'pay', 'pay', 'clean', 'reopen', 'move', 'merge']);
      const other = TABLES.find((x) => x !== t)!;
      let did = true;
      if (action === 'sit') {
        const who = pick([0, 1, 2]);
        const seated = TABLES.some((x) => sit[x].has(who));
        if (!seated && sit[t].size === 0 && (s === undefined || (!busy(s) && people(s).size === 0))) sit[t] = new Set([who]);
        else did = false;
      } else if (action === 'leave') {
        const who = pick([0, 1, 2]);
        const at = TABLES.filter((x) => sit[x].has(who));
        if (at.length > 0 && at.every((x) => seatingAt(x) === undefined || !busy(seatingAt(x)!))) for (const x of at) sit[x].delete(who);
        else did = false;
      } else if (action === 'scan') {
        if (sit[t].has(party)) {
          const before = tokens[phone]!.at(-1);
          const run = (together?: boolean, asked = '') =>
            hub.deps.writer.run((tx) => scan({ ...tx, secrets: cryptoSecrets }, { code: CODE[t]!, ...(before === undefined ? {} : { token: before }), ...(together === undefined ? {} : { together, asked }) }, { unitsOf: () => 1, locked: () => false })).result;
          let r = run();
          if (r.ask !== undefined) {
            const choosing = db().prepare(`SELECT visit_id FROM qr_visits WHERE table_id = ? AND state = 'CHOOSING'`).pluck().get(t) as string;
            const ids = new Set(membersOf(db(), choosing).map((m) => m.member_id));
            const owners = [0, 1, 2].filter((p) => (db().prepare('SELECT member_id FROM qr_members WHERE visit_id = ?').pluck().all(choosing) as string[]).some((m) => ids.has(m) && memberPhone.get(m) === p));
            r = run(owners.every((p) => PARTY_OF[p] === party), r.ask.visit_id);
          }
          if (r.ask !== undefined) throw new Error('asked twice');
          if (r.token !== null) {
            tokens[phone]!.push(r.token);
            visitsOf[phone]!.push(r.visit_id);
            memberPhone.set(r.member_id, phone);
          }
        } else did = false;
      } else if (action === 'send') {
        const v = last === undefined ? undefined : visit(last);
        const at = v === undefined ? [] : v.state === 'SEATED' ? tablesOf(v.seating_id!) : v.state === 'CHOOSING' ? [v.table_id as T] : [];
        if (v !== undefined && at.some((x) => sit[x].has(party)) && shownOf(db(), v) === 'open') {
          const order_id = guestOrder(v.visit_id);
          const seating_id = visit(v.visit_id).seating_id!;
          note(order_id, seating_id);
          const strangers = unbilled(seating_id).filter((o) => !orderedBy.get(o)!.has(party));
          if (strangers.length > 0) throw new Error(`seed ${seed}: phone ${phone} ordered onto a foreign bill: ${path.join(' > ')}`);
        } else did = false;
      } else if (action === 'open') {
        if (s === undefined && sit[t].size > 0) {
          const c = db().prepare(`SELECT visit_id FROM qr_visits WHERE table_id = ? AND state = 'CHOOSING'`).pluck().get(t) as string | undefined;
          const same = c !== undefined && membersOf(db(), c).every((m) => sit[t].has(PARTY_OF[memberPhone.get(m.member_id)!]!)) && rnd() < 0.6;
          open(t, same ? c : undefined);
        } else did = false;
      } else if (action === 'order') {
        if (s !== undefined && sit[t].size > 0 && sameGroup(s)) note(order(s), s);
        else did = false;
      } else if (action === 'pay') {
        if (s !== undefined && (unbilled(s).length > 0 || corrections(s) !== undefined)) await pay(s);
        else did = false;
      } else if (action === 'clean') {
        if (s !== undefined && !busy(s)) await clean(t, s);
        else did = false;
      } else if (action === 'reopen') {
        const closed = s === undefined ? [] : (db().prepare(`SELECT bill_id FROM bills WHERE seating_id = ? AND state = 'closed' AND absorbed_into IS NULL ORDER BY bill_id`).pluck().all(s) as string[]);
        if (closed.length > 0) did = (await reopen(pick(closed))).status === 200;
        else did = false;
      } else if (action === 'move') {
        if (s !== undefined && busy(s) && tablesOf(s).length === 1 && seatingAt(other) === undefined && sit[other].size === 0 && (await move(t, s, other)).status === 200) {
          sit[other] = sit[t];
          sit[t] = new Set();
        } else did = false;
      } else if (action === 'merge') {
        const s2 = seatingAt(other);
        const reopened = (x: string) => db().prepare(`SELECT 1 FROM bills WHERE seating_id = ? AND state <> 'closed' AND reopen_count > 0`).get(x) !== undefined;
        if (s !== undefined && s2 !== undefined && s !== s2 && busy(s) && busy(s2) && sit.T4.size > 0 && sit.T5.size > 0 && !reopened(s) && !reopened(s2) && (await merge(t, s, other, s2)).status === 200) {
          const all = people(s);
          for (const o of unbilled(s)) orderedBy.set(o, new Set([...orderedBy.get(o)!, ...all]));
        } else did = false;
      }
      if (!did) continue;
      hub.clock.advance(1_000);
      path.push(`${action} ${t} p${phone}`);

      // the checks of docs/reviews/02q_visit_model.py, after every step
      for (const p of [0, 1, 2]) {
        const mine = PARTY_OF[p]!;
        const readable = new Set(visitsOf[p]!.filter((_, i) => memberOfToken(db(), tokens[p]![i]) !== undefined).flatMap((v) => billsOf(v))); // a token that left is dead (K-2)
        for (const b of readable) {
          const orders = db().prepare(`SELECT order_id FROM bill_orders WHERE bill_id = ?`).pluck().all(b) as string[];
          const foreign = orders.filter((o) => !orderedBy.get(o)!.has(mine));
          if (foreign.length > 0) throw new Error(`seed ${seed}: phone ${p} reads a foreign bill: ${path.join(' > ')}`);
        }
        const now = visitsOf[p]!.at(-1);
        for (const b of now === undefined ? [] : billsOf(now)) seen[p]!.add(b);
        for (const b of seen[p]!) if (!readable.has(b) && db().prepare('SELECT absorbed_into FROM bills WHERE bill_id = ?').pluck().get(b) === null) throw new Error(`seed ${seed}: phone ${p} lost its bill: ${path.join(' > ')}`);
      }
      // no fold was lost: the repair finds nothing to do
      const repairs = reconcileVisits(db(), hub.clock.branchNow());
      if (repairs.length > 0) throw new Error(`seed ${seed}: the repair ended ${JSON.stringify(repairs)}: ${path.join(' > ')}`);
    }
    expect(path.length).toBe(50);
  });
});
const memberPhone = new Map<string, number>();

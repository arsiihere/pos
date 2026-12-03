// ⚠️ 05 v1.0.46 DB-44 (lead ruling 2026-11-29, closes GAPS G-13): after a blind count raised the `shift_variance`
// request, the counter explains the difference — `ExplainDifference { shift_id, reason_code, note? }` appends
// `ShiftDifferenceExplained` (ids and the reason only; the note's text only in `bill_texts`, H3-5 / H16-7) — and the
// manager's card reads it back with `GET /queries/variance-reason?alert_id=` (the latest explanation and its note).
// Set-up as shift-close.int.test.ts: float Rs 5,000 + a Rs 2,500 cash sale → expected Rs 7,500; a count Rs 1,500 short
// is over the built-in Rs 100 threshold and raises the request.
import type { EventDraft, PosEvent } from '@pos/events';
import { aPaymentAdded } from '@pos/events/testing';
import { afterEach, describe, expect, it } from 'vitest';
import type { CommandDef } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { answer, drawerDevice, post, signIn, signInOn, STAFF, startBilling, type Reply, type Who } from './fixtures';

let hub: TestHub;
let counter: ReturnType<typeof statementCounter>;

const OWNER = 'S_OWNER';
const FLOAT = 500_000;
const SALE = 250_000;
const EXPECTED = 750_000;
/** Rs 1,500 short: over the built-in Rs 100 threshold */
const SHORT = EXPECTED - 150_000;

/** Notes a test sent: allowed only in `bill_texts` (never an event, a log or another table). */
const NOTES = new Set<string>();
const noteSecret = (s: string): string => (NOTES.add(s), s);

function leaks(): string[] {
  const found: string[] = [];
  const logs = hub.logs();
  const tables = hub.deps.db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).pluck().all() as string[];
  for (const note of NOTES) {
    if (logs.includes(note)) found.push('note in logs');
    for (const t of tables) {
      if (t === 'bill_texts') continue;
      if (JSON.stringify(hub.deps.db.prepare(`SELECT * FROM "${t}"`).all()).includes(note)) found.push(`note in table ${t}`);
    }
  }
  return found;
}

afterEach(async () => {
  const found = hub === undefined ? [] : leaks();
  NOTES.clear();
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
  expect(found).toEqual([]);
});

/** The handler statements of the last explain (the envelope and the append excluded). */
let handled: number | undefined;

function countHandler(path: string): void {
  const def = commandRegistry(hub.app).byPath(path) as CommandDef | undefined;
  if (def === undefined) return; // not registered: every call answers 404 (the failing-first state)
  const original = def.handle;
  def.handle = (ctx, payload, cmd) => {
    counter.reset();
    try {
      return original.call(def, ctx, payload, cmd);
    } finally {
      handled = counter.count;
    }
  };
}

interface Started {
  cashier: Who;
  manager: Who;
  owner: Who;
  waiter: Who;
  drawer: string;
}

let paymentSeq = 0;
/** A cash `in` PaymentAdded on `shift_id` (an in-test event; the `shifts` fold reads its payload only). */
function pay(shift_id: string, amount_minor: number): void {
  paymentSeq += 1;
  const built = aPaymentAdded();
  const payload = {
    ...(built.payload as Record<string, unknown>),
    payment_id: `PAY_${paymentSeq}`,
    bill_id: `BILL_${paymentSeq}`,
    split_no: 1,
    mode_id: 'cash',
    payment_class: 'cash',
    direction: 'in',
    amount_minor,
    tendered_minor: null,
    change_minor: null,
    has_reference: false,
    taken_by_staff_id: STAFF.cashier,
    shift_id,
  };
  hub.clock.advance(1_000);
  const draft: EventDraft = {
    stream_type: 'bill',
    stream_id: payload.bill_id,
    event_type: built.event_type,
    schema_version: built.schema_version,
    payload: payload as PosEvent['payload'],
    occurred_at: hub.clock.branchNow(),
    actor_id: STAFF.cashier,
    device_id: 'D_FIXTURE',
  };
  hub.deps.writer.run((tx) => tx.append([draft]));
}

async function openShift(who: Who, payload: Record<string, unknown>): Promise<string> {
  const r = await post(hub, who, 'open-shift', 'OpenShift', payload);
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r.result!.shift_id as string;
}

async function start(): Promise<Started> {
  hub = await startBilling();
  const kiosk = drawerDevice(hub, 'Counter kiosk');
  const cashier = signInOn(hub, STAFF.cashier, kiosk);
  const manager = signIn(hub, STAFF.manager);
  const owner = signIn(hub, OWNER);
  const waiter = signIn(hub, STAFF.orderTaker);
  const drawer = await openShift(cashier, { float_minor: FLOAT, as_drawer: true });
  pay(drawer, SALE);
  counter = statementCounter(hub.deps.db);
  handled = undefined;
  countHandler('explain-difference');
  return { cashier, manager, owner, waiter, drawer };
}

/** The count Rs 1,500 short: the shift closed, its variance request pending. */
// ⚠️ 05 v1.0.59 QA7-3 (R7-3): a count with a difference carries its reason_code (and its own optional note) — the count
// writes the first ShiftDifferenceExplained; ExplainDifference (an older build's shift) replaces it later
async function countShort(who: Who, shift_id: string, reason_code = 'change', note?: string): Promise<string> {
  const r = await post(hub, who, 'count-shift', 'CountShift', { shift_id, counted_minor: SHORT, reason_code, ...(note === undefined ? {} : { note }) });
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return (r.result!.sign_off as { alert_id: string }).alert_id;
}

const explain = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'explain-difference', 'ExplainDifference', payload);

async function reasonOf(who: Who, alert_id: string): Promise<{ status: number; body: string; data: Record<string, unknown>; error?: { code: string; details: Record<string, unknown> } }> {
  counter.reset();
  const res = await hub.app.inject({
    method: 'GET',
    url: `/queries/variance-reason?alert_id=${encodeURIComponent(alert_id)}`,
    headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken },
  });
  const body = res.json() as { data: Record<string, unknown>; error?: { code: string; details: Record<string, unknown> } };
  return { status: res.statusCode, body: res.body, data: body.data, ...(body.error === undefined ? {} : { error: body.error }) };
}

const allEvents = (): string => JSON.stringify(hub.deps.db.prepare('SELECT * FROM events').all());
const explained = (): Array<Record<string, unknown>> =>
  (hub.deps.db.prepare(`SELECT payload FROM events WHERE event_type = 'ShiftDifferenceExplained' ORDER BY seq`).pluck().all() as string[]).map(
    (p) => JSON.parse(p) as Record<string, unknown>,
  );
const textOf = (subject_id: string): unknown =>
  hub.deps.db.prepare(`SELECT text FROM bill_texts WHERE subject_id = ? AND field = 'note'`).pluck().get(subject_id);

// ================================================================================================= ExplainDifference

describe('[05 v1.0.46 DB-44] ExplainDifference — the counter explains a pending difference', () => {
  it('appends ShiftDifferenceExplained with the note id only (the text in bill_texts, in no event); the Manager reads the reason and the note', async () => {
    const { cashier, manager, drawer } = await start();
    const alert_id = await countShort(cashier, drawer);
    const note = noteSecret('paid the milk man 9f3a');

    const r = await explain(cashier, { shift_id: drawer, reason_code: 'petty', note });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.events.map((e) => e.event_type)).toEqual(['ShiftDifferenceExplained']);
    expect(r.events[0]).toMatchObject({ stream_type: 'shift', stream_id: drawer, actor_id: STAFF.cashier });
    const payload = r.events[0]!.payload as { note_id: string };
    expect(payload).toEqual({ shift_id: drawer, alert_id, reason_code: 'petty', note_id: expect.any(String), has_note: true });
    expect(textOf(payload.note_id)).toBe(note);
    expect(allEvents()).not.toContain(note);
    // the shift (1) + the note (1)
    expect(handled).toBe(2);

    const read = await reasonOf(manager, alert_id);
    expect(read.status, read.body).toBe(200);
    expect(read.data).toEqual({ alert_id, shift_id: drawer, reason_code: 'petty', note });
    // the request with its shift (1), the latest explanation (1), its note (1)
    expect(counter.count).toBeLessThanOrEqual(3);
  });

  it('without a note: note_id null, has_note false; 1 statement; the read returns note null', async () => {
    const { cashier, owner, drawer } = await start();
    const alert_id = await countShort(cashier, drawer);
    const r = await explain(cashier, { shift_id: drawer, reason_code: 'count_again' });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.events[0]!.payload).toEqual({ shift_id: drawer, alert_id, reason_code: 'count_again', note_id: null, has_note: false });
    expect(handled).toBe(1);
    const read = await reasonOf(owner, alert_id);
    expect(read.data).toEqual({ alert_id, shift_id: drawer, reason_code: 'count_again', note: null });
  });

  // ⚠️ 05 v1.0.59 QA7-3 (R7-3): the count writes its reason — before any ExplainDifference the read answers the count's
  // own reason and note (was: null)
  it('before any explanation the read answers the count\'s own reason and note (the counter may read too)', async () => {
    const { cashier, manager, drawer } = await start();
    const note = noteSecret('drawer note at the count 3e8b');
    const alert_id = await countShort(cashier, drawer, 'count_again', note);
    expect(explained()).toEqual([{ shift_id: drawer, alert_id, reason_code: 'count_again', note_id: expect.any(String), has_note: true }]);
    const read = await reasonOf(cashier, alert_id);
    expect(read.status, read.body).toBe(200);
    expect(read.data).toEqual({ alert_id, shift_id: drawer, reason_code: 'count_again', note });
    // without a note at the count: note null
    const m = await openShift(manager, { float_minor: FLOAT, as_drawer: false });
    const r = await post(hub, manager, 'count-shift', 'CountShift', { shift_id: m, counted_minor: FLOAT + 6_200, reason_code: 'unknown' });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const a2 = (r.result!.sign_off as { alert_id: string }).alert_id;
    expect((await reasonOf(manager, a2)).data).toEqual({ alert_id: a2, shift_id: m, reason_code: 'unknown', note: null });
  });

  it('a second explain replaces the first: the read takes the latest', async () => {
    const { cashier, manager, drawer } = await start();
    const alert_id = await countShort(cashier, drawer);
    const first = noteSecret('first guess 21aa');
    const second = noteSecret('card slip counted as cash 77be');
    expect((await explain(cashier, { shift_id: drawer, reason_code: 'unknown', note: first })).status).toBe(200);
    hub.clock.advance(1_000);
    expect((await explain(cashier, { shift_id: drawer, reason_code: 'card_as_cash', note: second })).status).toBe(200);
    // ⚠️ 05 v1.0.59 QA7-3 (R7-3): the count's own reason first ('change'), then the two explains
    expect(explained().map((p) => p.reason_code)).toEqual(['change', 'unknown', 'card_as_cash']);
    expect(allEvents()).not.toContain(first);
    expect(allEvents()).not.toContain(second);

    const read = await reasonOf(manager, alert_id);
    expect(read.data).toEqual({ alert_id, shift_id: drawer, reason_code: 'card_as_cash', note: second });
  });

  it('another person (not the counter) → 403 PERMISSION_DENIED, nothing written; the Manager too (the counter only)', async () => {
    const { cashier, manager, waiter, drawer } = await start();
    await countShort(cashier, drawer);
    const note = noteSecret('not mine 4c2e');
    const other = await explain(waiter, { shift_id: drawer, reason_code: 'change', note });
    expect(other.status).toBe(403);
    expect(other.error).toEqual({ code: 'PERMISSION_DENIED', details: { reason: 'not_counter' } });
    const mgr = await explain(manager, { shift_id: drawer, reason_code: 'change' });
    expect(mgr.status).toBe(403);
    expect(mgr.error?.code).toBe('PERMISSION_DENIED');
    // ⚠️ 05 v1.0.59 QA7-3 (R7-3): only the count's own reason is written
    expect(explained().map((p) => p.reason_code)).toEqual(['change']);
    expect(hub.deps.db.prepare('SELECT COUNT(*) FROM bill_texts WHERE text = ?').pluck().get(note)).toBe(0);
  });

  it('no pending difference → 400 VALIDATION_FAILED no_pending_difference: within the threshold, an open shift, and after the sign-off', async () => {
    const { cashier, manager, owner, drawer } = await start();
    // open (not counted yet)
    const open = await explain(cashier, { shift_id: drawer, reason_code: 'change' });
    expect(open.status).toBe(400);
    expect(open.error).toEqual({ code: 'VALIDATION_FAILED', details: { field: 'shift_id', issue: 'no_pending_difference' } });

    // within the threshold: no request
    const m = await openShift(manager, { float_minor: FLOAT, as_drawer: false });
    expect((await post(hub, manager, 'count-shift', 'CountShift', { shift_id: m, counted_minor: FLOAT })).status).toBe(200);
    const within = await explain(manager, { shift_id: m, reason_code: 'change' });
    expect(within.status).toBe(400);
    expect(within.error).toEqual({ code: 'VALIDATION_FAILED', details: { field: 'shift_id', issue: 'no_pending_difference' } });

    // signed off: no longer pending
    const alert_id = await countShort(cashier, drawer);
    expect((await answer(hub, owner, alert_id, 'approve')).status).toBe(200);
    const after = await explain(cashier, { shift_id: drawer, reason_code: 'change' });
    expect(after.status).toBe(400);
    expect(after.error?.details).toEqual({ field: 'shift_id', issue: 'no_pending_difference' });
    // ⚠️ 05 v1.0.59 QA7-3 (R7-3): only the count's own reason is written
    expect(explained().map((p) => p.reason_code)).toEqual(['change']);
  });

  it('an unknown shift → 404 SHIFT_NOT_FOUND; a bad reason or a note over 200 → 400', async () => {
    const { cashier, drawer } = await start();
    await countShort(cashier, drawer);
    const unknown = await explain(cashier, { shift_id: 'SH_NOPE', reason_code: 'change' });
    expect(unknown.status).toBe(404);
    expect(unknown.error?.code).toBe('SHIFT_NOT_FOUND');
    expect((await explain(cashier, { shift_id: drawer, reason_code: 'other' })).status).toBe(400);
    expect((await explain(cashier, { shift_id: drawer, reason_code: 'change', note: 'x'.repeat(201) })).status).toBe(400);
    expect((await explain(cashier, { shift_id: drawer, reason_code: 'change', note: 'x'.repeat(200) })).status).toBe(200);
  });
});

// ================================================================================================= the read

describe('[05 v1.0.46 DB-44] GET /queries/variance-reason — the manager card', () => {
  it('refused to a person without close-shift-for-others who is not the counter (403)', async () => {
    const { cashier, waiter, drawer } = await start();
    const alert_id = await countShort(cashier, drawer);
    await explain(cashier, { shift_id: drawer, reason_code: 'petty', note: noteSecret('hidden from others 0b9d') });
    const read = await reasonOf(waiter, alert_id);
    expect(read.status).toBe(403);
    expect(read.error?.code).toBe('PERMISSION_DENIED');
    expect(read.body).not.toContain('hidden from others');
  });

  it('an unknown alert → 404 ALERT_NOT_FOUND; no alert_id → 400', async () => {
    const { cashier, manager, drawer } = await start();
    await countShort(cashier, drawer);
    const read = await reasonOf(manager, 'AL_NOPE');
    expect(read.status).toBe(404);
    expect(read.error).toMatchObject({ code: 'ALERT_NOT_FOUND', details: { alert_id: 'AL_NOPE' } });
    const missing = await hub.app.inject({
      method: 'GET',
      url: '/queries/variance-reason',
      headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken },
    });
    expect(missing.statusCode).toBe(400);
  });
});

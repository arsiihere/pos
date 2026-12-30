import type { BranchConfig, EventDraft } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanName, freeName, shownName } from '../../src/guest/names';
import { endVisit, MAX_PHONES, memberOfToken, membersOf, renameMember, scan, seatVisit, shownOf, visitById, type ScanInput, type ScanResult } from '../../src/guest/visits';
import { cryptoSecrets } from '../../src/lib/secrets';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';

// 02q §3.2 V-1, V-1a, V-1b, V-2, V-10 (T-1, T-25 names): a scan at a FREE table, at one staff opened, at a dirty one.

const MIN = 60_000;
const table = (table_id: string, name: string, sort_order: number) => ({ table_id, name, seats: 4, sort_order, zone_id: null });
const CONFIG = (): BranchConfig =>
  aBranchConfig({ floors: [{ floor_id: 'F1', name: 'Ground', sort_order: 0, zones: [], tables: [table('T1', '1', 0), table('T2', '2', 1), table('T3', '3', 2)] }] } as unknown as Partial<BranchConfig>);
const CODE = { T1: 'AAAAAAAAAAA1', T2: 'AAAAAAAAAAA2', T3: 'AAAAAAAAAAA3', OLD: 'AAAAAAAAAAA9' } as const;

let hub: TestHub;
let units: Record<string, number>;
let lockedVisits: Set<string>;

const draft = (event_type: string, payload: Record<string, unknown>, stream_id = payload['table_id'] as string): EventDraft =>
  ({ stream_type: 'table', stream_id, event_type, schema_version: 1, payload, occurred_at: hub.clock.branchNow(), actor_id: 'S_MGR', device_id: 'D1' }) as EventDraft;
const append = (...drafts: EventDraft[]) => hub.deps.writer.run((tx) => void tx.append(drafts));
const db = () => hub.deps.db;

beforeEach(async () => {
  hub = await createTestHub();
  await seedDirectory(hub);
  swapBranchConfig({ config: CONFIG(), snapshotHash: 'h'.repeat(64), configVersion: 1, snapshotSchemaVersion: 4, appliedAt: 0 });
  units = {};
  lockedVisits = new Set();
  append(...(['T1', 'T2', 'T3'] as const).map((t) => draft('TableQrCodeSet', { table_id: t, code: CODE[t], by_staff_id: 'S_MGR' })));
});
afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

const tryScan = (input: ScanInput): ScanResult =>
  hub.deps.writer.run((tx) => scan({ ...tx, secrets: cryptoSecrets }, input, { unitsOf: (v) => units[v] ?? 0, locked: (v) => lockedVisits.has(v) })).result;
function joined(input: ScanInput): Extract<ScanResult, { visit_id: string }> & { token: string } {
  let r = tryScan(input);
  if (r.ask !== undefined && input.together !== undefined) r = tryScan({ ...input, asked: r.ask.visit_id });
  if (r.ask !== undefined) throw new Error('asked');
  return { ...r, token: r.token ?? input.token! };
}
const code = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    const { code: c, details } = e as { code: string; details: { reason?: string } };
    return details.reason === undefined ? c : `${c} ${details.reason}`;
  }
  return 'ok';
};
const seat = (table_id: string, seating_id: string, party_size: number | null = null) => append(draft('TableOpened', { table_id, seating_id, holder_staff_id: 'S_MGR', party_size }));
const visit = (id: string) => visitById(db(), id)!;
const dirty = (seating_id: string) => db().prepare(`UPDATE seatings SET state = 'NEEDS_CLEANING', bill_closed = 1 WHERE seating_id = ?`).run(seating_id);
const bill = (bill_id: string, seating_id: string, state: string) =>
  db().prepare(`INSERT INTO bills (bill_id, scope, seating_id, order_type, state, opened_at, prices_include_tax, rounding_json) VALUES (?, 'seating', ?, 'dine_in', ?, 1, 0, '{}')`).run(bill_id, seating_id, state);
/** what a paid bill leaves behind; only that the row is there matters here */
const invoice = (bill_id: string): void => {
  const cols = (db().pragma('table_info(invoices)') as Array<{ name: string; type: string; notnull: number }>).filter((c) => c.notnull === 1 || c.name === 'invoice_id');
  const value = (c: { name: string; type: string }) => (c.name === 'bill_id' ? bill_id : c.name === 'series' ? 'sale' : c.type === 'INTEGER' ? 0 : 'x');
  db().prepare(`INSERT INTO invoices (${cols.map((c) => c.name).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map(value));
};
const link = (bill_id: string, seating_id: string, party_no: number, closed: number | null) =>
  db().prepare('INSERT INTO qr_bills (bill_id, seating_id, party_no, first_closed_at, last_closed_at) VALUES (?, ?, ?, ?, ?)').run(bill_id, seating_id, party_no, closed, closed);

describe('02q V-1: which visit a scan joins', () => {
  it('an unknown code, a replaced code and a table that is no longer in the setup → QR_CODE_INVALID', () => {
    expect(code(() => tryScan({ code: 'ZZZZZZZZZZZZ' }))).toBe('QR_CODE_INVALID');
    append(draft('TableQrCodeSet', { table_id: 'T1', code: CODE.OLD, by_staff_id: 'S_MGR' }));
    expect(code(() => tryScan({ code: CODE.T1 }))).toBe('QR_CODE_INVALID');
    expect(code(() => tryScan({ code: CODE.OLD }))).toBe('ok');
    append(draft('TableQrCodeSet', { table_id: 'T9', code: 'AAAAAAAAAAA8', by_staff_id: 'S_MGR' }));
    expect(code(() => tryScan({ code: 'AAAAAAAAAAA8' }))).toBe('QR_CODE_INVALID');
  });

  it('a FREE table: a CHOOSING visit of the table; nobody is seated and no event is written (R1-4)', () => {
    const before = db().prepare('SELECT COUNT(*) FROM events').pluck().get();
    const a = joined({ code: CODE.T1, name: 'Ali', party_size: 3 });
    expect(visit(a.visit_id)).toMatchObject({ table_id: 'T1', state: 'CHOOSING', seating_id: null, party_no: null, party_size: 3 });
    expect(shownOf(db(), visit(a.visit_id))).toBe('open');
    expect(db().prepare('SELECT COUNT(*) FROM seatings').pluck().get()).toBe(0);
    expect(db().prepare('SELECT COUNT(*) FROM events').pluck().get()).toBe(before);
  });

  it('the token is random, and only its hash is stored', () => {
    const a = joined({ code: CODE.T1 });
    expect(a.token).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(db().prepare('SELECT * FROM qr_members').all())).not.toContain(a.token);
    expect(memberOfToken(db(), a.token)?.member_id).toBe(a.member_id);
    expect(memberOfToken(db(), `${a.token}0`)).toBeUndefined();
  });

  it('the same phone twice stays the same member, with its name and without a question (R1-5)', () => {
    const a = joined({ code: CODE.T1, name: 'Ali' });
    const again = tryScan({ code: CODE.T1, token: a.token, name: 'Someone' });
    expect(again).toMatchObject({ visit_id: a.visit_id, member_id: a.member_id, token: null, brings: null });
    expect(membersOf(db(), a.visit_id).map((m) => m.name)).toEqual(['Ali']);
  });

  it('a table staff opened: the party’s SEATED visit, one for all phones, no question (V-2)', () => {
    seat('T1', 'S1');
    const a = joined({ code: CODE.T1, name: 'Ali' });
    const b = joined({ code: CODE.T1, name: 'Sara' });
    expect(b.visit_id).toBe(a.visit_id);
    expect(visit(a.visit_id)).toMatchObject({ state: 'SEATED', seating_id: 'S1', party_no: 1, table_id: 'T1' });
  });

  it('a dirty table: a CHOOSING visit that may not send', () => {
    seat('T1', 'S1');
    dirty('S1');
    const a = joined({ code: CODE.T1 });
    expect(visit(a.visit_id).state).toBe('CHOOSING');
    expect(shownOf(db(), visit(a.visit_id))).toBe('being_cleaned');
  });

  it('a table open only by a reopened bill: the new phone does not join that party (K-7); its own phone does', () => {
    seat('T1', 'S1');
    const old = joined({ code: CODE.T1, name: 'Ali' });
    bill('B1', 'S1', 'open');
    link('B1', 'S1', 1, 5);
    const other = joined({ code: CODE.T1, name: 'Zara' });
    expect(visit(other.visit_id).state).toBe('CHOOSING');
    expect(shownOf(db(), visit(other.visit_id))).toBe('ask_staff');
    expect(joined({ code: CODE.T1, token: old.token }).visit_id).toBe(old.visit_id);
    expect(shownOf(db(), visit(old.visit_id))).toBe('open');
  });

  it('at most 50 phones', () => {
    seat('T1', 'S1');
    for (let i = 0; i < MAX_PHONES; i++) joined({ code: CODE.T1 });
    expect(code(() => tryScan({ code: CODE.T1 }))).toBe('QR_NOT_ALLOWED phones_full');
  });
});

describe('02q V-1a: "Are you together?"', () => {
  it('asks a new phone with the first one’s name and its cart, and makes no member yet', () => {
    const a = joined({ code: CODE.T1, name: 'Ali' });
    units[a.visit_id] = 3;
    expect(tryScan({ code: CODE.T1, name: 'Sara' })).toEqual({ ask: { visit_id: a.visit_id, name: 'Ali', items: 3 } });
    expect(membersOf(db(), a.visit_id)).toHaveLength(1);
  });

  it('yes → the same cart', () => {
    const a = joined({ code: CODE.T1, name: 'Ali' });
    expect(joined({ code: CODE.T1, name: 'Sara', together: true }).visit_id).toBe(a.visit_id);
  });

  it('[B-7, QA P2-5] staff seat them before the answer: No joins nothing and changes nothing; Yes joins the party', () => {
    const a = joined({ code: CODE.T1, name: 'Ali' });
    const asked = tryScan({ code: CODE.T1, name: 'Zara' }).ask!.visit_id;
    hub.deps.writer.run((tx) => {
      tx.append([draft('TableOpened', { table_id: 'T1', seating_id: 'S1', holder_staff_id: 'S_MGR', party_size: 2 })]);
      seatVisit(tx.db, a.visit_id, { seating_id: 'S1', primary_table_id: 'T1' });
    });
    expect(code(() => tryScan({ code: CODE.T1, name: 'Zara', together: false, asked }))).toBe('QR_NOT_ALLOWED ask_staff');
    expect(membersOf(db(), a.visit_id).map((m) => m.name)).toEqual(['Ali']);
    expect(visit(a.visit_id).state).toBe('SEATED');
    expect(db().prepare('SELECT COUNT(*) FROM qr_visits').pluck().get()).toBe(1);
    expect(tryScan({ code: CODE.T1, name: 'Sara', together: true, asked })).toMatchObject({ visit_id: a.visit_id });
    // an answer about another visit is no answer: an open table asks nobody (V-1)
    expect(tryScan({ code: CODE.T1, name: 'Omar', together: false, asked: 'V_OTHER' })).toMatchObject({ visit_id: a.visit_id });
    expect(tryScan({ code: CODE.T1, name: 'Hina' })).toMatchObject({ visit_id: a.visit_id });
  });

  it('no → the first visit ends and the new phone gets its own', () => {
    const a = joined({ code: CODE.T1, name: 'Ali' });
    const b = joined({ code: CODE.T1, name: 'Zara', together: false });
    expect(b).toMatchObject({ ended: a.visit_id });
    expect(b.visit_id).not.toBe(a.visit_id);
    expect(visit(a.visit_id)).toMatchObject({ state: 'ENDED', end_reason: 'not_together' });
    expect(shownOf(db(), visit(a.visit_id))).toBe('ended');
  });

  it('an answer about a visit that is over is asked again: a family that came meanwhile is neither joined nor thrown out (B-5)', () => {
    const a = joined({ code: CODE.T1, name: 'Ali' });
    endVisit(db(), a.visit_id, 'timeout', hub.clock.branchNow());
    const z = joined({ code: CODE.T1, name: 'Zara' });
    for (const together of [true, false]) expect(tryScan({ code: CODE.T1, name: 'Omar', together, asked: a.visit_id })).toEqual({ ask: { visit_id: z.visit_id, name: 'Zara', items: 0 } });
    expect(visit(z.visit_id).state).toBe('CHOOSING');
    expect(membersOf(db(), z.visit_id)).toHaveLength(1);
  });

  it('while a send of that visit is in its 5 s the answer waits', () => {
    const a = joined({ code: CODE.T1, name: 'Ali' });
    lockedVisits.add(a.visit_id);
    expect(code(() => tryScan({ code: CODE.T1, together: false }))).toBe('QR_NOT_ALLOWED cart_locked');
    expect(visit(a.visit_id).state).toBe('CHOOSING');
  });
});

describe('02q V-1: a join whose answer was lost (B-5)', () => {
  const NEW = 'ab'.repeat(32);
  it('the same new_token again is the same phone: no question, nobody new', () => {
    const a = joined({ code: CODE.T1, name: 'Ali', new_token: NEW });
    expect(a.token).toBe(NEW);
    expect(joined({ code: CODE.T1, name: 'Ali', new_token: NEW })).toMatchObject({ visit_id: a.visit_id, member_id: a.member_id, token: NEW });
    expect(membersOf(db(), a.visit_id)).toHaveLength(1);
  });

  it('also after a move from another table, whose token is dead by then', () => {
    const a = joined({ code: CODE.T1, name: 'Ali' });
    const b = joined({ code: CODE.T2, token: a.token, new_token: NEW });
    expect(joined({ code: CODE.T2, token: a.token, new_token: NEW })).toMatchObject({ visit_id: b.visit_id, member_id: b.member_id, brings: null });
  });

  it('that visit ended before the second try: a new one, with another token', () => {
    const a = joined({ code: CODE.T1, new_token: NEW });
    endVisit(db(), a.visit_id, 'timeout', hub.clock.branchNow());
    const b = joined({ code: CODE.T1, new_token: NEW });
    expect(b.visit_id).not.toBe(a.visit_id);
    expect(b.token).not.toBe(NEW);
  });
});

describe('02q V-1b: what comes along', () => {
  it('the last phone leaves a table: the next guests get a visit of their own, not its number of people (B-5)', () => {
    const a = joined({ code: CODE.T1, name: 'Ali', party_size: 9 });
    joined({ code: CODE.T2, token: a.token });
    const z = joined({ code: CODE.T1, name: 'Zara' });
    expect(z.visit_id).not.toBe(a.visit_id);
    expect(visit(z.visit_id).party_size).toBeNull();
    expect(visit(a.visit_id).state).toBe('ENDED');
  });

  it('to another table: the phone’s own lines come, and its old token is dead (K-2)', () => {
    const a = joined({ code: CODE.T1, name: 'Ali' });
    const b = joined({ code: CODE.T2, token: a.token });
    expect(b.brings).toEqual({ visit_id: a.visit_id, member_id: a.member_id });
    expect(b.token).not.toBe(a.token);
    expect(membersOf(db(), b.visit_id).map((m) => m.name)).toEqual(['Ali']); // the name too
    expect(memberOfToken(db(), a.token)).toBeUndefined();
    expect(membersOf(db(), a.visit_id)).toHaveLength(0);
    // the next guests at T1 are not asked about a phone that left, and start anew (B-5)
    expect(joined({ code: CODE.T1, name: 'Zara' }).visit_id).not.toBe(a.visit_id);
  });

  it('from a visit that ended unpaid: for 15 minutes', () => {
    const a = joined({ code: CODE.T1 });
    hub.deps.writer.run((tx) => endVisit(tx.db, a.visit_id, 'timeout', tx.clock.branchNow()));
    hub.clock.advance(15 * MIN);
    expect(joined({ code: CODE.T1, token: a.token }).brings).toEqual({ visit_id: a.visit_id, member_id: a.member_id });
    const b = joined({ code: CODE.T2 });
    hub.deps.writer.run((tx) => endVisit(tx.db, b.visit_id, 'timeout', tx.clock.branchNow()));
    hub.clock.advance(15 * MIN + 1);
    expect(joined({ code: CODE.T2, token: b.token }).brings).toBeNull();
  });

  it('from a paid visit nothing comes; from a SEATED one a phone does not leave by scanning elsewhere', () => {
    seat('T1', 'S1');
    const a = joined({ code: CODE.T1 });
    expect(joined({ code: CODE.T2, token: a.token }).brings).toBeNull();
    expect(memberOfToken(db(), a.token)).toBeDefined();
    bill('B1', 'S1', 'closed');
    link('B1', 'S1', 1, 5);
    invoice('B1');
    hub.deps.writer.run((tx) => endVisit(tx.db, a.visit_id, 'cleaned', tx.clock.branchNow()));
    expect(joined({ code: CODE.T3, token: a.token }).brings).toBeNull();
  });

  it('a bill that was closed empty was never paid: the lines come (K-8, B-5)', () => {
    seat('T1', 'S1');
    const a = joined({ code: CODE.T1 });
    bill('B1', 'S1', 'closed');
    link('B1', 'S1', 1, 5);
    hub.deps.writer.run((tx) => endVisit(tx.db, a.visit_id, 'cleaned', tx.clock.branchNow()));
    expect(joined({ code: CODE.T3, token: a.token }).brings).toEqual({ visit_id: a.visit_id, member_id: a.member_id });
  });
});

describe('02q §3.2: what a visit may do now', () => {
  it('paid, removed, another party’s bill, paused', () => {
    seat('T1', 'S1');
    const a = joined({ code: CODE.T1 });
    const now = () => shownOf(db(), visit(a.visit_id));
    expect(now()).toBe('open');
    bill('B1', 'S1', 'open');
    expect(now()).toBe('open'); // stored, not linked yet: the present party's
    link('B1', 'S1', 1, null);
    expect(now()).toBe('open');
    db().prepare(`UPDATE bills SET state = 'closed'`).run();
    expect(now()).toBe('removed'); // closed without an invoice (K-8)
    db().prepare(`UPDATE bills SET state = 'open', reopen_mode = 'corrections'`).run();
    expect(now()).toBe('ask_staff'); // a new order would open a second bill
    db().prepare(`UPDATE bills SET reopen_mode = NULL`).run();
    db().prepare('DELETE FROM qr_bills').run();
    link('B1', 'S1', 7, null);
    db().prepare(`UPDATE bills SET state = 'open'`).run();
    expect(now()).toBe('ask_staff');
    db().prepare('DELETE FROM bills').run();
    db().prepare(`INSERT INTO qr_pauses (table_id, by_staff_id, paused_at) VALUES ('T1', 'S_MGR', 1)`).run();
    expect(now()).toBe('paused');
  });
});

describe('02q V-10: names and party size', () => {
  it.each([
    [undefined, null],
    ['', null],
    ['  \u0007\n ', null],
    [' Ali\u202e  Khan ', 'Ali Khan'],
    ['علی', 'علی'],
    ['x'.repeat(30), 'x'.repeat(20)],
    ['😀'.repeat(21), '😀'.repeat(20)],
  ])('%j → %j', (raw, want) => expect(cleanName(raw)).toBe(want));

  it('a second Ali is "Ali 2", a third "Ali 3"; a long name keeps its number', () => {
    expect(freeName('ali', ['Ali'])).toBe('ali 2');
    expect(freeName('Ali', ['Ali', 'Ali 2'])).toBe('Ali 3');
    expect(freeName('x'.repeat(20), ['x'.repeat(20)])).toBe(`${'x'.repeat(18)} 2`);
    expect(shownName({ name: null, n: 4 })).toBe('Guest 4');
  });

  it('a new name is free of the others, never of its own', () => {
    seat('T1', 'S1');
    const a = joined({ code: CODE.T1, name: 'Ali' });
    const b = joined({ code: CODE.T1, name: 'Sara' });
    expect(renameMember(db(), memberOfToken(db(), b.token)!, 'Ali')).toBe('Ali 2');
    expect(renameMember(db(), memberOfToken(db(), a.token)!, 'ALI')).toBe('ALI');
  });

  it('party size: from the first phone only, once, and never over the staff’s number (R1-3)', () => {
    const a = joined({ code: CODE.T1 });
    joined({ code: CODE.T1, together: true, party_size: 9 });
    expect(visit(a.visit_id).party_size).toBeNull();
    seat('T2', 'S2', 4);
    expect(visit(joined({ code: CODE.T2, party_size: 2 }).visit_id).party_size).toBeNull();
  });
});

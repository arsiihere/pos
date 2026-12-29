// 14 v0.3 §3.2, §5: the projection of the suppliers' pages (tests T-1, T-7, T-8, T-9). Names and amounts are invented.
import { balanceOf, settleBills, statementRows } from '@pos/domain';
import { GoodsReceived, InventoryEntryReversed, payloadSchema, ReceiptPriced, type PosEvent } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { suppliersProjection, SUPPLIERS_TABLES } from '../../src/suppliers/projection';
import { linesOf } from '../../src/suppliers/reads';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { openDay, startVoids } from '../voids/fixtures';

let hub: TestHub;
let day: { id: string; date: string };
let n = 0;

beforeEach(async () => {
  hub = await startVoids();
  await openDay(hub);
  day = hub.deps.db.prepare(`SELECT event_id AS id, json_extract(payload, '$.business_date') AS date FROM events WHERE event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1`).get() as typeof day;
});
afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

const db = () => hub.deps.db;
type Draft = { stream_type: 'supplier' | 'inventory' | 'hub' | 'purchase'; stream_id: string; event_type: string; payload: object; schema_version?: number };
function write(...drafts: Draft[]): PosEvent[] {
  hub.clock.advance(1_000);
  return hub.deps.writer.run((tx) => tx.append(drafts.map((d) => ({ ...d, schema_version: d.schema_version ?? 1, payload: payloadSchema(d.event_type, d.schema_version ?? 1).parse(d.payload) as PosEvent['payload'], occurred_at: hub.clock.branchNow(), actor_id: 'S_MGR', device_id: 'D1' })))).appended;
}
const sup = (event_type: string, payload: Record<string, unknown>): Draft => ({ stream_type: 'supplier', stream_id: String(payload.supplier_id), event_type, payload });
const id = () => `X${(n += 1)}`;

type Amounts = Array<number | null>;
const grn = (amounts: Amounts, o: { supplier?: string | null | undefined; settle?: string; total?: number; replaces?: string } = {}): Draft => ({
  stream_type: 'inventory',
  stream_id: `grn:${id()}`,
  event_type: 'GoodsReceived',
  payload: GoodsReceived.payload.parse({
    grn_id: `G${n}`, business_day_id: day.id, business_date: day.date, mode: 'quick_receive',
    ...('supplier' in o ? (o.supplier === undefined ? {} : { supplier_id: o.supplier }) : { supplier_id: 'A' }),
    ...(o.settle === undefined ? {} : { settle: o.settle }),
    ...(o.total === undefined ? {} : { bill_total_minor: String(o.total) }),
    ...(o.replaces === undefined ? {} : { replaces_event_id: o.replaces }),
    lines: amounts.map((a, i) => ({ line_no: i + 1, stock_item_id: `SI_${i}`, stock_unit: 'g', unit_name: 'g', qty_num: 10, qty_den: 1, conv_num: 1, conv_den: 1, qty_stock_units: 10, ...(a === null ? {} : { price_total_minor: String(a) }) })),
  }),
});
const price = (receipt: PosEvent, lines: Array<[number, number | null]>, total?: number | null): Draft => ({
  stream_type: 'inventory', stream_id: receipt.stream_id, event_type: 'ReceiptPriced',
  payload: ReceiptPriced.payload.parse({ receipt_event_id: receipt.event_id, business_day_id: day.id, business_date: day.date, lines: lines.map(([line_no, a]) => ({ line_no, stock_item_id: `SI_${line_no - 1}`, price_total_minor: a === null ? null : String(a) })), ...(total === undefined ? {} : { bill_total_minor: total === null ? null : String(total) }) }),
});
const reverse = (receipt: PosEvent, replaced = false): Draft => ({
  stream_type: 'inventory', stream_id: receipt.stream_id, event_type: 'InventoryEntryReversed',
  payload: InventoryEntryReversed.payload.parse({ reversed_event_id: receipt.event_id, reversed_event_type: 'GoodsReceived', business_day_id: day.id, business_date: day.date, note: 'wrong', ...(replaced ? { replaced: true } : {}) }),
});
const paid = (supplier_id: string, amount_minor: number, o: Record<string, unknown> = {}) =>
  sup('SupplierPaid', { entry_id: id(), supplier_id, source: 'owner', amount_minor, date: day.date, bill_ids: [], shift_id: null, requester_staff_id: 'S_MGR', approver_staff_id: null, alert_id: null, corrects_entry_id: null, ...o });
const reduced = (supplier_id: string, bill_id: string, amount_minor: number, reason = 'sent_back') => sup('SupplierBillReduced', { entry_id: id(), supplier_id, bill_id, amount_minor, reason, date: day.date });
const undone = (supplier_id: string, undone_entry_id: string) => sup('SupplierEntryUndone', { entry_id: id(), supplier_id, undone_entry_id, shift_id: null });
const join = (parts: Array<[string, number]>, o: Record<string, unknown> = {}): Draft => {
  const join_id = id();
  return { stream_type: 'purchase', stream_id: join_id, event_type: 'PettyCashJoined', payload: { join_id, entry_id: 'PC1', entry_date: '2025-12-02', spent_minor: 1_000_000, parts: parts.map(([bill_id, amount_minor]) => ({ bill_id, amount_minor })), rest_other_minor: 0, ...o } };
};
const unjoin = (j: Draft): Draft => ({ stream_type: 'purchase', stream_id: j.stream_id, event_type: 'PettyCashUnjoined', payload: { join_id: j.stream_id, entry_id: id() } });
const entryOf = (d: Draft) => (d.payload as { entry_id: string }).entry_id;

const page = (s: string) => linesOf(db(), s).map((l) => [l.kind, l.debt_minor]);
const balance = (s: string) => balanceOf(linesOf(db(), s));
const snapshot = () => Object.fromEntries(SUPPLIERS_TABLES.map((t) => [t, db().prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()]));
/** `reset` + every event again gives the same tables. */
function expectSameAfterRebuild(): void {
  const live = snapshot();
  const p = suppliersProjection();
  p.reset!(db());
  const events = db().prepare('SELECT * FROM events ORDER BY seq').all() as Array<PosEvent & { payload: unknown }>;
  for (const e of events) if (p.eventTypes.includes(e.event_type)) p.apply(db(), { ...e, payload: JSON.parse(e.payload as unknown as string) as PosEvent['payload'] }, 'catchup');
  expect(snapshot()).toEqual(live);
}

describe('deliveries on a supplier\'s page', () => {
  it('[P-9] the amount is the paper\'s total, else the lines, else to follow; written later it is one line', () => {
    write(grn([1_000, 2_000], { total: 2_900 }), grn([1_000, 2_000]));
    const [late] = write(grn([500, null]));
    expect(page('A')).toEqual([['delivery', 2_900], ['delivery', 3_000], ['delivery', 0]]);
    expect(linesOf(db(), 'A')[2]!.amount_minor).toBeNull();
    write(price(late!, [[2, 700]]));
    expect(page('A').at(-1)).toEqual(['amount_written', 1_200]);
    write(price(late!, [], 1_150));
    expect(page('A').at(-1)).toEqual(['amount_changed', -50]);
    write(price(late!, [[2, null]], null));
    expect(page('A').at(-1)).toEqual(['amount_changed', -1_150]);
    expect(balance('A')).toBe(5_900);
    expectSameAfterRebuild();
  });

  it('[P-10] a correction is one bill and one line; an undone delivery leaves its payment as an advance', () => {
    const [a] = write(grn([22_000]));
    write(paid('A', 22_000, { bill_ids: [a!.event_id] }));
    const [, b] = write(reverse(a!, true), grn([20_900], { replaces: a!.event_id }));
    expect(page('A')).toEqual([['delivery', 22_000], ['paid', -22_000], ['amount_changed', -1_100]]);
    expect(settleBills(linesOf(db(), 'A'))).toMatchObject({ advance_minor: 1_100, bills: [{ bill_id: a!.event_id, state: 'paid' }] });
    write(reverse(b!));
    expect(page('A').at(-1)).toEqual(['undone', -20_900]);
    expect(settleBills(linesOf(db(), 'A'))).toMatchObject({ advance_minor: 22_000, bills: [{ state: 'gone' }] });
    expectSameAfterRebuild();
  });

  it('[P-10, P-17] another supplier: what stands moves; a correction after it stays with the new one', () => {
    const [a] = write(grn([10_000]));
    write(reduced('A', a!.event_id, 2_000));
    write(sup('DeliverySupplierChanged', { entry_id: id(), bill_id: a!.event_id, from_supplier_id: 'A', supplier_id: 'B', settle: null }));
    expect([balance('A'), balance('B')]).toEqual([0, 8_000]);
    const [, b] = write(reverse(a!, true), grn([9_000], { supplier: 'B', replaces: a!.event_id }));
    expect([balance('A'), balance('B')]).toEqual([0, 7_000]);
    // corrected to 9,500 and to a third supplier in one step
    write(reverse(b!, true), grn([9_500], { supplier: 'C', replaces: b!.event_id }));
    expect(page('B').slice(-2)).toEqual([['amount_changed', 500], ['moved_out', -7_500]]);
    expect(page('C')).toEqual([['moved_in', 7_500]]);
    expect(settleBills(linesOf(db(), 'C')).bills).toEqual([{ bill_id: a!.event_id, date: day.date, amount_minor: 7_500, open_minor: 7_500, state: 'open' }]);
    expectSameAfterRebuild();
  });

  it('[P-9] reduced by 2,000, the amount taken away: 0; written again: 8,000; the undone reduction gives 10,000', () => {
    const [a] = write(grn([10_000]));
    const r = reduced('A', a!.event_id, 2_000);
    write(r);
    write(price(a!, [[1, null]]));
    expect(balance('A')).toBe(0);
    write(price(a!, [[1, 10_000]]));
    expect(balance('A')).toBe(8_000);
    write(undone('A', entryOf(r)));
    expect(page('A').at(-1)).toEqual(['undone', 2_000]);
    expect(balance('A')).toBe(10_000);
    expectSameAfterRebuild();
  });

  it('[P-7b] already paid from petty cash: to follow, 2,600, corrected 2,400, undone: 0 at every step', () => {
    const [a] = write(grn([null], { settle: 'petty_cash' }));
    write(price(a!, [[1, 2_600]]));
    const [, b] = write(reverse(a!, true), grn([2_400], { settle: 'petty_cash', replaces: a!.event_id }));
    write(reverse(b!));
    expect(linesOf(db(), 'A').map((l) => [l.kind, l.debt_minor, l.amount_minor])).toEqual([['delivery', 0, null], ['amount_written', 0, 2_600], ['amount_changed', 0, 2_400], ['undone', 0, 2_400]]);
    expectSameAfterRebuild();
  });

  it('[P-18, I-1] from before the list: on no page, nor its correction; without a supplier: known, and given one later', () => {
    const [old] = write(grn([5_000], { supplier: undefined }));
    write(reverse(old!, true), grn([4_000], { supplier: 'A', replaces: old!.event_id }));
    const [none] = write(grn([5_000], { supplier: null }));
    expect(db().prepare('SELECT bill_id, supplier_id FROM supplier_bills ORDER BY seq').all()).toEqual([{ bill_id: expect.any(String), supplier_id: 'A' }, { bill_id: none!.event_id, supplier_id: null }]);
    write(sup('DeliverySupplierChanged', { entry_id: id(), bill_id: none!.event_id, from_supplier_id: null, supplier_id: 'B', settle: 'petty_cash' }));
    expect(page('B')).toEqual([['delivery', 0]]);
    expectSameAfterRebuild();
  });
});

describe('joined to petty cash [15 v0.3 O-31 to O-34]', () => {
  const lines = (s: string) => linesOf(db(), s).map((l) => [l.kind, l.debt_minor, l.amount_minor]);
  it('[T-17] 10,000 less 4,000 is 6,000; undone, it is 10,000 again; a second undo of nothing', () => {
    const [a] = write(grn([10_000]));
    const j = join([[a!.event_id, 4_000]]);
    write(j);
    expect(lines('A')).toEqual([['delivery', 10_000, 10_000], ['petty', -4_000, 6_000]]);
    expect(balance('A')).toBe(6_000);
    write(unjoin(j));
    expect(lines('A').at(-1)).toEqual(['undone', 4_000, 10_000]);
    expect(linesOf(db(), 'A').at(-1)).toMatchObject({ undoes_entry_id: j.stream_id, undoes_kind: 'petty', date: linesOf(db(), 'A')[1]!.date });
    expectSameAfterRebuild();
  });

  it('[O-32] its date is the later of the entry\'s and the bill\'s, its undo the same', () => {
    const [a] = write(grn([10_000]));
    const late = join([[a!.event_id, 100]], { entry_date: '2099-01-01' });
    const early = join([[a!.event_id, 100]], { entry_date: '2020-01-01' });
    write(late, early, unjoin(late), unjoin(early));
    expect(linesOf(db(), 'A').slice(1).map((l) => l.date)).toEqual(['2099-01-01', day.date, '2099-01-01', day.date]);
  });

  it('[O-32, T-15] it moves with the bill, goes with it, and a correction below it is not refused', () => {
    const [a] = write(grn([10_000]));
    const j = join([[a!.event_id, 4_000]]);
    write(j);
    write(sup('DeliverySupplierChanged', { entry_id: id(), bill_id: a!.event_id, from_supplier_id: 'A', supplier_id: 'B', settle: null }));
    expect([balance('A'), balance('B')]).toEqual([0, 6_000]);
    const [, b] = write(reverse(a!, true), grn([3_800], { supplier: 'B', replaces: a!.event_id }));
    expect(balance('B')).toBe(-200); // 200 more joined than the bill: their money, as with a reduction
    write(price(b!, [[1, null]]));
    expect(balance('B')).toBe(0);
    write(price(b!, [[1, 10_000]]));
    expect(balance('B')).toBe(6_000);
    write(reverse(b!));
    expect(balance('B')).toBe(0);
    const before = linesOf(db(), 'B').length;
    write(unjoin(j));
    expect(linesOf(db(), 'B')).toHaveLength(before); // the bill is gone: no line more
    expectSameAfterRebuild();
  });

  it('[O-32] without a supplier it is on no page; given one later the bill comes less the joined part', () => {
    const [a] = write(grn([2_600], { supplier: null }));
    const j = join([[a!.event_id, 1_000]]);
    write(j);
    expect(db().prepare('SELECT COUNT(*) FROM supplier_lines').pluck().get()).toBe(0);
    write(sup('DeliverySupplierChanged', { entry_id: id(), bill_id: a!.event_id, from_supplier_id: null, supplier_id: 'A', settle: 'later' }));
    expect(balance('A')).toBe(1_600);
    write(unjoin(j));
    expect(balance('A')).toBe(2_600);
    expectSameAfterRebuild();
  });

  it('[O-32, O-34] "already paid" weighs 0 with a join; turned into "later" it owes the rest, and it is no move', () => {
    const [a] = write(grn([10_000], { settle: 'petty_cash' }));
    const j = join([[a!.event_id, 4_000]]);
    write(j);
    expect(lines('A')).toEqual([['delivery', 0, 10_000], ['petty', 0, 10_000]]);
    write(sup('DeliverySupplierChanged', { entry_id: id(), bill_id: a!.event_id, from_supplier_id: 'A', supplier_id: 'A', settle: 'later' }));
    expect(lines('A').at(-1)).toEqual(['amount_written', 6_000, 6_000]);
    expect(db().prepare('SELECT moved, settle FROM supplier_bills').get()).toEqual({ moved: 0, settle: 'later' });
    write(unjoin(j));
    expect(balance('A')).toBe(10_000);
    expectSameAfterRebuild();
  });
});

describe('the other entries', () => {
  it('[P-13, P-30] an opening is undone whole, its bills and its advance; a bill takes its reductions with it', () => {
    const open = sup('SupplierOpeningEntered', { entry_id: id(), supplier_id: 'A', date: day.date, bills: [{ bill_id: 'O1', date: '2025-12-01', amount_minor: 20_000 }, { bill_id: 'O2', date: '2025-12-09', amount_minor: 5_000 }], advance_minor: 1_000 });
    write(open);
    write(reduced('A', 'O1', 3_000, 'let_off'));
    expect(balance('A')).toBe(21_000);
    write(undone('A', entryOf(open)));
    expect(page('A').slice(-3)).toEqual([['undone', -17_000], ['undone', -5_000], ['undone', 1_000]]);
    expect(balance('A')).toBe(0);
    expect(settleBills(linesOf(db(), 'A')).bills.every((b) => b.state === 'gone')).toBe(true);
    expectSameAfterRebuild();
  });

  it('[P-46] a line written between two days belongs to the next one; one written in a day to that day', () => {
    write(sup('SupplierBillAdded', { entry_id: 'B1', supplier_id: 'A', date: day.date, amount_minor: 1_000 }));
    const opened = JSON.parse(db().prepare('SELECT payload FROM events WHERE event_id = ?').pluck().get(day.id) as string) as object;
    const hubStream = db().prepare(`SELECT stream_id FROM events WHERE event_id = ?`).pluck().get(day.id) as string;
    write({ stream_type: 'hub', stream_id: hubStream, event_type: 'BusinessDayClosed', payload: {} });
    write(paid('A', 400));
    expect(linesOf(db(), 'A').map((l) => l.business_day_id)).toEqual([day.id, null]);
    const [next] = write({ stream_type: 'hub', stream_id: hubStream, event_type: 'BusinessDayOpened', schema_version: 2, payload: opened });
    expect(linesOf(db(), 'A').map((l) => l.business_day_id)).toEqual([day.id, next!.event_id]);
    expectSameAfterRebuild();
  });

  it('[T-1, T-3; 15 T-17] random histories, joins too: open less advance = the sum of the lines, live = rebuilt, the statement ends at the balance', () => {
    let seed = 11;
    const rnd = (max: number) => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) % max;
    const some = <T>(list: T[]): T => list[rnd(list.length)]!;
    const receipts = new Map<string, PosEvent>(); // by bill id, as it stands
    const known = () => db().prepare('SELECT * FROM supplier_bills WHERE gone = 0').all() as Array<{ bill_id: string; supplier_id: string; kind: string; amount_minor: number | null; reduced_minor: number; petty_minor: number; settle: string }>;
    const joins: Draft[] = [];
    for (let i = 0; i < 260; i += 1) {
      const s = some(['A', 'B', 'C']);
      const bills = known();
      const b = bills.length === 0 ? undefined : some(bills);
      const receipt = b === undefined ? undefined : receipts.get(b.bill_id);
      const what = rnd(13);
      if (what < 2 || b === undefined) {
        const [e] = write(grn([1 + rnd(9_000), rnd(4) === 0 ? null : 1 + rnd(9_000)], { supplier: s, ...(rnd(6) === 0 ? { settle: 'petty_cash' } : {}) }));
        receipts.set(e!.event_id, e!);
      } else if (what === 2) write(sup('SupplierBillAdded', { entry_id: id(), supplier_id: s, date: '2025-12-03', amount_minor: 1 + rnd(9_000) }));
      else if (what === 3) write(paid(s, 1 + rnd(14_000), rnd(2) === 0 || b.supplier_id !== s ? {} : { bill_ids: [b.bill_id] }));
      else if (what === 4 && receipt !== undefined) write(price(receipt, [[2, rnd(3) === 0 ? null : 1 + rnd(9_000)]]));
      else if (what === 5 && receipt !== undefined) {
        const [, e] = write(reverse(receipt, true), grn([1 + rnd(9_000), 1 + rnd(9_000)], { supplier: rnd(3) === 0 ? s : b.supplier_id, replaces: receipt.event_id, ...(b.settle === 'petty_cash' ? { settle: 'petty_cash' } : {}) }));
        receipts.set(b.bill_id, e!);
      } else if (what === 6 && receipt !== undefined && rnd(2) === 0) {
        write(reverse(receipt));
        receipts.delete(b.bill_id);
      } else if (what === 7 && b.amount_minor !== null && b.settle !== 'petty_cash' && b.amount_minor > b.reduced_minor) write(reduced(b.supplier_id, b.bill_id, 1 + rnd(b.amount_minor - b.reduced_minor)));
      else if (what === 8) write(sup('SupplierMoneyBack', { entry_id: id(), supplier_id: s, source: 'owner', amount_minor: 1 + rnd(4_000), date: day.date, shift_id: null, requester_staff_id: 'S_MGR', approver_staff_id: null, alert_id: null }));
      else if (what === 9) {
        const lines = linesOf(db(), s);
        const free = lines.filter((l) => ['paid', 'money_back', 'bill'].includes(l.kind) && !lines.some((u) => u.undoes_entry_id === l.entry_id));
        if (free.length > 0) write(undone(s, some(free).entry_id));
      }
      else if (what > 9 && what < 12 && b.kind === 'delivery' && b.amount_minor !== null) {
        const room = b.amount_minor - b.reduced_minor - b.petty_minor;
        if (room > 0) {
          const j = join([[b.bill_id, 1 + rnd(room)]], { entry_date: some(['2025-12-01', day.date]) });
          write(j);
          joins.push(j);
        }
      } else if (what === 12 && joins.length > 0) write(unjoin(joins.splice(rnd(joins.length), 1)[0]!));
      for (const x of ['A', 'B', 'C']) {
        const lines = linesOf(db(), x);
        const settled = settleBills(lines);
        expect(settled.bills.reduce((sum, l) => sum + l.open_minor, 0) - settled.advance_minor, `step ${i}`).toBe(balanceOf(lines));
      }
    }
    for (const x of ['A', 'B', 'C']) expect(statementRows(linesOf(db(), x), '2025-12-02', '2099-01-01').after_minor).toBe(balance(x));
    expectSameAfterRebuild();
  });
});

it('[P-14, KR-8] a delivery from before the list of suppliers keeps its place when it is corrected onto a page', () => {
  const [old] = write(grn([700], { supplier: undefined }));
  const [open] = write(sup('SupplierOpeningEntered', { entry_id: id(), supplier_id: 'A', date: day.date, bills: [], advance_minor: 1 }));
  write(reverse(old!, true), grn([700], { supplier: 'B', replaces: old!.event_id }));
  expect(db().prepare("SELECT seq FROM supplier_bills WHERE supplier_id = 'B'").pluck().get()).toBe(old!.seq);
  expect(old!.seq).toBeLessThan(open!.seq);
  expectSameAfterRebuild();
});

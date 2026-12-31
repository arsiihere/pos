import { buildLineDetails } from '../../src/kds/details';
import { renderText, type Doc } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import type { BranchConfig, PosEvent } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { encodeDoc } from '../../src/print/escpos';
import { renderJob, weightText, type RenderCtx, type RenderJob } from '../../src/print/render/jobs';
import { buildKitchenTicketDoc, type KitchenTicketInput } from '../../src/print/render/kitchen-ticket';
import { JOB_START } from '../../src/print/escpos';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { aDirectory } from '../helpers/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';
import { FX, append, appendOrder, fireLines, fixtureMenu, openDay, openSeating, removeLine, voidLine } from '../kds/fixtures';

// 03c §3.3 (ticket layout), §3.5 (slips, REPRINT), §3.6 (Doc, mapping, renderText, render at send), task c10.
// Orders, fires, merges, serves, returns and removals are real events (02b / 03b fixtures, real routes for
// SubmitOrder and ReturnToKitchen). The `tickets` / `ticket_lines` rows are c7's fold (owner ruling C1-3); the
// `station_outputs` rows are inserted here.

let hub: TestHub;
afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
});

const DAY = 86_400_000;
const engine = (): EngineState => hub.deps.state.get() as EngineState;
const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));

/** fixtureMenu with S1 "Tandoor", Raita cooked at S2 "Counter", tables "4" (FX.table), "5" (FX.zoneTable), "7". */
function menu(o: { readyRaita?: boolean } = {}): BranchConfig {
  const m = fixtureMenu();
  const floor = m.floors[0]!;
  const sides = m.modifier_groups[0]!;
  const cola = { ...sides.options[0]!, option_id: 'O_COLA', name: 'Cola', linked_item_id: FX.zoneItem, sort_order: 1 };
  return {
    ...m,
    modifier_groups: [{ ...sides, options: [...sides.options, cola] }],
    stations: [{ ...m.stations[0]!, name: 'Tandoor' }, m.stations[1]!],
    items: m.items.map((i) => (i.item_id === FX.optionItem ? { ...i, station_id: FX.zoneStation, is_ready_item: o.readyRaita ?? false } : i)),
    floors: [
      {
        ...floor,
        tables: [
          { ...floor.tables[0]!, name: '5' },
          { ...floor.tables[1]!, name: '4' },
          { table_id: 'T3', name: '7', seats: 4, sort_order: 2, zone_id: null },
        ],
      },
    ],
  };
}

async function start(o: { readyRaita?: boolean } = {}): Promise<void> {
  hub = await createTestHub({ provisioned: true });
  await seedDirectory(hub, await aDirectory());
  openDay(hub, { menu: menu(o) });
}

/** The preview centres a size-2 line as the printer does: 2 columns per character. */
const centre2 = (text: string, cols: number): string => ' '.repeat(Math.floor((cols - 2 * text.length) / 2)) + text;

/** Fires `ids` at `station` (real FireDispatched); c7's `kitchen_tickets` folds the ticket rows (owner ruling C1-3). */
function fireTicket(station: string, order_id: string, ids: string[], reason: 'scheduled' | 'pulled' = 'pulled'): { ticket_id: string; fired_at: number } {
  const fire = fireLines(hub, station, ids, reason).find((e: PosEvent) => e.event_type === 'FireDispatched')!;
  const ticket_id = `${fire.event_id}:${order_id}`;
  expect(hub.deps.db.prepare('SELECT station_id, order_id, fire_event_id, fired_at, reason FROM tickets WHERE ticket_id = ?').get(ticket_id)).toEqual({
    station_id: station,
    order_id,
    fire_event_id: fire.event_id,
    fired_at: fire.recorded_at,
    reason,
  });
  expect(hub.deps.db.prepare('SELECT order_item_id FROM ticket_lines WHERE ticket_id = ? ORDER BY order_item_id').pluck().all(ticket_id)).toEqual([...ids].sort());
  return { ticket_id, fired_at: fire.recorded_at };
}

/** The UTC offset that shows `at` as 1:22 PM (whatever the test clock's date). */
const offsetFor = (at: number): number => 13 * 3_600_000 + 22 * 60_000 - (at % DAY);

const ctx = (width_cols: 32 | 48, utc_offset_ms: number, state: EngineState = engine()): RenderCtx => ({
  db: hub.deps.db,
  state,
  now: hub.clock.branchNow(),
  utc_offset_ms,
  width_cols,
});

const kitchen = (ticket_id: string): RenderJob => ({ kind: 'kitchen', ticket_id, is_reprint: false });

let jobSeq = 0;
/** A `cancel` row as c8 writes it (§3.3 payload `{ ticket_id, order_item_id, units: p.units ?? null }`); 1 ms apart. */
function cancelJob(ticket_id: string, order_item_id: string, units: number | null, is_reprint = false, slip?: 'moved'): RenderJob {
  jobSeq += 1;
  const job_id = `E${String(jobSeq).padStart(4, '0')}:cancel:1`;
  hub.clock.advance(1);
  const created_at = hub.clock.branchNow();
  const payload = slip === undefined ? { ticket_id, order_item_id, units } : { ticket_id, order_item_id, units, slip };
  hub.deps.db
    .prepare("INSERT INTO print_jobs (job_id, kind, station_id, ticket_id, payload, created_at, is_reprint) VALUES (?, 'cancel', ?, ?, ?, ?, ?)")
    .run(job_id, FX.station, ticket_id, JSON.stringify(payload), created_at, is_reprint ? 1 : 0);
  return slip === undefined
    ? { kind: 'cancel', job_id, created_at, ticket_id, order_item_id, units, is_reprint }
    : { kind: 'cancel', job_id, created_at, ticket_id, order_item_id, units, is_reprint, slip };
}
/** 03c v1.0.8 §3.3 (04 Q-15): a `cancel` row with `payload.slip = 'moved'`, as the fold writes it for a moved void share. */
const movedJob = (ticket_id: string, order_item_id: string, units: number, is_reprint = false): RenderJob => cancelJob(ticket_id, order_item_id, units, is_reprint, 'moved');

async function command(command_type: string, url: string, payload: Record<string, unknown>): Promise<void> {
  const device = pairDevice(hub, { type: 'tablet' });
  const session = openSession(hub, { kind: 'staff', staffId: 'S_OWNER', deviceId: device.deviceId });
  const res = await hub.app.inject({
    method: 'POST',
    url,
    headers: { authorization: `Bearer ${device.token}`, 'x-session-token': session.token },
    payload: {
      command_id: `cmd-${command_type}-${hub.deps.ids.next()}`,
      tenant_id: 'tenant-a',
      branch_id: 'branch-1',
      command_type,
      payload,
      occurred_at: hub.clock.branchNow(),
      actor_id: 'S_OWNER',
      device_id: device.deviceId,
    },
  });
  expect(res.statusCode, res.body).toBe(200);
}

/** The dine-in order of the golden ticket: T4 + T5, item + options + note, naan, a deal; Raita at S2. */
function dineInOrder(o: { butter?: number } = {}): { order_id: string } {
  openSeating(hub, { table_id: FX.table, seating_id: 'SE1' });
  append(hub, [
    {
      stream_type: 'table',
      stream_id: FX.table,
      event_type: 'TablesMerged',
      payload: { into_seating_id: 'SE1', into_table_id: FX.table, table_ids: [FX.zoneTable], absorbed_seating_id: null, order_ids: [], by_staff_id: 'S_WAIT' },
    },
  ]);
  return appendOrder(hub, {
    order_type: 'dine_in',
    seating_id: 'SE1',
    order_id: 'O_DINE_7F3K2Q',
    lines: [
      { order_item_id: 'K1', item_id: FX.piece, item: { kitchen_note: 'less spicy' } },
      { order_item_id: 'C1', option_id: FX.option, parent_order_item_id: 'K1' },
      { order_item_id: 'C2', option_id: FX.option, parent_order_item_id: 'K1', quantity: o.butter ?? 1, item: { name: 'Extra butter', station_id: null } },
      { order_item_id: 'N1', item_id: FX.naan, quantity: 4 },
      { order_item_id: 'DL', deal_id: FX.deal },
      { order_item_id: 'DM', deal_part_id: FX.dealParts[0], parent_order_item_id: 'DL' },
      { order_item_id: 'DB', deal_part_id: FX.dealParts[1], parent_order_item_id: 'DL' },
    ],
  });
}

// ⚠️ 03c v1.0.17 SL-8 (R14): a ticket renders the golden layout (kitchen-ticket.ts, golden-tested in
// slips-golden.test.ts); these tests pin the hub's data in it. READY BY is the engine's booked cook end, as the Doc says.
const READY_BY = /^READY BY +(\d{1,2}:\d\d [AP]M)$/;
const readyByIn = (doc: Doc): string | null => {
  for (const b of doc.blocks) if ('text' in b && READY_BY.test(b.text)) return READY_BY.exec(b.text)![1]!;
  return null;
};
type Expected = Partial<KitchenTicketInput> & Pick<KitchenTicketInput, 'bar' | 'items'>;
/** The ticket the hub must build for `t` (station TANDOOR at 1:22 PM unless named), with the doc's own READY BY. */
const ticketFor = (doc: Doc, cols: 32 | 48, t: Expected): Doc =>
  buildKitchenTicketDoc({ first: null, reprint: false, station: 'Tandoor', fired_text: '1:22 PM', who: 'Order taker', returns: [], note: null, ...t, ready_by_text: readyByIn(doc) }, cols);
const item = (units: number, name: string, ...mods: string[]) => ({ units, name, mods });
/** The dine-in order's S1 ticket (T4 + T5). */
const dineIn = (butter = 'Extra butter'): Expected => ({
  bar: 'TABLE 4 + 5',
  items: [item(1, 'Chicken Karahi', butter, 'NOTE: less spicy'), item(4, 'Naan'), item(1, 'Chicken Karahi (Karahi combo)'), item(2, 'Naan (Karahi combo)')],
});

describe('[03c #1] kitchen ticket golden bytes 32 / 48', () => {
  it('[03c #1] dine-in: item, option child, kitchen note, deal parts; child at another station on its own ticket; exact ESC/POS bytes', async () => {
    await start();
    const { order_id } = dineInOrder();
    const s1 = fireTicket(FX.station, order_id, ['K1', 'N1', 'DM', 'DB']);
    const s2 = fireTicket(FX.zoneStation, order_id, ['C1']);
    const off = offsetFor(s1.fired_at);

    for (const cols of [32, 48] as const) {
      const doc = renderJob(ctx(cols, off), kitchen(s1.ticket_id))!;
      expect(doc).toEqual(ticketFor(doc, cols, dineIn()));
      expect(readyByIn(doc), 'READY BY from the engine').not.toBeNull();
      expect([...encodeDoc(doc, 32)].slice(0, JOB_START.length)).toEqual([...JOB_START]);
      expect(renderText(doc, cols), 'no internal id (SL-8: show_order_id no longer prints #…)').not.toContain('7F3K2Q');
    }
    const s2doc = renderJob(ctx(32, offsetFor(s2.fired_at)), kitchen(s2.ticket_id))!;
    expect(s2doc).toEqual(ticketFor(s2doc, 32, { bar: 'TABLE 4 + 5', station: 'Counter', items: [item(1, 'Raita - for Chicken Karahi')] }));
  });

  it('[03c #1] takeaway token with its earlier date, order note (wrapped at 32), kitchen note mapping of — × −', async () => {
    await start();
    await command('SubmitOrder', '/commands/submit-order', {
      order_id: 'O1',
      order_type: 'takeaway',
      order_note: 'birthday, bring together',
      lines: [{ order_item_id: 'L1', item_id: FX.naan, quantity: 3, kitchen_note: 'well done — 2×crisp, −salt' }],
    });
    const first = engine().business_day!.business_date;
    hub.clock.advance(DAY);
    openDay(hub, { menu: menu() });
    // ⚠️ 03c v1.0.15 §3.3 (STAB-5): naan ×3 is sent as three one-unit parts (02b v1.0.20); fired together they share a ticket
    const t = fireTicket(FX.station, 'O1', ['L1', 'L1-p2', 'L1-p3']);
    const [, m, d] = first.split('-');
    const ident = `1 ${Number(d)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1]}`;
    const off = offsetFor(t.fired_at);
    for (const cols of [32, 48] as const) {
      const doc = renderJob(ctx(cols, off), kitchen(t.ticket_id))!;
      // ⚠️ 03c v1.0.15 §3.3 (STAB-5): the three parts on one ticket print as one row; SL-8: the order note closes it
      expect(doc).toEqual(ticketFor(doc, cols, { bar: `TOKEN ${ident}` /* ⚠️ 03c v1.0.20 PQ8-1 */, who: 'Owner', items: [item(3, 'Naan', 'NOTE: well done — 2×crisp, −salt')], note: 'birthday, bring together' }));
    }
    const bytes = [...encodeDoc(renderJob(ctx(32, off), kitchen(t.ticket_id))!, 32)];
    // ⚠️ 03c v1.0.19 PQ1-1 (D1-27): a modifier is a "- " line, so the ticket is all ASCII (was: but the » of a modifier)
    expect(bytes.filter((b) => b > 0x7e), 'the mapping leaves no byte outside ASCII').toEqual([]);
  });

  it('[03b v1.0.54 TR-1; QA P9-57] a day started again on the SAME date: the carried token\'s ticket, and an addition made to it today, keep the date; the new Token 1 prints none', async () => {
    await start();
    const first = engine().business_day!.business_date;
    appendOrder(hub, { order_type: 'takeaway', order_id: 'OLD', lines: [{ order_item_id: 'O1', item_id: FX.naan }] });
    append(hub, [{ stream_type: 'hub', stream_id: 'branch-1', event_type: 'BusinessDayClosed', payload: {} }]);
    hub.clock.advance(60_000);
    openDay(hub, { menu: menu() });
    expect(engine().business_day!.business_date).toBe(first);
    hub.clock.advance(60_000);
    appendOrder(hub, { order_type: 'takeaway', order_id: 'NEW', lines: [{ order_item_id: 'N1', item_id: FX.naan }] });
    appendOrder(hub, { order_type: 'takeaway', order_id: 'ADD', adds_to_order_id: 'OLD', lines: [{ order_item_id: 'A1', item_id: FX.naan }] });
    const [, m, d] = first.split('-');
    const dated = `${Number(d)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1]}`.toUpperCase();
    const tickets = [['OLD', 'O1'], ['ADD', 'A1'], ['NEW', 'N1']].map(([order_id, id]) => fireTicket(FX.station, order_id!, [id!]));
    const paper = (state?: EngineState) => tickets.map((t) => renderText(renderJob(ctx(48, offsetFor(t.fired_at), state), kitchen(t.ticket_id))!, 48).includes(dated));
    expect(paper()).toEqual([true, true, false]);
    // the same when the order has left the engine (order_lines and orders only)
    expect(paper({ ...engine(), orders: {}, lines: {} })).toEqual([true, true, false]);
  });

  it('[03c #1] parking with FIRST (boost); RETURN with the old item and table; no prices / COMP / zone-served lines', async () => {
    await start();
    const park = appendOrder(hub, { order_type: 'parking', car_number: 'LEB 1234', lines: [{ order_item_id: 'P1', item_id: FX.naan, quantity: 2 }] });
    // A boost marks the order's unfired lines (03a boostOrder); a scheduled fire keeps the mark.
    append(hub, [{ stream_type: 'order', stream_id: park.order_id, event_type: 'OrderBoosted', payload: { order_id: park.order_id } }]);
    const pt = fireTicket(FX.station, park.order_id, ['P1'], 'scheduled');
    expect(engine().lines.P1!.mark).toBe('boost');
    const parkDoc = renderJob(ctx(32, offsetFor(pt.fired_at)), kitchen(pt.ticket_id))!;
    expect(parkDoc).toEqual(ticketFor(parkDoc, 32, { bar: 'PARKING LEB 1234', first: 'FIRST - PARKING LEB 1234 IS EATING', items: [item(2, 'Naan')] }));

    // RETURN: a served naan on table "7" comes back as a remake (02b ReturnToKitchen).
    openSeating(hub, { table_id: 'T3', seating_id: 'SE3' });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SE3', lines: [{ order_item_id: 'N7', item_id: FX.naan }] });
    const on = (event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload });
    fireLines(hub, FX.station, ['N7']);
    append(hub, [on('ItemStarted', { order_item_id: 'N7', started_at: hub.clock.branchNow(), source: 'tap' })]);
    append(hub, [on('ItemDone', { order_item_id: 'N7', done_at: hub.clock.branchNow(), source: 'tap' })]);
    append(hub, [on('ItemServed', { order_item_ids: ['N7'], source: 'tap' })]);
    await command('ReturnToKitchen', '/commands/return-to-kitchen', { order_item_id: 'N7', return_order_item_id: 'R7', mode: 'remake' });
    const rt = fireTicket(engine().lines.R7!.station_id, order_id, ['R7']);
    const rdoc = renderJob(ctx(48, offsetFor(rt.fired_at)), kitchen(rt.ticket_id))!;
    expect(rdoc).toEqual(ticketFor(rdoc, 48, { bar: 'TABLE 7', returns: ['** RETURN - REMAKE - was T7 Naan **'], items: [item(1, 'Naan')] }));
    // Out of the engine: the RETURN header from order_lines.return_of (the mode lives only in the engine).
    const exited: EngineState = { ...engine(), orders: {}, lines: {} };
    const gone = renderJob(ctx(48, offsetFor(rt.fired_at), exited), kitchen(rt.ticket_id))!;
    expect(gone).toEqual(ticketFor(gone, 48, { bar: 'TABLE 7', returns: ['** RETURN - was T7 Naan **'], items: [item(1, 'Naan')] }));
    // ⚠️ 03c v1.0.19 PQ1-2 (D1-17): READY BY is the order's stored ready time, in the engine or not (was: none)
    expect(readyByIn(gone)).not.toBeNull();
    // ⚠️ Changed by 03c v1.0.24 PQ2-5 (lead H-14): a remake keeps its station's own ready-by from the engine; out of the
    // engine it falls back to the order's stored promise (was: the stored time, engine or not)
    const stored = hub.deps.db.prepare('SELECT ready_at_ms FROM orders WHERE order_id = ?').pluck().get(order_id) as number;
    const at = (ms: number): string => {
      const d = new Date(ms + offsetFor(rt.fired_at));
      const h = d.getUTCHours();
      return `${h % 12 === 0 ? 12 : h % 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
    };
    expect(readyByIn(gone), 'out of the engine: the stored promise').toBe(at(stored));
    expect(renderText(rdoc, 48)).not.toMatch(/Rs|PKR|COMP|[0-9]{3,}\.[0-9]/);
  });
});

describe('[03c #4b] MOVED TO STOCK slip golden bytes 32 / 48 (04 Q-15, Q-17)', () => {
  const MOVED = 'MOVED TO STOCK - FINISH & KEEP';
  /** A dine-in karahi ×`quantity` at table "7" (T7), fired at S1 "Tandoor". */
  function karahiT7(quantity: number): { order_id: string; ticket_id: string } {
    openSeating(hub, { table_id: 'T3', seating_id: 'SE7' });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SE7', lines: [{ order_item_id: 'K7', item_id: FX.piece, quantity }] });
    return { order_id, ticket_id: fireTicket(FX.station, order_id, ['K7']).ticket_id };
  }

  it('[03c #4b, §3.5] whole moved share (2 of 2): bold MOVED TO STOCK line, then the CANCELLED body without the word; exact ESC/POS bytes', async () => {
    await start();
    const { order_id, ticket_id } = karahiT7(2);
    voidLine(hub, order_id, 'K7', 2);
    const job = movedJob(ticket_id, 'K7', 2);
    const off = offsetFor(hub.clock.branchNow());
    const ESC = 0x1b;
    const GS = 0x1d;
    const LF = 0x0a;
    const line = (s: string): number[] => [...ascii(s), LF];
    for (const cols of [32, 48] as const) {
      const doc = renderJob(ctx(cols, off), job)!;
      expect(renderText(doc, cols).split('\n')).toEqual(['TANDOOR' + ' '.repeat(cols - 14) + '1:22 PM', MOVED, 'T7  2 x Chicken Karahi']);
      expect([...encodeDoc(doc, cols)], `golden bytes ${cols}`).toEqual([
        ...JOB_START, // ⚠️ 03c v1.0.17 SL-1
        ...line('TANDOOR' + ' '.repeat(cols - 14) + '1:22 PM'),
        ESC, 0x45, 1, ...line(MOVED),
        ...line('T7  2 x Chicken Karahi'),
        GS, 0x56, 66, 0,
      ]);
    }
  });

  it('[03c #4b, §3.5] partial move (2 of 4) → "- 2 x … 2 left" under the MOVED header; REPRINT header on a re-send; done → nothing', async () => {
    await start();
    const { order_id, ticket_id } = karahiT7(4);
    voidLine(hub, order_id, 'K7', 2);
    const slip = (job: RenderJob, cols: 32 | 48 = 48): string[] | null => {
      const doc = renderJob(ctx(cols, 0), job);
      return doc === null ? null : renderText(doc, cols).split('\n');
    };
    expect(slip(movedJob(ticket_id, 'K7', 2))!.slice(1)).toEqual([MOVED, 'T7  - 2 x Chicken Karahi  2 left']);
    expect(slip(movedJob(ticket_id, 'K7', 2), 32)!.slice(1)).toEqual([MOVED, 'T7  - 2 x Chicken Karahi  2 left']);
    const resent = slip(movedJob(ticket_id, 'K7', 2, true))!;
    expect(resent[0]).toBe(' '.repeat(17) + '** REPRINT **');
    expect(resent.slice(2)).toEqual([MOVED, 'T7  - 2 x Chicken Karahi  2 left']);
    // ⚠️ 03a v1.2.18 LN-5: a Done AFTER the fire (done_at ≤ fired_at is a counter line done at its fire, which still prints)
    hub.deps.db.prepare('UPDATE ticket_lines SET done_at = 9999999999999 WHERE order_item_id = ?').run('K7');
    expect(slip(movedJob(ticket_id, 'K7', 2)), 'done → stale').toBeNull();
  });

  it('[03c #4b, §3.5] a moved slip and a CANCELLED slip of one line (2 moved, then 1 wastage, of 4) → each with its units; the moved units count as cancelled', async () => {
    await start();
    const { order_id, ticket_id } = karahiT7(4);
    voidLine(hub, order_id, 'K7', 2);
    voidLine(hub, order_id, 'K7', 1);
    const moved = movedJob(ticket_id, 'K7', 2);
    const cancelled = cancelJob(ticket_id, 'K7', 1);
    const slip = (job: RenderJob): string[] => renderText(renderJob(ctx(48, 0), job)!, 48).split('\n').slice(1);
    // units left are read at send (D2): both slips show the 1 still live
    expect(slip(moved)).toEqual([MOVED, 'T7  - 2 x Chicken Karahi  1 left']);
    expect(slip(cancelled)).toEqual(['CANCELLED  T7  - 1 x Chicken Karahi  1 left']);
    // the moved job's units left the line: a later whole-line cancel counts it in earlier_cancelled
    voidLine(hub, order_id, 'K7', 1);
    expect(slip(cancelJob(ticket_id, 'K7', null))).toEqual(['CANCELLED  T7  1 x Chicken Karahi']);
  });
});

describe('[03c §3.5, §3.6] render at send: slips, REPRINT, empty, stale, fallback, statements', () => {
  it('[03c §3.5] CANCELLED partial ("- 1 x Naan  3 left", units left at send) and whole; FIRST slip; done line → empty', async () => {
    await start();
    const { order_id } = dineInOrder();
    const t = fireTicket(FX.station, order_id, ['K1', 'N1', 'DM', 'DB']);
    const off = offsetFor(hub.clock.branchNow() + 60_000);
    removeLine(hub, order_id, 'N1', 1);
    const slip = (job: RenderJob): string[] | null => {
      const doc = renderJob(ctx(32, off), job);
      return doc === null ? null : renderText(doc, 32).split('\n').slice(1);
    };
    const partial = cancelJob(t.ticket_id, 'N1', 1);
    expect(slip(partial)).toEqual(['CANCELLED  T4 + T5  - 1 x Naan', '3 left']);
    // 02b M-5: Naan 4 → remove 1 → remove the rest. The whole-line job (§3.3 payload units null) prints the units
    // still to cancel: 4 ordered − 1 of the earlier cancel job = 3.
    removeLine(hub, order_id, 'N1');
    const whole = cancelJob(t.ticket_id, 'N1', null);
    const counter = statementCounter(hub.deps.db);
    expect(slip(whole)).toEqual(['CANCELLED  T4 + T5  3 x Naan']);
    expect(counter.count, 'a cancel job render: ticket read (+ earlier cancels) 1, buildLineDetails 2').toBe(3);
    // C1-2 (a): sent only now, with no live units left, the earlier partial job prints the whole form with its units.
    expect(slip(partial)).toEqual(['CANCELLED  T4 + T5  1 x Naan']);
    removeLine(hub, order_id, 'K1');
    expect(slip(cancelJob(t.ticket_id, 'K1', null))).toEqual(['CANCELLED  T4 + T5  1 x Chicken', 'Karahi']);
    expect(slip({ kind: 'first', ticket_id: t.ticket_id, order_item_ids: ['N1', 'K1', 'DM', 'DB'], reason: 'boost', is_reprint: false })).toEqual([
      'FIRST  T4 + T5  1 x Chicken',
      'Karahi (boost)',
      'FIRST  T4 + T5  2 x Naan (boost)',
    ]);
    // ⚠️ 03a v1.2.18 LN-5: a Done AFTER the fire (done_at ≤ fired_at is a counter line done at its fire, which still prints)
    hub.deps.db.prepare('UPDATE ticket_lines SET done_at = 9999999999999 WHERE order_item_id IN (?, ?, ?)').run('DM', 'DB', 'N1');
    expect(slip(cancelJob(t.ticket_id, 'DB', 1)), 'done → stale').toBeNull();
    expect(slip({ kind: 'first', ticket_id: t.ticket_id, order_item_ids: ['N1', 'DM', 'DB'], reason: 'expedite', is_reprint: false })).toBeNull();
    expect(slip(cancelJob(t.ticket_id, 'GONE', null)), 'gone').toBeNull();
    expect(renderJob(ctx(32, off), kitchen('NOPE:NOPE')), 'no ticket').toBeNull();
  });

  it('[03c §3.5] a cancel with units that leaves no live units prints the whole form (C1-2): Naan 4, 1 removed before print, RemoveItems the rest', async () => {
    await start();
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'N1', item_id: FX.naan, quantity: 4 }] });
    removeLine(hub, order_id, 'N1', 1); // before the ticket printed: no cancel job
    const t = fireTicket(FX.station, order_id, ['N1']);
    const slip = (job: RenderJob): string[] => renderText(renderJob(ctx(32, 0), job)!, 32).split('\n').slice(1);
    // 02b's real RemoveItems without units writes ItemRemoved { units: live units } = 3 (the §3.3 payload carries 3).
    await command('RemoveItems', '/commands/remove-items', { order_id, lines: [{ order_item_id: 'N1' }] });
    const removed = hub.deps.db.prepare("SELECT payload FROM events WHERE event_type = 'ItemRemoved' ORDER BY seq DESC LIMIT 1").pluck().get() as string;
    expect(JSON.parse(removed)).toMatchObject({ order_item_id: 'N1', units: 3 });
    expect(slip(cancelJob(t.ticket_id, 'N1', 3))).toEqual(['CANCELLED  #1  3 x Naan']);
  });

  it('[03c §3.5] a partial cancel that leaves units keeps "- n x <name>  k left"; units null keeps ordered − earlier', async () => {
    await start();
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'N1', item_id: FX.naan, quantity: 4 }] });
    const t = fireTicket(FX.station, order_id, ['N1']);
    const slip = (job: RenderJob): string[] => renderText(renderJob(ctx(48, 0), job)!, 48).split('\n').slice(1);
    removeLine(hub, order_id, 'N1', 1);
    expect(slip(cancelJob(t.ticket_id, 'N1', 1))).toEqual(['CANCELLED  #1  - 1 x Naan  3 left']);
    removeLine(hub, order_id, 'N1');
    expect(slip(cancelJob(t.ticket_id, 'N1', null))).toEqual(['CANCELLED  #1  3 x Naan']);
  });

  it('[03c §3.5] a re-sent CANCELLED slip (is_reprint) is not counted again by the whole-line slip', async () => {
    await start();
    const { order_id } = dineInOrder();
    const t = fireTicket(FX.station, order_id, ['K1', 'N1', 'DM', 'DB']);
    const lines = (job: RenderJob): string[] => renderText(renderJob(ctx(32, 0), job)!, 32).split('\n');
    // Naan 4 → cancel 1 → that slip re-sent (suspect recovery, REPRINT header) → remove the rest → 3, not 2.
    removeLine(hub, order_id, 'N1', 1);
    cancelJob(t.ticket_id, 'N1', 1);
    const resent = lines(cancelJob(t.ticket_id, 'N1', 1, true));
    expect(resent[0]).toBe('         ** REPRINT **');
    expect(resent.slice(2)).toEqual(['CANCELLED  T4 + T5  - 1 x Naan', '3 left']);
    removeLine(hub, order_id, 'N1');
    expect(lines(cancelJob(t.ticket_id, 'N1', null)).slice(1)).toEqual(['CANCELLED  T4 + T5  3 x Naan']);
  });

  it('[03c §3.6] kitchen prints not-done live lines (empty → null); reprint every live line with the REPRINT header; is_reprint too', async () => {
    await start();
    const { order_id } = dineInOrder();
    const t = fireTicket(FX.station, order_id, ['K1', 'N1', 'DM', 'DB']);
    const off = offsetFor(t.fired_at);
    // ⚠️ 03a v1.2.18 LN-5: a Done AFTER the fire (done_at ≤ fired_at is a counter line done at its fire, which still prints)
    hub.deps.db.prepare("UPDATE ticket_lines SET done_at = 9999999999999 WHERE order_item_id IN ('K1', 'DM', 'DB')").run();
    const docOf = (job: RenderJob): Doc => renderJob(ctx(32, off), job)!;
    const naanOnly = docOf(kitchen(t.ticket_id));
    expect(naanOnly).toEqual(ticketFor(naanOnly, 32, { bar: 'TABLE 4 + 5', items: [item(4, 'Naan')] }));
    expect(renderText(docOf({ kind: 'kitchen', ticket_id: t.ticket_id, is_reprint: true }), 32).split('\n')[0]).toBe('         ** REPRINT **');
    const reprint = docOf({ kind: 'reprint', ticket_id: t.ticket_id, is_reprint: false });
    expect(reprint).toEqual(ticketFor(reprint, 32, { ...dineIn(), reprint: true }));
    // ⚠️ 03a v1.2.18 LN-5: a Done AFTER the fire (done_at ≤ fired_at is a counter line done at its fire, which still prints)
    hub.deps.db.prepare("UPDATE ticket_lines SET done_at = 9999999999999 WHERE order_item_id = 'N1'").run();
    expect(renderJob(ctx(32, off), kitchen(t.ticket_id)), 'every line done → empty').toBeNull();
    removeLine(hub, order_id, 'N1');
    expect(renderText(docOf({ kind: 'reprint', ticket_id: t.ticket_id, is_reprint: false }), 32)).not.toContain('4 x NAAN');
  });

  it('[03c §3.6] an order no longer in the engine falls back to order_lines and config names; station toggles', async () => {
    // Raita as a ready item: an option child with is_food = 0 that still has a station and its own ticket.
    await start({ readyRaita: true });
    const { order_id } = dineInOrder({ butter: 2 });
    const t = fireTicket(FX.station, order_id, ['K1', 'N1', 'DM', 'DB']);
    fireTicket(FX.zoneStation, order_id, ['C1']);
    const off = offsetFor(t.fired_at);
    // Options carry their units and leave out Raita (own ticket line), with the engine and without it; without the
    // engine the identifier is every table of the open seating (primary first, P-1 "T").
    const withEngine = renderJob(ctx(32, off), kitchen(t.ticket_id))!;
    expect(withEngine).toEqual(ticketFor(withEngine, 32, dineIn('2 x Extra butter')));
    const exited: EngineState = { ...engine(), orders: {}, lines: {} };
    const without = renderJob(ctx(32, off, exited), kitchen(t.ticket_id))!;
    expect(without).toEqual(ticketFor(without, 32, dineIn('2 x Extra butter')));
    hub.deps.db.prepare("INSERT INTO station_outputs (station_id, mode, printer_id, show_taker, show_order_id) VALUES (?, 'screen', NULL, 0, 0)").run(FX.station);
    const noTaker = renderJob(ctx(32, off), kitchen(t.ticket_id))!;
    expect(noTaker).toEqual(ticketFor(noTaker, 32, { ...dineIn('2 x Extra butter'), who: null }));
  });

  it('[03c #1] a zone-served option child is never on the ticket, with or without the engine', async () => {
    await start();
    openSeating(hub, { table_id: FX.zoneTable, seating_id: 'SEZ' });
    const { order_id } = appendOrder(hub, {
      order_type: 'dine_in',
      seating_id: 'SEZ',
      lines: [
        { order_item_id: 'KZ', item_id: FX.piece },
        // The option-child branch of appendOrder has no from_zone: the zone serve is set on the ItemAdded payload.
        { order_item_id: 'CZ', option_id: 'O_COLA', parent_order_item_id: 'KZ', item: { served_from_zone_id: FX.zone } },
      ],
    });
    expect(hub.deps.db.prepare("SELECT served_from_zone_id FROM order_lines WHERE order_item_id = 'CZ'").pluck().get()).toBe(FX.zone);
    const t = fireTicket(FX.station, order_id, ['KZ']);
    const off = offsetFor(t.fired_at);
    const exited: EngineState = { ...engine(), orders: {}, lines: {} };
    for (const state of [engine(), exited]) {
      const doc = renderJob(ctx(32, off, state), kitchen(t.ticket_id))!;
      expect(doc).toEqual(ticketFor(doc, 32, { bar: 'TABLE 5', items: [item(1, 'Chicken Karahi')] }));
    }
  });

  it('[03c §3.6] COMING UP from stationPlan; stale after 10 min; statements: ticket job 3, COMING UP 2', async () => {
    await start();
    const { order_id } = dineInOrder();
    const t = fireTicket(FX.station, order_id, ['K1', 'N1']);
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'U1', item_id: FX.naan }] });
    const now = hub.clock.branchNow();
    const counter = statementCounter(hub.deps.db);
    const doc = renderJob(ctx(32, 0), { kind: 'coming_up', station_id: FX.station, created_at: now, is_reprint: false })!;
    expect(counter.count).toBe(2);
    const text = renderText(doc, 32).split('\n');
    expect(text[0]).toBe(centre2('COMING UP', 32));
    expect(text).toContainEqual(expect.stringMatching(/^\d{1,2}:\d\d [AP]M {2}#1 {2}1 x Naan$/));
    expect(text).not.toContainEqual(expect.stringContaining('4 x Naan')); // fired lines are not coming up
    expect(renderJob(ctx(32, 0), { kind: 'coming_up', station_id: FX.station, created_at: now - 600_001, is_reprint: false })).toBeNull();
    counter.reset();
    renderJob(ctx(32, 0), kitchen(t.ticket_id));
    expect(counter.count).toBe(3);
  });

  it('[03c §4.2, 05 row P-4] renderText from @pos/domain (moved from the hub, output unchanged): align, size, rule, feed; cut / drawer print nothing', async () => {
    hub = await createTestHub({ provisioned: true });
    const doc: Doc = {
      blocks: [{ text: 'BILL', size: 2, align: 'center' }, { text: 'Total 1,200', align: 'right' }, { rule: true }, { feed: 1 }, { text: 'x' }, { cut: true }, { drawer: true }],
    };
    expect(renderText(doc, 32).split('\n')).toEqual([centre2('BILL', 32), ' '.repeat(21) + 'Total 1,200', '-'.repeat(32), '', 'x']);
    expect(renderText({ ...doc, width_cols: 48 }, 32).split('\n')[2]).toBe('-'.repeat(48));
    expect(renderText({ blocks: [{ text: 'a\nb' }] }, 32), 'a newline breaks the line, as in encodeDoc').toBe('a\nb');
  });
});

describe('[03c v1.0.3 §3.3, §3.6, #9] plain options on tickets (B3-2, task P0.16)', () => {
  it('[03c v1.0.3 §3.3] plain options print under their line after the option children ("    + 2 x No onion"), scaled to live units; still 3 statements', async () => {
    await start();
    const plain = (name: string, quantity: number) => ({ option_id: `O_${name}`, modifier_group_id: 'G_PLAIN', name, price_minor: 0, quantity, charge_minor: 0 });
    const { order_id } = appendOrder(hub, {
      order_type: 'takeaway',
      lines: [
        { order_item_id: 'K1', item_id: FX.piece, item: { kitchen_note: 'less spicy', options: [plain('No onion', 2), plain('Less salt', 1)] } },
        { order_item_id: 'C2', option_id: FX.option, parent_order_item_id: 'K1', item: { name: 'Extra butter', station_id: null } },
        { order_item_id: 'K2', item_id: FX.piece, quantity: 3, item: { options: [plain('Mild', 1)] } },
      ],
    });
    const t = fireTicket(FX.station, order_id, ['K1', 'K2']);
    removeLine(hub, order_id, 'K2', 1);
    const counter = statementCounter(hub.deps.db);
    const doc = renderJob(ctx(32, offsetFor(t.fired_at)), kitchen(t.ticket_id))!;
    expect(counter.count, 'ticket read 1 + buildLineDetails 2').toBe(3);
    // ⚠️ 03c v1.0.17 SL-8: options and the kitchen note are their own lines (⚠️ v1.0.19 PQ1-1: "- ", was »)
    expect(doc).toEqual(
      ticketFor(doc, 32, { bar: 'TOKEN 1', who: 'Order taker', items: [item(1, 'Chicken Karahi', 'Extra butter', '2 x No onion', 'Less salt', 'NOTE: less spicy'), item(2, 'Chicken Karahi', '2 x Mild')] }),
    );
  });

  it('[03c v1.0.3 #9] a reprint of an order no longer in the engine prints its plain options from order_lines.options_json', async () => {
    await start();
    const plain = (name: string, quantity: number) => ({ option_id: `O_${name}`, modifier_group_id: 'G_PLAIN', name, price_minor: 0, quantity, charge_minor: 0 });
    const { order_id } = appendOrder(hub, {
      order_type: 'takeaway',
      lines: [
        { order_item_id: 'K1', item_id: FX.piece, item: { options: [plain('No onion', 2)] } },
        { order_item_id: 'C2', option_id: FX.option, parent_order_item_id: 'K1', quantity: 2, item: { name: 'Extra butter', station_id: null } },
        { order_item_id: 'N1', item_id: FX.naan, quantity: 2 },
      ],
    });
    const t = fireTicket(FX.station, order_id, ['K1', 'N1']);
    const off = offsetFor(t.fired_at);
    const body: Expected = { bar: 'TOKEN 1', items: [item(1, 'Chicken Karahi', '2 x Extra butter', '2 x No onion'), item(2, 'Naan')] };
    const reprint: RenderJob = { kind: 'reprint', ticket_id: t.ticket_id, is_reprint: false };
    const exited: EngineState = { ...engine(), orders: {}, lines: {} };
    for (const [state, job, again] of [[engine(), reprint, true], [exited, reprint, true], [exited, kitchen(t.ticket_id), false]] as const) {
      const doc = renderJob(ctx(32, off, state), job)!;
      expect(doc).toEqual(ticketFor(doc, 32, { ...body, reprint: again }));
    }
  });
});

describe('[03c v1.0.15 §3.3, #1b] split lines on tickets (STAB-5 phase 3)', () => {
  const plain = (name: string, quantity: number) => ({ option_id: `O_${name}`, modifier_group_id: 'G_PLAIN', name, price_minor: 0, quantity, charge_minor: 0 });
  /** a part of the naan ×4 split (02b v1.0.20 §3.2 step 4a): one unit, part_of = the first part's id */
  const part = (order_item_id: string) => ({ order_item_id, item_id: FX.naan, item: { part_of: 'N', kitchen_note: 'crisp', options: [plain('Butter', 1)] } });

  it('[03c #1b] parts fired together → one row "3 x Naan", "+ 3 x Butter", the note once; a later part → its own ticket; separate cart lines stay apart; FIRST groups', async () => {
    await start();
    const { order_id } = appendOrder(hub, {
      order_type: 'takeaway',
      lines: [part('N'), part('N-p2'), part('N-p3'), part('N-p4'), { order_item_id: 'M', item_id: FX.naan }],
    });
    const t = fireTicket(FX.station, order_id, ['N', 'N-p2', 'N-p3', 'M']);
    const off = offsetFor(t.fired_at);
    const counter = statementCounter(hub.deps.db);
    const doc = renderJob(ctx(32, off), kitchen(t.ticket_id))!;
    expect(counter.count, 'ticket read 1 + buildLineDetails 2 (unchanged)').toBe(3);
    // ⚠️ 03c v1.0.24 PQ2-2 (QA2 D2-40): 3 of the 4 parts on this ticket say which they are ("1-3 of 4")
    const grouped: Expected = { bar: 'TOKEN 1', items: [{ ...item(3, 'Naan', '3 x Butter', 'NOTE: crisp'), part: '1-3 of 4' }, item(1, 'Naan')] };
    expect(doc).toEqual(ticketFor(doc, 32, grouped));
    // the reprint groups the same way
    const reprint = renderJob(ctx(32, off), { kind: 'reprint', ticket_id: t.ticket_id, is_reprint: false })!;
    expect(reprint).toEqual(ticketFor(reprint, 32, { ...grouped, reprint: true }));
    // FIRST slip on the grouped parts: one row with the summed units
    const slip = renderText(renderJob(ctx(32, off), { kind: 'first', ticket_id: t.ticket_id, order_item_ids: ['N', 'N-p2', 'N-p3'], reason: 'boost', is_reprint: false })!, 32).split('\n').slice(1);
    expect(slip).toEqual(['FIRST  #1  3 x Naan (boost)']);

    const t2 = fireTicket(FX.station, order_id, ['N-p4']);
    const d2 = renderJob(ctx(32, offsetFor(t2.fired_at)), kitchen(t2.ticket_id))!;
    // ⚠️ 03c v1.0.24 PQ2-2: the last part on its own ticket → "1 x NAAN (4 of 4)"
    expect(d2).toEqual(ticketFor(d2, 32, { bar: 'TOKEN 1', items: [{ ...item(1, 'Naan', 'Butter', 'NOTE: crisp'), part: '4 of 4' }] }));
    expect(renderText(d2, 32).split('\n')).toContain('1 x NAAN (4 of 4)');
  });
});

// ⚠️ 03c v1.0.19 (dine-in QA round 1): PQ1-2 one READY BY, PQ1-3 MOVED slip, PQ1-4 Weigh first / WEIGHED slip, PQ1-5 a
// served line never prints again. Real folds (FireDispatched, TableMoved, LineWeightSet) and the real render.
describe('[03c v1.0.19 PQ1] dine-in QA round 1', () => {
  function printerAtStation(): void {
    const branch = hub.deps.config.provisioned!.branch_id;
    append(
      hub,
      [
        { stream_type: 'hub', stream_id: branch, event_type: 'PrinterSaved', payload: { printer_id: 'PR1', name: 'PR1', connection: 'lan', address: '192.168.1.50:9100', paper_width_mm: 80, archived: false } },
        { stream_type: 'hub', stream_id: branch, event_type: 'StationOutputSet', payload: { station_id: FX.station, mode: 'both', printer_id: 'PR1', show_taker: false, show_order_id: false } },
      ],
      { actor: null },
    );
  }
  const sent = (ticket_id: string): void => {
    hub.deps.db.prepare("UPDATE print_jobs SET sent_at = ? WHERE ticket_id = ? AND kind = 'kitchen'").run(hub.clock.branchNow(), ticket_id);
  };
  const slipJobs = () =>
    (hub.deps.db.prepare("SELECT payload FROM print_jobs WHERE kind = 'first' ORDER BY rowid").pluck().all() as string[]).map((p) => JSON.parse(p) as Record<string, unknown>);
  const firstJob = (p: Record<string, unknown>): RenderJob => ({
    kind: 'first',
    ticket_id: p.ticket_id as string,
    order_item_ids: p.order_item_ids as string[],
    reason: 'boost',
    is_reprint: false,
    ...(p.slip === undefined ? {} : { slip: p.slip as 'table_moved' | 'weighed' }),
    ...(typeof p.from === 'string' ? { from: p.from } : {}),
    ...(typeof p.to === 'string' ? { to: p.to } : {}),
  });

  it('PQ1-1, PQ1-2, PQ1-4, PQ1-5: "- " bullets, READY BY = the order stored ready time, "- Weigh first" on a pending weight, a served line not reprinted', async () => {
    await start();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const order_id = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'N1', item_id: FX.naan }, { order_item_id: 'N2', item_id: FX.naan }] }).order_id;
    const t = fireTicket(FX.station, order_id, ['N1', 'N2']);
    const off = offsetFor(t.fired_at);
    hub.deps.db.prepare('UPDATE orders SET ready_at_ms = ? WHERE order_id = ?').run(t.fired_at + 10 * 60_000, order_id);
    hub.deps.db.prepare("UPDATE order_lines SET line_total_minor = NULL WHERE order_item_id = 'N2'").run();
    const text = renderText(renderJob(ctx(48, off), kitchen(t.ticket_id))!, 48);
    expect(text).toMatch(/READY BY\s+1:32 PM/);
    expect(text).toContain('- Weigh first');
    expect(text).not.toContain('»');
    append(hub, [{ stream_type: 'order', stream_id: order_id, event_type: 'ItemServed', payload: { order_item_ids: ['N1', 'N2'], source: 'tap' } }]);
    expect(renderJob(ctx(48, off), { kind: 'reprint', ticket_id: t.ticket_id, is_reprint: true })).toBeNull();
  });

  it('[02q §3.9, §8.2] a guest\'s round: "QR" beside the guests, "ABOUT 1 KG" until it is weighed; a staff round has neither', async () => {
    await start();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const order_id = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'N1', item_id: FX.naan }] }).order_id;
    const t = fireTicket(FX.station, order_id, ['N1']);
    const lines = () => renderText(renderJob(ctx(48, offsetFor(t.fired_at)), kitchen(t.ticket_id))!, 48).split('\n').map((l) => l.trim());
    expect(lines().join('\n')).not.toMatch(/QR|ABOUT/);
    hub.deps.db.prepare("UPDATE orders SET guest_member_id = 'M1' WHERE order_id = ?").run(order_id);
    hub.deps.db.prepare("UPDATE order_lines SET sale_unit = 'g', quantity = NULL, line_total_minor = NULL, wanted_g = 1000 WHERE order_item_id = 'N1'").run();
    expect(lines()).toEqual(expect.arrayContaining([expect.stringMatching(/^QR/), '- ABOUT 1 KG', '- Weigh first']));
    hub.deps.db.prepare("UPDATE order_lines SET quantity = 1100, line_total_minor = 5000 WHERE order_item_id = 'N1'").run();
    expect(lines().join('\n')).not.toContain('ABOUT');
    expect(lines()).toContain('- 1.1 kg');
  });

  it('[02b v1.0.64 DN-B91] a weighed 0.7 kg line: the ticket prints "- 0.7 kg" under its name (never "700×", never no weight); a weight under 1 kg reads in kg as on the screens', async () => {
    await start();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const order_id = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'N1', item_id: FX.naan }] }).order_id;
    const t = fireTicket(FX.station, order_id, ['N1']);
    hub.deps.db.prepare("UPDATE order_lines SET sale_unit = 'g', quantity = 700 WHERE order_item_id = 'N1'").run();
    const lines = renderText(renderJob(ctx(48, offsetFor(t.fired_at)), kitchen(t.ticket_id))!, 48).split('\n').map((l) => l.trim());
    const at = lines.findIndex((l) => l.includes('NAAN'));
    expect(lines[at + 1]).toBe('- 0.7 kg');
    expect(lines.join('\n')).not.toContain('700');
    expect(weightText(750, 'g')).toBe('0.75 kg');
    expect(weightText(500, 'ml')).toBe('0.5 L');
  });

  it('⚠️ 03c v1.0.23 PQ11-2, Changed by 03c v1.0.31 PQ19-12: a PAID ticket says READY BY = its fire + cook — never the print time, never a stored time', async () => {
    await start();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const order_id = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'N1', item_id: FX.naan }] }).order_id;
    const t = fireTicket(FX.station, order_id, ['N1']);
    const off = offsetFor(t.fired_at);
    hub.deps.db.prepare('UPDATE orders SET ready_at_ms = ? WHERE order_id = ?').run(t.fired_at + 10 * 60_000, order_id);
    // not paid: the stored ready time (1:32 PM)
    expect(renderText(renderJob(ctx(48, off), kitchen(t.ticket_id))!, 48)).toMatch(/READY BY\s+1:32 PM/);
    // the held round's line went out with its bill's closing payment (the PAID marker): READY BY the fire time, 1:22 PM
    hub.deps.db.prepare('INSERT INTO bill_orders (bill_id, order_id) VALUES (?, ?)').run('B_PAID', order_id);
    append(hub, [{ stream_type: 'bill', stream_id: 'B_PAID', event_type: 'UnsentLinesPacked', payload: { bill_id: 'B_PAID', order_item_ids: ['N1'], by_staff_id: 'S_CASH' } }]);
    const text = renderText(renderJob(ctx(48, off), kitchen(t.ticket_id))!, 48);
    expect(text).toContain('PAID');
    // ⚠️ Changed by 03c v1.0.31 PQ19-12 (QA19-12): READY BY = the fire + the line's cook time (the naan's 5 min: 1:27 PM),
    // never the print time (T1's Roghni Naan said "TANDOOR 4:57 PM · READY BY 4:57 PM", then Late from 5:05)
    expect(engine().lines['N1']!.cook_ms).toBe(5 * 60_000);
    expect(text).toMatch(/READY BY\s+1:27 PM/);
    expect(text).not.toMatch(/READY BY\s+1:22 PM/);
  });

  it('PQ1-3: TableMoved T4 → T7 with a printed not-done line → one MOVED slip "MOVED  Naan  T7 -> T4"; an unprinted ticket gets none', async () => {
    await start();
    printerAtStation();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const order_id = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'N1', item_id: FX.naan }] }).order_id;
    const t = fireTicket(FX.station, order_id, ['N1']);
    const move = (to: string, from: string) =>
      append(hub, [{ stream_type: 'table', stream_id: from, event_type: 'TableMoved', payload: { seating_id: 'SEAT1', from_table_id: from, to_table_id: to, by_staff_id: 'S_WAIT' } }], { actor: 'S_WAIT' });
    move('T3', FX.table);
    expect(slipJobs(), 'not printed yet: no slip').toEqual([]);
    sent(t.ticket_id);
    move(FX.table, 'T3');
    const [job] = slipJobs();
    expect(job).toEqual({ ticket_id: t.ticket_id, order_item_ids: ['N1'], slip: 'table_moved', from: 'T7', to: 'T4' });
    const text = renderText(renderJob(ctx(48, offsetFor(t.fired_at)), firstJob(job!))!, 48);
    expect(text).toContain('MOVED  Naan  T7 -> T4');
  });

  it('PQ1-4: LineWeightSet on a printed not-done line → one WEIGHED slip "WEIGHED  <item>  1.25 kg"', async () => {
    await start();
    printerAtStation();
    const order_id = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'N1', item_id: FX.naan }] }).order_id;
    const t = fireTicket(FX.station, order_id, ['N1']);
    sent(t.ticket_id);
    hub.deps.db.prepare("UPDATE order_lines SET sale_unit = 'g', quantity = NULL, line_total_minor = NULL WHERE order_item_id = 'N1'").run();
    hub.deps.db.prepare("UPDATE order_lines SET quantity = 1250, line_total_minor = 100 WHERE order_item_id = 'N1'").run();
    append(hub, [{ stream_type: 'order', stream_id: order_id, event_type: 'LineWeightSet', payload: { order_item_id: 'N1', quantity: 1250, line_total_minor: 100 } }]);
    const [job] = slipJobs();
    expect(job).toEqual({ ticket_id: t.ticket_id, order_item_ids: ['N1'], slip: 'weighed' });
    expect(renderText(renderJob(ctx(48, offsetFor(t.fired_at)), firstJob(job!))!, 48)).toContain('WEIGHED  Naan  1.25 kg');
  });
  // ⚠️ 05 v1.0.94 D7G-1 (07 final kit): a weighed line's slips name its weight, never "1 x"; the KDS / Pass line
  // detail carries the sale unit and weight (the screens' "1.25 kg")
  it('[05 v1.0.94 D7G-1] weighed: MOVED "Naan 1.25 kg", FIRST "1.25 kg Naan", CANCELLED "1.25 kg Naan"; LineDetail { sale_unit: g, quantity: 1250 }', async () => {
    await start();
    printerAtStation();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const order_id = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'N1', item_id: FX.naan }] }).order_id;
    hub.deps.db.prepare("UPDATE order_lines SET sale_unit = 'g', quantity = 1250, line_total_minor = 100 WHERE order_item_id = 'N1'").run();
    const t = fireTicket(FX.station, order_id, ['N1']);
    sent(t.ticket_id);
    const detail = buildLineDetails(hub.deps.db, engine(), ['N1']).get('N1');
    expect(detail).toMatchObject({ sale_unit: 'g', quantity: 1250, units: 1 });
    append(hub, [{ stream_type: 'table', stream_id: FX.table, event_type: 'TableMoved', payload: { seating_id: 'SEAT1', from_table_id: FX.table, to_table_id: 'T3', by_staff_id: 'S_WAIT' } }], { actor: 'S_WAIT' });
    const [job] = slipJobs();
    const text = renderText(renderJob(ctx(48, offsetFor(t.fired_at)), firstJob(job!))!, 48);
    expect(text).toMatch(/MOVED {2}Naan 1\.25 kg {2}T4 -> /);
    const first = renderText(renderJob(ctx(48, offsetFor(t.fired_at)), firstJob({ ticket_id: t.ticket_id, order_item_ids: ['N1'], slip: 'first' } as never))!, 48);
    expect(first).toMatch(/FIRST .*1\.25 kg Naan/);
    expect(first).not.toMatch(/1 x Naan/);
  });
});

// ⚠️ 03c v1.0.24 (dine-in QA round 2): PQ2-1 a non-Latin note never prints "?", PQ2-2 parts "1 of 2", PQ2-3 the
// quantity on the name line, PQ2-5 READY BY = the round's one promise. Real folds and the real render.
describe('[03c v1.0.24 PQ2] dine-in QA round 2', () => {
  const URDU = 'NOTE IN URDU - SEE SCREEN';
  const lines = (doc: Doc, cols: 32 | 48 = 48): string[] => renderText(doc, cols).split('\n').map((l) => l.trim());
  const dine = (o: Parameters<typeof appendOrder>[1]['lines']): { order_id: string } => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    return appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: o });
  };

  it('[03c v1.0.24 PQ2-1] "kam namak 🌶️ نمک کم" prints "NOTE: kam namak" + bold "NOTE IN URDU - SEE SCREEN"; an Urdu order note / item name the same; never "?"', async () => {
    await start();
    const { order_id } = dine([
      { order_item_id: 'N1', item_id: FX.naan, item: { kitchen_note: 'kam namak 🌶️ نمک کم' } },
      { order_item_id: 'N2', item_id: FX.naan, item: { kitchen_note: 'نمک کم' } },
      { order_item_id: 'N3', item_id: FX.naan },
    ]);
    hub.deps.db.prepare("UPDATE orders SET order_note = 'جلدی 🙏' WHERE order_id = ?").run(order_id);
    const t = fireTicket(FX.station, order_id, ['N1', 'N2', 'N3']);
    const exited: EngineState = { ...engine(), orders: {}, lines: {} };
    hub.deps.db.prepare("UPDATE order_lines SET name = 'Naan روغنی' WHERE order_item_id = 'N3'").run();
    for (const cols of [32, 48] as const) {
      const doc = renderJob(ctx(cols, offsetFor(t.fired_at), exited), kitchen(t.ticket_id))!;
      const text = lines(doc, cols);
      expect(renderText(doc, cols), 'never a "?" from a lossy character').not.toContain('?');
      expect([...encodeDoc(doc, cols, { notePictures: false })].filter((b) => b === 0x3f)).toEqual([]);
      // N1: the printable part, then the bold line
      const n1 = text.indexOf('- NOTE: kam namak');
      expect(n1).toBeGreaterThan(0);
      expect(text[n1 + 1]).toBe(`- ${URDU}`);
      // N2: nothing printable → only the bold line
      expect(text.filter((l) => l.startsWith('- NOTE:'))).toEqual(['- NOTE: kam namak']);
      expect(text.filter((l) => l === `- ${URDU}`)).toHaveLength(3); // N1, N2, N3's name
      expect(text.filter((l) => l === '1 x NAAN'), 'N3 keeps the printable part of its name').toHaveLength(3);
      // the order note: nothing printable → the bold line alone
      expect(text).toContain(URDU);
      expect(text.some((l) => l.startsWith('NOTE:'))).toBe(false);
    }
    const doc = renderJob(ctx(48, offsetFor(t.fired_at), exited), kitchen(t.ticket_id))!;
    // ⚠️ 03c v1.0.43 NP-1: each Urdu note is a picture that has these bold lines in its place
    expect(doc.blocks).toContainEqual({ picture: 'جلدی 🙏', instead: [{ text: URDU, bold: true }] });
    expect(doc.blocks).toContainEqual({ picture: 'kam namak 🌶️ نمک کم', instead: [{ text: '- NOTE: kam namak', bold: true }, { text: `- ${URDU}`, bold: true }] });
    expect(doc.blocks).toContainEqual({ picture: 'نمک کم', instead: [{ text: `- ${URDU}`, bold: true }] });
    expect(doc.blocks, 'a dish’s name keeps the line').toContainEqual({ text: `- ${URDU}`, bold: true });
  });

  it('[02q §3.10; QA P5-15] what is left of a note after its Urdu parts has no stray comma', async () => {
    await start();
    const { order_id } = dine(['نمک کم, Nut allergy', 'Nut allergy, نمک کم', 'Less oil, نمک کم, Nut allergy', 'Less oil, Nut allergy'].map((kitchen_note, i) => ({ order_item_id: `N${i}`, item_id: FX.naan, item: { kitchen_note } })));
    const t = fireTicket(FX.station, order_id, ['N0', 'N1', 'N2', 'N3']);
    const exited: EngineState = { ...engine(), orders: {}, lines: {} };
    const text = lines(renderJob(ctx(48, offsetFor(t.fired_at), exited), kitchen(t.ticket_id))!);
    expect(text.filter((l) => l.startsWith('- NOTE:'))).toEqual(['- NOTE: Nut allergy', '- NOTE: Nut allergy', '- NOTE: Less oil, Nut allergy', '- NOTE: Less oil, Nut allergy']);
    expect(text.filter((l) => l === `- ${URDU}`)).toHaveLength(3);
  });

  it('[03c v1.0.24 PQ2-2] a line pulled in parts prints "1 x NAAN (1 of 2)" then "(2 of 2)"; the whole group on one ticket prints once, full quantity, no part label', async () => {
    await start();
    const part = (order_item_id: string, part_of: string) => ({ order_item_id, item_id: FX.naan, item: { part_of } });
    const { order_id } = dine([part('L', 'L'), part('L-p2', 'L'), part('W', 'W'), part('W-p2', 'W')]);
    const t1 = fireTicket(FX.station, order_id, ['L']);
    hub.clock.advance(1_000);
    const t2 = fireTicket(FX.station, order_id, ['L-p2', 'W', 'W-p2']);
    const items = (ticket_id: string, at: number): string[] =>
      lines(renderJob(ctx(48, offsetFor(at)), kitchen(ticket_id))!).filter((l) => / x NAAN/.test(l));
    expect(items(t1.ticket_id, t1.fired_at)).toEqual(['1 x NAAN (1 of 2)']);
    expect(items(t2.ticket_id, t2.fired_at)).toEqual(['1 x NAAN (2 of 2)', '2 x NAAN']);
    // the reprint says the same
    expect(lines(renderJob(ctx(48, offsetFor(t1.fired_at)), { kind: 'reprint', ticket_id: t1.ticket_id, is_reprint: true })!)).toContain('1 x NAAN (1 of 2)');
  });

  it('[03c v1.0.24 PQ2-5] a dine-in ticket prints the round\'s stored promise even when it passed at the fire; a remake keeps its own station time (PAID: the PQ11-2 test)', async () => {
    await start();
    const { order_id } = dine([{ order_item_id: 'N1', item_id: FX.naan }]);
    const t = fireTicket(FX.station, order_id, ['N1']);
    const off = offsetFor(t.fired_at); // fired 1:22 PM
    hub.deps.db.prepare('UPDATE orders SET ready_at_ms = ? WHERE order_id = ?').run(t.fired_at - 5 * 60_000, order_id);
    expect(lines(renderJob(ctx(48, off), kitchen(t.ticket_id))!)).toContainEqual(expect.stringMatching(/^READY BY\s+1:17 PM$/));
    // a remake (return_of) keeps the station's own ready-by from the engine, not the order's promise
    const on = (event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload });
    append(hub, [on('ItemStarted', { order_item_id: 'N1', started_at: hub.clock.branchNow(), source: 'tap' })]);
    append(hub, [on('ItemDone', { order_item_id: 'N1', done_at: hub.clock.branchNow(), source: 'tap' })]);
    append(hub, [on('ItemServed', { order_item_ids: ['N1'], source: 'tap' })]);
    await command('ReturnToKitchen', '/commands/return-to-kitchen', { order_item_id: 'N1', return_order_item_id: 'R1', mode: 'remake' });
    const rt = fireTicket(engine().lines.R1!.station_id, order_id, ['R1']);
    hub.deps.db.prepare('UPDATE orders SET ready_at_ms = ? WHERE order_id = ?').run(rt.fired_at + 60 * 60_000, order_id);
    const roff = offsetFor(rt.fired_at);
    const rdoc = renderJob(ctx(48, roff), kitchen(rt.ticket_id))!;
    expect(readyByIn(rdoc)).not.toBeNull();
    expect(readyByIn(rdoc), 'not the order promise (2:22 PM)').not.toBe('2:22 PM');
  });

  it('[03c v1.0.24 PQ2-1] (lead H-15) every free text on a kitchen ticket: an Urdu option, table label, staff and customer name print their printable part; the bold line under the item / once under the header; never "?"', async () => {
    await start();
    const plain = (name: string, quantity: number) => ({ option_id: `O_${name}`, modifier_group_id: 'G_PLAIN', name, price_minor: 0, quantity, charge_minor: 0 });
    const { order_id } = dine([
      { order_item_id: 'N1', item_id: FX.naan, item: { options: [plain('Butter', 1), plain('مکھن', 1)] } },
      { order_item_id: 'N2', item_id: FX.naan },
    ]);
    const t = fireTicket(FX.station, order_id, ['N1', 'N2']);
    hub.deps.db.prepare("UPDATE staff SET display_name = 'Bilal بلال' WHERE staff_id = (SELECT placed_by FROM orders WHERE order_id = ?)").run(order_id);
    const e = currentConfigEntry()!;
    const floors = e.config.floors.map((f) => ({ ...f, tables: f.tables.map((tb) => (tb.table_id === FX.table ? { ...tb, name: 'باغ 4' } : tb)) }));
    swapBranchConfig({ ...e, config: { ...e.config, floors } });
    const exited: EngineState = { ...engine(), orders: {}, lines: {} };
    const doc = renderJob(ctx(48, offsetFor(t.fired_at), exited), kitchen(t.ticket_id))!;
    const text = lines(doc);
    expect(renderText(doc, 48)).not.toContain('?');
    expect([...encodeDoc(doc, 48)].filter((b) => b === 0x3f)).toEqual([]);
    expect(text[0]).toBe('TABLE 4');
    expect(text).toContain('Bilal');
    // once for the header texts, right under the header (after the who line, before the rule)
    expect(text.filter((l) => l === URDU)).toHaveLength(1);
    expect(text[text.indexOf('Bilal') + 1]).toBe(URDU);
    // the option: printable part kept ("Butter"), the Urdu one dropped, the bold line under that item only
    const n1 = text.indexOf('1 x NAAN');
    expect(text.slice(n1 + 1, n1 + 3)).toEqual(['- Butter', `- ${URDU}`]);
    expect(text.filter((l) => l === `- ${URDU}`)).toHaveLength(1);

    // a takeaway customer's name: the same header rule
    const tk = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'T1', item_id: FX.naan }] }).order_id;
    hub.deps.db.prepare("UPDATE orders SET customer_name = 'عائشہ' WHERE order_id = ?").run(tk);
    const tt = fireTicket(FX.station, tk, ['T1']);
    const ttext = lines(renderJob(ctx(48, offsetFor(tt.fired_at)), kitchen(tt.ticket_id))!);
    expect(ttext.join('\n')).not.toContain('?');
    expect(ttext.filter((l) => l === URDU)).toHaveLength(1);
  });

  it('[03c v1.0.24 PQ2-1] (lead 2026-12-07) every kitchen slip: an Urdu item name prints its printable part + NAME IN URDU - SEE SCREEN, never ?', async () => {
    const NAME = 'NAME IN URDU - SEE SCREEN';
    await start();
    const { order_id } = dine([
      { order_item_id: 'N1', item_id: FX.naan, quantity: 2 },
      { order_item_id: 'N2', item_id: FX.naan },
    ]);
    const t = fireTicket(FX.station, order_id, ['N1', 'N2']);
    hub.deps.db.prepare("UPDATE order_lines SET name = 'Naan روغنی' WHERE order_item_id = 'N1'").run();
    hub.deps.db.prepare("UPDATE order_lines SET name = 'روغنی', sale_unit = 'g', quantity = 1250 WHERE order_item_id = 'N2'").run();
    const e = currentConfigEntry()!;
    const floors = e.config.floors.map((f) => ({ ...f, tables: f.tables.map((tb) => (tb.table_id === FX.table ? { ...tb, name: 'باغ 4' } : tb)) }));
    const stations = e.config.stations.map((st) => (st.station_id === FX.station ? { ...st, name: 'Tandoor تنور' } : st));
    swapBranchConfig({ ...e, config: { ...e.config, floors, stations } });
    const exited: EngineState = { ...engine(), orders: {}, lines: {} };
    const off = offsetFor(t.fired_at);
    const slip = (job: RenderJob, state: EngineState = exited): string[] => {
      const doc = renderJob(ctx(48, off, state), job)!;
      expect(renderText(doc, 48), 'never a "?" from a lossy character').not.toContain('?');
      expect([...encodeDoc(doc, 48)].filter((b) => b === 0x3f)).toEqual([]);
      expect(doc.blocks).toContainEqual({ text: NAME, bold: true });
      return lines(doc);
    };
    const first = (p: Partial<Extract<RenderJob, { kind: 'first' }>> = {}): RenderJob => ({ kind: 'first', ticket_id: t.ticket_id, order_item_ids: ['N1'], reason: 'boost', is_reprint: false, ...p });
    // the station name in the header: its printable part, the bold line once under it
    const header = (text: string[]): string[] => text.slice(0, 2);
    // CANCELLED: the table label and the item name keep their printable part; the bold line under the slip line
    const cancelled = slip(cancelJob(t.ticket_id, 'N1', 1));
    expect(cancelled[0]).toMatch(/^TANDOOR +\d{1,2}:\d\d [AP]M$/);
    expect(header(cancelled)[1]).toBe(NAME);
    expect(cancelled.slice(2)).toEqual(['CANCELLED  4  - 1 x Naan  2 left', NAME]);
    // MOVED TO STOCK
    expect(slip(movedJob(t.ticket_id, 'N1', 1)).slice(2)).toEqual(['MOVED TO STOCK - FINISH & KEEP', '4  - 1 x Naan  2 left', NAME]);
    // FIRST
    expect(slip(first()).slice(2)).toEqual(['FIRST  4  2 x Naan (boost)', NAME]);
    // MOVED (table_moved): the item and the table labels
    expect(slip(first({ slip: 'table_moved', from: 'باغ 4', to: '7' })).slice(2)).toEqual(['MOVED  Naan x2  4 -> 7', NAME]);
    // WEIGHED: an Urdu-only name → the weight and the bold line
    expect(slip(first({ slip: 'weighed', order_item_ids: ['N2'] })).slice(2)).toEqual(['WEIGHED  1.25 kg', NAME]);
    // COMING UP: an unfired takeaway line with an Urdu name (the live engine plans it)
    const tk = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'U1', item_id: FX.naan }] }).order_id;
    hub.deps.db.prepare("UPDATE order_lines SET name = 'Naan روغنی' WHERE order_item_id = 'U1'").run();
    expect(tk).toBeTruthy();
    const up = slip({ kind: 'coming_up', station_id: FX.station, created_at: hub.clock.branchNow(), is_reprint: false }, engine());
    const row = up.findIndex((l) => /^\d{1,2}:\d\d [AP]M {2}#\d+ {2}1 x Naan$/.test(l));
    expect(row, up.join('\n')).toBeGreaterThan(0);
    expect(up[row + 1]).toBe(NAME);
  });
});

// ⚠️ 03c v1.0.25 PQ12-1 (QA12-8): a "Ready at once" station's ticket (`is_counter: true`, 01a v2.14) prints the bold
// READY NOW in place of READY BY <time> (same size and place); every other ticket keeps its READY BY.
describe('[03c v1.0.25 PQ12-1] a counter station\'s ticket prints READY NOW', () => {
  const lines = (doc: Doc, cols: 32 | 48): string[] => renderText(doc, cols).split('\n').map((l) => l.trim());
  const markCounter = (on: boolean): void => {
    const e = currentConfigEntry()!;
    swapBranchConfig({ ...e, config: { ...e.config, stations: e.config.stations.map((s) => (s.station_id === FX.station ? { ...s, is_counter: on } : s)) } });
  };

  it('[03c v1.0.25 PQ12-1] chai on a counter station → READY NOW (bold, the READY BY size and place), no READY BY; the rest unchanged; switched OFF → READY BY again', async () => {
    await start();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'C1', item_id: FX.naan }] });
    const t = fireTicket(FX.station, order_id, ['C1']);
    const off = offsetFor(t.fired_at);
    const before = { 32: renderJob(ctx(32, off), kitchen(t.ticket_id))!, 48: renderJob(ctx(48, off), kitchen(t.ticket_id))! };
    markCounter(true);
    for (const cols of [32, 48] as const) {
      const at = before[cols].blocks.findIndex((b) => 'text' in b && READY_BY.test(b.text));
      expect(at).toBeGreaterThan(0);
      const doc = renderJob(ctx(cols, off), kitchen(t.ticket_id))!;
      const text = lines(doc, cols);
      expect(text).toContain('READY NOW');
      expect(text.some((l) => l.startsWith('READY BY'))).toBe(false);
      expect(doc.blocks[at]).toEqual({ text: 'READY NOW', bold: true, h: 2 });
      expect(doc.blocks.filter((_, i) => i !== at), 'the rest of the ticket is unchanged').toEqual(before[cols].blocks.filter((_, i) => i !== at));
    }
    markCounter(false);
    expect(renderJob(ctx(48, off), kitchen(t.ticket_id))!).toEqual(before[48]);
  });
});

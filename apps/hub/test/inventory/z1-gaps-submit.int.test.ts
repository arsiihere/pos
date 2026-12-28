// 08 v1.4 Part C C§10.5 test #24 (SubmitOrder sub-case), C19, C§4.5 Q-2; 08c AD-35 (08c plan Z1): `SubmitOrder` gains
// only the `sale_cost` checkpoint UPDATE (00 M48: one per registered projection per append), no 08c fold, and its
// `order_lines` statements are unchanged while `added_seq` is set (02b row O-3: the same INSERT).
// Metered with the existing hub meter (helpers/statement-counter's `statementCounter`, via fixtures/meters'
// `meterCommand` for the handler); the route's append (outside `handle`) is metered apart by wrapping the writer's
// `tx.append` the way meterCommand does (Q-2: handler and folds counted separately). The `sale_cost` projection is
// switched off per hub by a hoisted switch on its registration, so "+1" is measured in one run, not guessed.
// Test-only: no source change.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WriterTx } from '../../src/engine-host/writer';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { FX, post, signIn, STAFF, startBilling, type Reply } from '../billing/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { meterCommand } from './fixtures/meters';

// the hub's `sale_cost` projection: registered (as boot) or not (a hub as before 08c); its applies counted
const sw = vi.hoisted(() => ({ saleCost: true, applies: 0 }));
vi.mock('../../src/inventory/sale-cost/projection', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/inventory/sale-cost/projection')>();
  return {
    ...actual,
    registerSaleCostProjection: (projections: Parameters<typeof actual.registerSaleCostProjection>[0]) => {
      if (!sw.saleCost) return;
      const p = actual.saleCostProjection();
      projections.register({
        ...p,
        apply(tx, e, mode) {
          sw.applies += 1;
          p.apply(tx, e, mode);
        },
      });
    },
  };
});

/**
 * The SubmitOrder append and every fold it runs, measured on the pre-08c base of module-08c (0d9f706e, the parent of
 * 08c's first code commit) with this file's setup and meters: a takeaway of 1 naan line → 25, of 3 naan lines → 29 (handler 3 both). A hub without
 * the `sale_cost` projection must still read exactly these (O-3's `added_seq` rides in the existing INSERT).
 */
// If another module later changes the SubmitOrder append, update this pin with a comment naming its spec row.
// ⚠️ + 1 since 02a v1.1.25 DN-78 (module-02b-tk, tk sync 2): the `table_ordering` checkpoint UPDATE on every append (00 M48);
// was { 1: 25, 3: 29 }. 08c's own claim below (with sale_cost = this + 1) is unchanged.
const PRE_08C_APPEND = { 1: 31, 3: 35 } as const; // ⚠️ 15 v0.3 §5: + 1, the `purchase` checkpoint UPDATE; ⚠️ 14 v0.3 §5: + 1, the `suppliers` checkpoint UPDATE; ⚠️ 12 v1.3 §5: + 1, the `delivery` checkpoint UPDATE (00 M48, one per registered projection per append); ⚠️ 13 v1.1 §5: + 1, the `customers` checkpoint UPDATE (00 M48, one per registered projection per append); [08d sync] +1 inventory checkpoint UPDATE on top of 08c's table_ordering +1 (Dp-13, 08c AD-35 pattern; AD-12, AD-40)
/** 02b §3.2: a takeaway's SubmitOrder handler (measured the same way at the base; unchanged by 08c). */
const PRE_08C_HANDLER = 3;

let hub: TestHub | undefined;

afterEach(async () => {
  sw.saleCost = true;
  sw.applies = 0;
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined;
});

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

/** Meters the statements of every later `tx.append` the writer runs (the route's append: event rows + every fold + checkpoints). */
function meterWriterAppend(h: TestHub): { readonly append: number; reset(): void } {
  const counter = statementCounter(h.deps.db);
  const writer = h.deps.writer;
  const realRun = writer.run.bind(writer);
  const state = { append: 0 };
  writer.run = <T,>(fn: (tx: WriterTx) => T) =>
    realRun((tx) => {
      const counted = (drafts: Parameters<WriterTx['append']>[0]) => {
        const before = counter.count;
        try {
          return tx.append(drafts);
        } finally {
          state.append += counter.count - before;
        }
      };
      return fn(new Proxy(tx, { get: (t, k) => (k === 'append' ? counted : Reflect.get(t, k)) }));
    });
  return {
    get append() {
      return state.append;
    },
    reset() {
      state.append = 0;
    },
  };
}

interface Measured {
  handler: number;
  folds: number;
  append: number;
  applies: number;
  reply: Reply;
  hub: TestHub;
}

/** A fresh hub (with or without the `sale_cost` projection), the day open, one takeaway SubmitOrder of `lines` naans, metered. */
async function submit(saleCost: boolean, lines: 1 | 3): Promise<Measured> {
  await hub?.close();
  sw.saleCost = saleCost;
  sw.applies = 0;
  hub = await startBilling({ open: false });
  openDay(hub, { menu: voidsMenu(), stock: { [FX.stock]: 1_000_000 } });
  const who = signIn(hub, STAFF.manager);
  const meter = meterCommand(hub, 'submit-order');
  const appended = meterWriterAppend(hub);
  const payload = { order_id: `SO${lines}`, order_type: 'takeaway', lines: Array.from({ length: lines }, (_, i) => ({ order_item_id: `SO${lines}_N${i + 1}`, item_id: FX.naan, quantity: 1 })) };
  appended.reset(); // only the SubmitOrder's append is counted
  const reply = ok(await post(hub, who, 'submit-order', 'SubmitOrder', payload));
  expect(meter.calls).toBe(1);
  return { handler: meter.handler!, folds: meter.folds!, append: appended.append, applies: sw.applies, reply, hub };
}

describe('[08c #24, C19, AD-35] SubmitOrder: + 1 checkpoint UPDATE only', () => {
  it('[08c #24] SubmitOrder = + 1 checkpoint UPDATE only: handler unchanged, no 08c fold (no sale_cost statement), order_lines statements unchanged, added_seq set on the new lines', async () => {
    for (const lines of [1, 3] as const) {
      const without = await submit(false, lines);
      expect(without.applies).toBe(0);
      const withSaleCost = await submit(true, lines);
      const h = withSaleCost.hub;

      // handler (Q-2): 02b's, unchanged; it appends nothing itself (the route appends)
      expect(withSaleCost.handler, `handler, ${lines} line(s)`).toBe(PRE_08C_HANDLER);
      expect(without.handler).toBe(PRE_08C_HANDLER);
      expect(withSaleCost.folds).toBe(0);

      // the append (event rows + folds + checkpoints): without sale_cost exactly as before 08c (order_lines unchanged),
      // with it + 1 — the sale_cost checkpoint UPDATE, whatever the line count
      expect(without.append, `pre-08c append, ${lines} line(s)`).toBe(PRE_08C_APPEND[lines]);
      expect(withSaleCost.append, `append, ${lines} line(s)`).toBe(without.append + 1);

      // no 08c fold: the sale_cost projection applied nothing, no OrderCosted, no cost row
      expect(withSaleCost.applies).toBe(0);
      expect(withSaleCost.reply.events.map((e) => e.event_type)).not.toContain('OrderCosted');
      expect(h.deps.db.prepare('SELECT COUNT(*) FROM sale_line_costs').pluck().get()).toBe(0);
      // the one checkpoint UPDATE ran: sale_cost's checkpoint advanced to the submit's last event
      const last = h.deps.db.prepare('SELECT MAX(seq) FROM events').pluck().get() as number;
      expect(h.deps.db.prepare(`SELECT last_seq FROM projection_checkpoints WHERE projection = 'sale_cost'`).pluck().get()).toBe(last);

      // added_seq on every new line = the seq of its ItemAdded (02b O-3)
      const added = h.deps.db
        .prepare(`SELECT json_extract(payload, '$.order_item_id') AS order_item_id, seq AS added_seq FROM events WHERE event_type = 'ItemAdded' AND stream_id = ? ORDER BY seq`)
        .all(`SO${lines}`);
      expect(added).toHaveLength(lines);
      expect(h.deps.db.prepare('SELECT order_item_id, added_seq FROM order_lines WHERE order_id = ? ORDER BY added_seq').all(`SO${lines}`)).toEqual(added);
    }
  });
});
